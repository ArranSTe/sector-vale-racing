-- Remove the driver approval queue without changing staff roles or existing restrictions.
alter table public.profiles alter column status set default 'approved';
update public.profiles set status='approved' where status='pending';
alter table public.profiles drop constraint profiles_status_check;
alter table public.profiles add constraint profiles_status_check check (status in ('approved','rejected'));

-- Update only the approval-specific language in the published policies.
update public.league_settings set
 privacy_text=replace(privacy_text,'create your account and review your application.','create and manage your driver account.'),
 regulations=replace(replace(regulations,'Registration is free; approval to race is a separate sporting decision.','Registration is free; championship entry and race attendance are separate steps.'),'An administrator must approve your application before you can confirm race attendance or report incidents.','Driver accounts are active immediately. Join an open championship and confirm race attendance before the deadline. Staff may restrict driver access for moderation.'),
 policy_version=policy_version+1
where privacy_text like '%create your account and review your application.%' or regulations like '%approval to race is a separate sporting decision.%' or regulations like '%An administrator must approve your application before you can confirm race attendance or report incidents.%';

-- Preserve the existing private privileged functions, including staff/MFA and
-- membership safeguards; update just wording and remove the pending join status.
CREATE OR REPLACE FUNCTION private.dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); sid uuid; did uuid; p public.penalties; r public.race_sessions; s public.league_settings; result jsonb:='{}'; role_name text;
begin
 if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if action='role' then
 select role into role_name from private.roles where user_id=uid;
 return jsonb_build_object('role',coalesce(role_name,'driver'),'verified',private.is_staff());
 elsif action='attend' then
 sid:=(payload->>'session_id')::uuid;
 select * into r from public.race_sessions where id=sid for update;
 if not found or r.status not in ('scheduled','checkin') or clock_timestamp()>=r.starts_at-interval '30 minutes' then raise exception 'Attendance closed: deadline is 30 minutes before the session'; end if;
 if not exists(select 1 from public.championships where id=r.championship_id and published) or not exists(select 1 from public.profiles where id=uid and status='approved') then raise exception 'Active driver account and published race required' using errcode='42501'; end if;
 insert into public.attendance values(sid,uid,(payload->>'attending')::boolean,clock_timestamp()) on conflict(session_id,driver_id) do update set attending=excluded.attending,updated_at=excluded.updated_at;
 elsif action='incident' then
 if not exists(select 1 from public.profiles where id=uid and status='approved') then raise exception 'Active driver account required' using errcode='42501'; end if;
 sid:=(payload->>'session_id')::uuid;
 if not exists(select 1 from public.race_sessions rs join public.championships c on c.id=rs.championship_id where rs.id=sid and c.published) then raise exception 'Unknown race'; end if;
 insert into public.incidents(session_id,reporter_id,reported_driver_id,details,evidence_url) values(sid,uid,nullif(payload->>'driver_id','')::uuid,trim(payload->>'details'),nullif(payload->>'evidence_url',''));
 elsif action='read' then
 update public.notifications set read_at=now() where id=(payload->>'id')::uuid and driver_id=uid;
 elsif action='profile' then
 update public.profiles set forename=trim(payload->>'forename'),surname=trim(payload->>'surname'),category=payload->>'category',experience=payload->>'experience',marketing_consent=coalesce((payload->>'marketing_consent')::boolean,false) where id=uid;
 update public.drivers set display_name=trim(payload->>'forename')||' '||left(trim(payload->>'surname'),1)||'.' where id=uid;
 else
 if not private.is_staff() then raise exception 'Staff permission and authenticator verification required' using errcode='42501'; end if;
 if action in ('settings','championship','race','result','remove_penalty','registration') and not private.is_staff(true) then raise exception 'Administrator permission required' using errcode='42501'; end if;
 case action
 when 'settings' then
 if length(trim(payload->>'controller_name'))<2 or position('@' in payload->>'privacy_email')<2 or length(payload->>'privacy_text')<50 or length(payload->>'regulations')<50 then raise exception 'Complete controller details, privacy notice and racing regulations first'; end if;
 update public.league_settings set league_name=payload->>'league_name',controller_name=payload->>'controller_name',privacy_email=payload->>'privacy_email',privacy_text=payload->>'privacy_text',regulations=payload->>'regulations',policy_version=policy_version+1,registration_open=(payload->>'registration_open')::boolean where id;
 when 'championship' then
 insert into public.championships(name,season,published) values(payload->>'name',payload->>'season',(payload->>'published')::boolean) returning jsonb_build_object('id',id) into result;
 when 'race' then
 insert into public.race_sessions(championship_id,title,track,starts_at) values((payload->>'championship_id')::uuid,payload->>'title',payload->>'track',(payload->>'starts_at')::timestamptz);
 when 'registration' then
 did:=(payload->>'driver_id')::uuid;
 update public.profiles set status=payload->>'status' where id=did;
 if not found then raise exception 'Driver not found'; end if;
 insert into public.notifications(driver_id,message) values(did,'Your driver access is now '||case when payload->>'status'='approved' then 'active' else 'restricted' end||'.');
 when 'session_state' then
 sid:=(payload->>'session_id')::uuid;
 select * into r from public.race_sessions where id=sid for update;
 if not found or not ((r.status='scheduled' and payload->>'status' in ('checkin','cancelled')) or (r.status='checkin' and payload->>'status' in ('live','cancelled')) or (r.status='live' and payload->>'status'='finished')) then raise exception 'Invalid session transition'; end if;
 update public.race_sessions set status=payload->>'status' where id=sid;
 when 'checkin' then
 sid:=(payload->>'session_id')::uuid; did:=(payload->>'driver_id')::uuid;
 perform 1 from public.race_sessions where id=sid and status='checkin' for update;
 if not found or not exists(select 1 from public.profiles where id=did and status='approved') then raise exception 'Check-in requires an open check-in session and active driver'; end if;
 insert into public.checkins values(sid,did,(payload->>'checked_in')::boolean) on conflict(session_id,driver_id) do update set checked_in=excluded.checked_in;
 when 'penalty' then
 sid:=(payload->>'session_id')::uuid; did:=(payload->>'driver_id')::uuid;
 if not exists(select 1 from public.profiles where id=did and status='approved') then raise exception 'Active driver required'; end if;
 insert into public.penalties(session_id,driver_id,type,seconds,reason,created_by) values(sid,did,payload->>'type',coalesce((payload->>'seconds')::numeric,0),trim(payload->>'reason'),uid) returning * into p;
 if p.type='disqualification' then update public.results set disqualified=true where session_id=sid and driver_id=did; end if;
 insert into public.notifications(driver_id,message) values(did,'Steward decision: '||p.type||case when p.type='time' then ' ('||p.seconds||' seconds)' else '' end||'. '||p.reason);
 when 'remove_penalty' then
 if length(trim(payload->>'reason'))<3 then raise exception 'Removal reason required'; end if;
 update public.penalties set removed_at=now(),removal_reason=payload->>'reason' where id=(payload->>'id')::uuid and removed_at is null returning * into p;
 if not found then raise exception 'Active penalty not found'; end if;
 if p.type='disqualification' then update public.results set disqualified=exists(select 1 from public.penalties px where px.session_id=p.session_id and px.driver_id=p.driver_id and px.type='disqualification' and px.removed_at is null) where session_id=p.session_id and driver_id=p.driver_id; end if;
 insert into public.notifications(driver_id,message) values(p.driver_id,'Penalty removed: '||p.reason||'. Reason: '||(payload->>'reason'));
 when 'incident_status' then
 update public.incidents set status=payload->>'status' where id=(payload->>'id')::uuid returning reporter_id into did;
 if not found then raise exception 'Incident not found'; end if;
 insert into public.notifications(driver_id,message) values(did,'Your incident report is now '||(payload->>'status')||'.');
 when 'result' then
 sid:=(payload->>'session_id')::uuid; did:=(payload->>'driver_id')::uuid;
 if not exists(select 1 from public.race_sessions where id=sid and status='finished') then raise exception 'Finish the session before publishing results'; end if;
 insert into public.results(session_id,driver_id,position,points,disqualified) values(sid,did,(payload->>'position')::integer,(payload->>'points')::numeric,exists(select 1 from public.penalties where session_id=sid and driver_id=did and type='disqualification' and removed_at is null)) on conflict(session_id,driver_id) do update set position=excluded.position,points=excluded.points,disqualified=excluded.disqualified;
 insert into public.notifications(driver_id,message) values(did,'Your race result and championship points have been updated.');
 when 'announcement' then
 if length(trim(payload->>'message')) not between 3 and 3000 then raise exception 'Announcement must contain 3–3000 characters'; end if;
 insert into public.notifications(driver_id,message) select id,payload->>'message' from public.profiles where status='approved';
 else raise exception 'Unknown action';
 end case;
 insert into private.audit_log(actor_id,action,payload) values(uid,action,payload);
 end if;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION private.fastlane_action(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); cid uuid; sid uuid; did uuid; r public.race_sessions; c public.championships; result jsonb; old_status text;
begin
 if uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if action='role' then perform private.claim_staff_invitation(); end if;
 if action='signup_toggle' then return private.toggle_signup((payload->>'enabled')::boolean); end if;
 if action='join_championship' then
  cid:=(payload->>'championship_id')::uuid;
  select * into c from public.championships where id=cid for update;
  if not found or not private.championship_joinable(cid) then raise exception 'Only future championships with open entries can be joined'; end if;
  if not exists(select 1 from public.profiles where id=uid and status='approved') then raise exception 'Active driver registration required' using errcode='42501'; end if;
  insert into public.championship_entries(championship_id,driver_id) values(cid,uid) on conflict do nothing;
  if found then insert into public.notifications(driver_id,message) values(uid,'You joined '||c.name||'. Open your championship dashboard to confirm attendance for each race.'); end if;
  return jsonb_build_object('championship_id',cid);
 end if;
 if action='attend' then
  sid:=(payload->>'session_id')::uuid;
  select * into r from public.race_sessions where id=sid for update;
  if not exists(select 1 from public.championship_entries where championship_id=r.championship_id and driver_id=uid) then raise exception 'Join this championship before confirming attendance'; end if;
  if r.status<>'scheduled' then raise exception 'Attendance closed: race registration has already started'; end if;
 end if;
 if action in ('start_registration','checkin','session_state','penalty','championship','championship_update','race','race_update') then
  if not private.is_staff() then raise exception 'Staff permission and authenticator verification required' using errcode='42501'; end if;
 end if;
 if action in ('championship','championship_update','race','race_update') then
  if not private.is_staff(true) then raise exception 'Administrator permission required' using errcode='42501'; end if;
 end if;
 if action in ('start_registration','checkin','session_state','penalty') then
  sid:=(payload->>'session_id')::uuid;
  select * into r from public.race_sessions where id=sid for update;
  if not found then raise exception 'Race not found'; end if;
 end if;
 if action='start_registration' or (action='session_state' and payload->>'status'='checkin') then
  if r.status<>'scheduled' then raise exception 'Registration can only start for a scheduled race'; end if;
  update public.race_sessions set status='checkin' where id=sid;
  insert into public.notifications(driver_id,message) select a.driver_id,'Registration is open for '||r.title||' at '||r.track||'. Please check in with race control.' from public.attendance a join public.profiles p on p.id=a.driver_id where a.session_id=sid and a.attending and p.status='approved';
  insert into private.audit_log(actor_id,action,payload) values(uid,'start_registration',payload);
  return jsonb_build_object('session_id',sid);
 end if;
 if action='checkin' then
  did:=(payload->>'driver_id')::uuid;
  if r.status<>'checkin' or not exists(select 1 from public.attendance a join public.profiles p on p.id=a.driver_id where a.session_id=sid and a.driver_id=did and a.attending and p.status='approved') then raise exception 'Select a registered, active driver during check-in'; end if;
 end if;
 if action='session_state' and payload->>'status'='live' then
  if r.status<>'checkin' then raise exception 'Invalid session transition'; end if;
  if exists(select 1 from public.attendance a join public.profiles p on p.id=a.driver_id left join public.checkins k on k.session_id=a.session_id and k.driver_id=a.driver_id where a.session_id=sid and a.attending and p.status='approved' and k.driver_id is null) then raise exception 'Mark every registered driver present or absent before starting'; end if;
  if not exists(select 1 from public.checkins k join public.profiles p on p.id=k.driver_id where k.session_id=sid and k.checked_in and p.status='approved') then raise exception 'At least one present driver is required to start'; end if;
 end if;
 if action='penalty' then
  did:=(payload->>'driver_id')::uuid;
  if r.status<>'live' or not exists(select 1 from public.checkins where session_id=sid and driver_id=did and checked_in) then raise exception 'Live penalties require a present driver in a live race'; end if;
 end if;
 if action='championship' then
  result:=private.dispatch(action,payload);
  update public.championships set starts_at=nullif(payload->>'starts_at','')::timestamptz,enrollment_open=coalesce((payload->>'enrollment_open')::boolean,true) where id=(result->>'id')::uuid;
  return result;
 elsif action='championship_update' then
  cid:=(payload->>'id')::uuid;
  update public.championships set name=trim(payload->>'name'),season=trim(payload->>'season'),published=(payload->>'published')::boolean,enrollment_open=(payload->>'enrollment_open')::boolean,starts_at=nullif(payload->>'starts_at','')::timestamptz where id=cid;
  if not found then raise exception 'Championship not found'; end if;
 elsif action='race' then
  insert into public.race_sessions(championship_id,title,track,starts_at,duration_minutes,format,briefing) values((payload->>'championship_id')::uuid,trim(payload->>'title'),trim(payload->>'track'),(payload->>'starts_at')::timestamptz,coalesce((payload->>'duration_minutes')::integer,60),coalesce(nullif(trim(payload->>'format'),''),'Race'),coalesce(payload->>'briefing','')) returning jsonb_build_object('id',id) into result;
 elsif action='race_update' then
  sid:=(payload->>'id')::uuid;
  select * into r from public.race_sessions where id=sid for update;
  if not found then raise exception 'Race not found'; end if;
  if r.status<>'scheduled' and (payload->>'starts_at')::timestamptz is distinct from r.starts_at then raise exception 'Only a scheduled race can be rescheduled'; end if;
  update public.race_sessions set title=trim(payload->>'title'),track=trim(payload->>'track'),starts_at=(payload->>'starts_at')::timestamptz,duration_minutes=(payload->>'duration_minutes')::integer,format=trim(payload->>'format'),briefing=coalesce(payload->>'briefing','') where id=sid;
 else
  return private.dispatch(action,payload);
 end if;
 insert into private.audit_log(actor_id,action,payload) values(uid,action,payload);
 return coalesce(result,'{}'::jsonb);
end $function$;

