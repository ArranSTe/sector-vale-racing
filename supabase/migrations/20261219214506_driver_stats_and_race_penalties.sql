-- The driver dashboard uses the same published race classification and
-- points rules as championship_standings. No membership is fabricated for
-- historical results, and no points are moved between existing drivers.
create or replace function public.driver_championship_stats()
returns table(championship_id uuid, "position" bigint, points numeric, best_finish integer, result_count bigint)
language sql stable security invoker set search_path = ''
as $$
  with my_results as (
    select s.championship_id,
           sum(case when r.disqualified then 0 else r.points end) as points,
           min(r.position) filter (where not r.disqualified and r.position > 0) as best_finish,
           count(*) as result_count
    from public.results r
    join public.race_sessions s on s.id=r.session_id
    join public.championships c on c.id=s.championship_id
    where r.driver_id=(select auth.uid()) and s.status='finished' and c.published
    group by s.championship_id
  )
  select c.id, st.position, coalesce(m.points,0), m.best_finish, coalesce(m.result_count,0)
  from public.championships c
  left join my_results m on m.championship_id=c.id
  left join lateral (
    select cs.position from public.championship_standings(c.id) cs where cs.driver_id=(select auth.uid())
  ) st on true
  where (select auth.uid()) is not null
    and c.published
    and (m.championship_id is not null or exists (
      select 1 from public.championship_entries e where e.championship_id=c.id and e.driver_id=(select auth.uid())
    ));
$$;
revoke all on function public.driver_championship_stats() from public, anon;
grant execute on function public.driver_championship_stats() to authenticated;

-- Only the necessary published penalty fields are exposed, not internal
-- reasons, removal reasons, staff IDs, or private profile data. The underlying
-- penalties table keeps its original own-driver/staff RLS.
create or replace function private.finished_race_penalty_summary(session uuid)
returns table(driver_id uuid, display_name text, type text, seconds numeric, penalty_count bigint)
language sql stable security definer set search_path = ''
as $$
  select p.driver_id, d.display_name, p.type, p.seconds, count(*)
  from public.penalties p
  join public.race_sessions s on s.id=p.session_id
  join public.championships c on c.id=s.championship_id
  join public.drivers d on d.id=p.driver_id
  where (select auth.uid()) is not null
    and p.session_id=session and s.status='finished'
    and (c.published or private.is_staff())
    and p.removed_at is null
  group by p.driver_id,d.display_name,p.type,p.seconds
  order by d.display_name,p.type,p.seconds;
$$;
revoke all on function private.finished_race_penalty_summary(uuid) from public, anon;
grant execute on function private.finished_race_penalty_summary(uuid) to authenticated;

create or replace function public.race_penalty_summary(session uuid)
returns table(driver_id uuid, display_name text, type text, seconds numeric, penalty_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select * from private.finished_race_penalty_summary(session);
$$;
revoke all on function public.race_penalty_summary(uuid) from public, anon;
grant execute on function public.race_penalty_summary(uuid) to authenticated;

-- Do not let new results be assigned to someone outside the championship.
-- Existing historical results can still be corrected without deleting data.
create or replace function private.require_result_entry()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op='UPDATE' then
    if new.session_id=old.session_id and new.driver_id=old.driver_id then return new; end if;
  end if;
  if not exists (
    select 1 from public.race_sessions s
    join public.championship_entries e on e.championship_id=s.championship_id
    where s.id=new.session_id and e.driver_id=new.driver_id
  ) and not exists (
    select 1 from public.results r where r.session_id=new.session_id and r.driver_id=new.driver_id
  ) then
    raise exception 'Select a driver entered in this championship before publishing a new race result' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.require_result_entry() from public, anon, authenticated;
create trigger result_requires_championship_entry
before insert or update of session_id, driver_id on public.results
for each row execute function private.require_result_entry();
