import {createClient} from '@supabase/supabase-js';
import {canAttend,escapeHTML as e,date} from './domain.js';
import './style.css';
import {advertisedRounds,findWinterCup} from './winter-cup.js';
import {validateRegistration} from './registration.js';
import {fetchDiscordWidget,discordCardHTML} from './discord.js';
import {joinedChampionships, upcomingSessions, driverOverviewStats, eligibleResultDrivers, reconcileDriverStats, worstRacePenalty, raceResultRows} from './dashboard.js';
const root=document.querySelector('#app');
const url=import.meta.env.VITE_SUPABASE_URL,key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db=url&&key?createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
let user=null,profile=null,role={role:'driver',verified:false},settings={},championships=[],races=[],attendance=[],notes=[],penalties=[],reports=[],drivers=[],checkins=[],standings=[],entries=[],selectedRace='',amendSection='settings',showPast=false,modalState=null,champ='',factor=null,qr='',setupKey='';
const query=async q=>{const {data,error}=await q;if(error)throw error;return data};
const action=(action,payload={})=>query(db.rpc('league_action',{action,payload}));
let refreshPromise=null,revealObserver=null,modalTrigger=null,standingsRequest=0;
let publicLoadFailed=false, joinedStandings=new Map(), ownResults=[], ownResultsFailed=false, driverStats=[], driverStatsFailed=false, staffResults=[], resultSession='';
const edgeKey=import.meta.env.VITE_SUPABASE_EDGE_ANON_KEY;
const route=()=>{const path=location.hash.slice(1).split('?')[0]||'home';return ['winter-cup','series'].includes(path)?'home':path};
const championshipRoute=id=>'championship/'+id;
const myChampionships=()=>joinedChampionships(championships,entries,user?.id);
const memberChampionship=()=>myChampionships().find(c=>route()===championshipRoute(c.id));
const driverStatus=p=>p?.status==='rejected'?'Restricted':'Active';
const routeParams=()=>new URLSearchParams(location.hash.split('?')[1]);
const go=path=>{location.hash=path};
const toast=message=>{document.querySelector('#toast').textContent=message;clearTimeout(toast.timer);toast.timer=setTimeout(()=>document.querySelector('#toast').textContent='',6500)};
const input=(name,label,type='text',value='',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${e(value)}" ${extra}></label>`;
const select=(name,label,options,value='')=>`<label>${label}<select name="${name}">${options.map(([v,t])=>`<option value="${e(v)}" ${v===value?'selected':''}>${e(t)}</option>`).join('')}</select></label>`;
const brandName='Sector Vale Racing';
const sportingRegulationsPDF='/documents/svr-sporting-regulations.pdf';
let discordState={status:'loading'}, discordRequest=null, discordCheckedAt=0;
const regulationsLink=(label='Sporting regulations (PDF)',classes='button')=>`<a class="${classes}" href="${sportingRegulationsPDF}" target="_blank" rel="noopener">${label}</a>`;
const categories=[['GT3','GT3'],['GT4','GT4'],['Both','GT3 & GT4']];
const levels=[['Beginner','Beginner — < 1,500 iRating'],['Intermediate','Intermediate — 1,500–2,500 iRating'],['Experienced','Expert — > 2,500 iRating']];
const textarea=(name,label,value='',extra='')=>`<label>${label}<textarea name="${name}" ${extra}>${e(value)}</textarea></label>`;
const form=(name,body,label='Save')=>`<form data-form="${name}">${body}<button class="primary" type="submit">${label}</button></form>`;
const badge=value=>`<span class="badge ${e(value)}">${e(value)}</span>`;
const empty=text=>`<p class="empty">${e(text)}</p>`;
const sessionSelect=()=>select('session_id','Race session',races.map(r=>[r.id,`${r.title} · ${date(r.starts_at)}`]));

const table=(head,rows)=>`<div class="tablewrap"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function shell(body){
 const page=route();
 const navLink=(path,label,extra='')=>`<a href="#${e(path)}"${page===path?' aria-current="page"':''}${extra}>${e(label)}</a>`;
 const menuWasOpen=root.querySelector('#menu-toggle')?.getAttribute('aria-expanded')==='true';
 const unread=notes.filter(n=>!n.read_at).length;
 root.innerHTML=`<a class="skip-link" href="#main-content" data-click="skip">Skip to content</a><header><a class="brand" href="#home"><img class="brand-logo" src="/branding/SVR-primary.png" alt="Sector Vale Racing — home" width="220" height="89"></a><button class="menu-toggle" id="menu-toggle" type="button" data-click="menu" aria-controls="main-nav" aria-expanded="${menuWasOpen}">Menu</button><nav id="main-nav" aria-label="Main navigation">${navLink('home','Home')}${navLink('championships','Championships')}${navLink('calendar','Calendar')}${navLink('regulations','Regulations')}${navLink('discord-welcome','Discord',' class="discord-nav-link"')}${user?`${navLink('dashboard','Dashboard')}${myChampionships().map(c=>navLink(championshipRoute(c.id),c.name,' class="championship-nav-link"')).join('')}<a class="icon" href="#notifications" aria-label="Notifications, ${unread} unread"><svg width="22" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>${unread?`<b>${unread}</b>`:''}</a><a class="icon" href="#profile" aria-label="Your profile">◉</a>${role.role!=='driver'?'<a href="#admin">Race control</a>':''}<button data-click="logout" class="quiet">Sign out</button>`:`<a href="#login">Sign in</a><a class="button ${settings.registration_open?'primary':''}" href="#register">${settings.registration_open?'Register ↗':'Registration closed'}</a>`}</nav></header><main id="main-content" tabindex="-1">${body}</main><footer><span>${e(brandName)} · Race with respect.</span><div><a href="#privacy">Privacy</a><a href="#regulations">Racing regulations</a><a href="#discord-welcome">Discord</a><a href="#credits">Image credits</a><span>All times: UK</span></div></footer>${modalHTML()}`;
 if(modalState)document.querySelector("#league-modal").showModal();
 if(root.querySelector('[data-discord-card]'))updateDiscord();
 revealObserver?.disconnect();
 if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&'IntersectionObserver' in window){revealObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('is-visible');revealObserver.unobserve(entry.target)}},{threshold:0.06});root.querySelectorAll('.racecard,.featuregrid article,.panel,.notification').forEach(el=>{el.classList.add('reveal-ready');revealObserver.observe(el)})}
}
function refresh(){if(refreshPromise)return refreshPromise;refreshPromise=loadLeague().finally(()=>refreshPromise=null);return refreshPromise}
async function loadLeague(){
 if(!db){shell(`<section class="page narrow"><p class="eyebrow">CONFIGURATION REQUIRED</p><h1>League connection pending</h1><p>This application needs its dedicated Supabase project before registration and racing features can run.</p></section>`);return}

 try{
 user=(await db.auth.getUser()).data.user;
 [settings,championships,races]=await Promise.all([
 query(db.from('league_settings').select('*').single()),query(db.from('championships').select('*').order('season',{ascending:false})),query(db.from('race_sessions').select('*').order('starts_at'))
 ]);
 if(!champ||!championships.some(c=>c.id===champ))champ=championships.find(c=>c.published)?.id||championships[0]?.id||'';
 profile=null;role={role:'driver',verified:false};attendance=[];notes=[];penalties=[];reports=[];drivers=[];checkins=[];entries=[];joinedStandings=new Map();ownResults=[];ownResultsFailed=false;driverStats=[];driverStatsFailed=false;staffResults=[];
 if(user){
 [profile,role,attendance,notes,penalties,reports]=await Promise.all([
 query(db.from('profiles').select('*').eq('id',user.id).single()),action('role'),query(db.from('attendance').select('*')),query(db.from('notifications').select('*').order('created_at',{ascending:false}).limit(100)),query(db.from('penalties').select('*').order('created_at',{ascending:false})),query(db.from('incidents').select('*').order('created_at',{ascending:false}))
 ]);
 entries=await query(db.from('championship_entries').select('*'));
 let summaryRows=[],summaryFailed=false;
 await Promise.all([
   (async()=>{try{summaryRows=await query(db.rpc('driver_championship_stats'))||[]}catch{summaryFailed=true}})(),
   (async()=>{try{ownResults=await query(db.from('results').select('session_id,driver_id,position,points,disqualified').eq('driver_id',user.id))||[]}catch{ownResultsFailed=true}})()
 ]);
 const relevant=new Set([...myChampionships().map(c=>c.id),...summaryRows.map(row=>row.championship_id),...races.filter(r=>r.status==='finished'&&ownResults.some(x=>x.session_id===r.id)).map(r=>r.championship_id)]);
 await Promise.all([...relevant].map(async id=>{try{joinedStandings.set(id,await query(db.rpc('championship_standings',{championship:id}))||[])}catch{joinedStandings.set(id,null)}}));
 driverStats=reconcileDriverStats({championships,entries,sessions:races,ownResults,standingsByChampionship:joinedStandings,summaryRows,driverId:user.id,ownResultsFailed,summaryFailed});
 driverStatsFailed=summaryFailed&&ownResultsFailed;

 if(role.verified)[drivers,checkins,staffResults]=await Promise.all([query(db.from('profiles').select('*').order('surname')),query(db.from('checkins').select('*')),query(db.from('results').select('session_id,driver_id,position,points,disqualified'))]);
 }
 publicLoadFailed=false;
 try{await loadStandings(champ)}catch{toast('Standings are temporarily unavailable.')}
 render();return true;
 }catch(err){
 publicLoadFailed=true;
 if(['home','regulations','discord-welcome'].includes(route()))render();
 else shell(`<section class="page narrow"><h1>We couldn’t load the league</h1><p>${e(err.message)}</p><button data-click="retry">Try again</button></section>`);
 return false
 }
}
async function loadStandings(id){
 const request=++standingsRequest;
 const rows=id?await query(db.rpc('championship_standings',{championship:id})):[];
 if(request!==standingsRequest)return false;
 standings=rows;
 return true;
}
function raceCards(list,withAttendance=false){return list.length?list.map(r=>{
 const attending=attendance.find(a=>a.session_id===r.id&&a.driver_id===user?.id)?.attending||false;
 const deadline=new Date(new Date(r.starts_at).getTime()-1800000);
 const member=entries.some(x=>x.championship_id===r.championship_id&&x.driver_id===user?.id);
 const open=canAttend(r.starts_at,Date.now(),r.status)&&r.status==='scheduled'&&profile?.status==='approved'&&member;
 return `<article class="racecard"><div class="race-date">${new Date(r.starts_at).toLocaleDateString('en-GB',{day:'2-digit',month:'short',timeZone:'Europe/London'})}</div><div class="race-detail"><small>${e(championships.find(c=>c.id===r.championship_id)?.name||'Championship')}</small><h3>${e(r.title)}</h3><p>${e(r.track)} · ${date(r.starts_at)}</p>${withAttendance?`<small>Attendance closes ${date(deadline)}</small>`:''}</div><div>${badge(r.status)}${withAttendance?`<label class="toggle"><input type="checkbox" data-attend="${r.id}" ${attending?'checked':''} ${open?'':'disabled'}><span>${attending?'Attending':!member?'Join championship':open?'Attend':'Closed'}</span></label>`:''}</div></article>`
 }).join(''):empty('No races have been published yet.');}
function championshipPicker(){return select('championship','Championship',championships.map(c=>[c.id,`${c.name} · ${c.season}`]),champ)}
function standingsTable(rows=standings,highlightOwn=false){
 if(rows===null)return empty('Standings are temporarily unavailable.');
 return rows.length?table(['Pos','Driver','Wins','Points'],rows.map(row=>[`${e(row.position)}`,e(row.display_name)+(highlightOwn&&row.driver_id===user?.id?' <span class="your-driver">You</span>':''),e(row.wins),`<strong>${e(row.points)}</strong>`])):empty('Standings will appear when the first results are published.');
}
function render(){
 const page=route();
 if(publicLoadFailed&&!['home','regulations','discord-welcome'].includes(page)){
  shell('<section class="page narrow"><h1>League connection unavailable</h1><button data-click="retry">Try again</button></section>');
  return;
 }
 if(!user&&(['dashboard','profile','notifications','incident','admin','steward','amend','verify','password'].includes(page)||page.startsWith('championship/'))){go('login');return}
 let body='';
 if(page==='home')body=winterHero()+winterCupSchedule()+`<section class="page cup-section">${discordPanel()} </section>`;
 else if(page==='discord-welcome')body=`<section class="page narrow discord-welcome"><h1>Join the SVR Discord.</h1><p>Join the Discord server below for race briefings and announcements. Once you’ve joined, return here to continue.</p>${discordPanel(true)}<a class="button" href="${user?'#dashboard':'#login'}">${user?'Continue to driver dashboard':'Sign in to your driver account'}</a></section>`;
 else if(page==='register')body=`<section class="page narrow"><p class="eyebrow">YOUR NEXT CHAPTER</p><h1>Your next chapter starts here.</h1><p>Create your driver profile, choose your preferred racing category and join an open championship.</p><p class="notice">Registration does not reserve a grid place or confirm race entry. Championship membership and session attendance are separate steps.</p>${settings.registration_open?form('register',`<div class="twocol">${input('forename','Forename','text','','required maxlength="80" autocomplete="given-name"')}${input('surname','Surname','text','','required maxlength="80" autocomplete="family-name"')}</div>${input('email','Email','email','','required autocomplete="email"')}${input('password','Password','password','','required minlength="12" autocomplete="new-password"')}${select('category','Racing category preference',categories,['GT3','GT4','Both'].includes(new URLSearchParams(location.hash.split('?')[1]).get('category'))?new URLSearchParams(location.hash.split('?')[1]).get('category'):'GT3')}${select('experience','iRating band',levels)}<label class="check"><input name="privacy_acknowledged" type="checkbox" required><span>I have read the <a href="#privacy" target="_blank" rel="noopener">privacy notice</a> and understand how my information is used to manage the league.</span></label><label class="check"><input name="regulations_accepted" type="checkbox" required><span>I accept the <a href="#regulations" target="_blank" rel="noopener">racing regulations</a> (including the <a href="${sportingRegulationsPDF}" target="_blank" rel="noopener">sporting regulations PDF</a>).</span></label><p class="muted">Your public race results use your forename and surname initial. Your email is private. Your driver account is active immediately. No email-confirmation link or manual approval is required. After registering, you'll be taken to the Discord welcome page to join the server.</p>`,'Register →'):empty('Registration is not open yet. Please check back once the league publishes its privacy notice and racing regulations.')}<p>Already registered? <a href="#login">Sign in</a></p></section>`;
 else if(page==='setup')body=`<section class="page narrow"><p class="eyebrow">LEAGUE OWNER</p><h1>Set up your account.</h1><p>This route is reserved for the owner email assigned during deployment. Your email must be verified before any staff role is assigned, and an authenticator code is required to enter race control.</p>${form('owner_setup',input('forename','Forename','text','','required maxlength="80" autocomplete="given-name"')+input('surname','Surname','text','','required maxlength="80" autocomplete="family-name"')+input('email','Owner email','email','','required autocomplete="email"')+input('password','Password','password','','required minlength="12" autocomplete="new-password"')+select('category','Racing category preference',categories,['GT3','GT4','Both'].includes(new URLSearchParams(location.hash.split('?')[1]).get('category'))?new URLSearchParams(location.hash.split('?')[1]).get('category'):'GT3')+select('experience','iRating band',levels),'Create owner account')}<p class="muted">Your account details are used for league administration and processed by Supabase. Public driver registration remains closed until the owner publishes the privacy notice and racing regulations. This setup does not record acceptance of unpublished racing regulations.</p></section>`;
 else if(page==='login')body=`<section class="page narrow"><p class="eyebrow">WELCOME BACK</p><h1>Back on track.</h1>${form('login',input('email','Email','email','','required autocomplete="email"')+input('password','Password','password','','required autocomplete="current-password"'),'Sign in →')}<a href="#reset">Forgot your password?</a></section>`;
 else if(page==='reset')body=`<section class="page narrow"><p class="eyebrow">ACCOUNT SUPPORT</p><h1>Need help signing in?</h1><p>Contact the league organiser for account recovery. Include the email you registered with; do not send your password or authenticator codes.</p><a class="button primary" href="mailto:${e(settings.privacy_email)}?subject=SVR%20account%20help">Contact league support ↗</a><p>Already signed in? You can change your password in your profile.</p><a href="#login">Back to sign in</a></section>`;
 else if(page==='password')body=`<section class="page narrow"><h1>Choose a new password</h1>${form('password',input('password','New password','password','','required minlength="12" autocomplete="new-password"'),'Update password')}</section>`;
 else if(page==='dashboard')body=driverHQ();
 else if(page.startsWith('championship/'))body=championshipDashboard();
 else if(page==='championships')body=championshipsPage();
 else if(page==='calendar')body=`<section class="page"><p class="eyebrow">PLAN YOUR SEASON</p><h1>Race calendar.</h1><p>Attendance closes exactly 30 minutes before each session. All times shown are UK local time.</p>${championshipPicker()}${raceCards(races.filter(r=>r.championship_id===champ),!!user)}</section>`;
 else if(page==='profile')body=`<section class="page narrow"><p class="eyebrow">YOUR DRIVER DETAILS</p><h1>Profile.</h1><p>${e(user.email)} · ${badge(driverStatus(profile))}</p>${form('profile',input('forename','Forename','text',profile.forename,'required maxlength="80"')+input('surname','Surname','text',profile.surname,'required maxlength="80"')+select('category','Category preference',categories,profile.category)+select('experience','iRating band',levels,profile.experience)+`<label class="check"><input name="marketing_consent" type="checkbox" ${profile.marketing_consent?'checked':''}><span>Optional marketing emails</span></label>`)}<h2>Account security</h2><a class="button" href="#password">Change password</a> <a class="button" href="#verify">Set up or verify authenticator</a><p>For a copy of your information, correction or account deletion, contact <a href="mailto:${e(settings.privacy_email)}">${e(settings.privacy_email)}</a>.</p></section>`;
 else if(page==='notifications')body=`<section class="page narrow"><p class="eyebrow">FROM RACE CONTROL</p><h1>Notifications.</h1>${notes.length?notes.map(n=>`<article class="notification ${n.read_at?'':'unread'}"><small>${date(n.created_at)}</small><p>${e(n.message)}</p>${!n.read_at?`<button data-read="${n.id}">Mark as read</button>`:''}</article>`).join(''):empty('You’re all caught up. New steward decisions and announcements appear here.')}</section>`;
 else if(page==='incident')body=`<section class="page narrow"><h1>Report an incident.</h1><p><a href="${sportingRegulationsPDF}" target="_blank" rel="noopener">Read the sporting regulations</a> before submitting your report.</p>${form('incident',sessionSelect()+textarea('details','What happened? Include lap, corner and car numbers.','','required minlength="10" maxlength="5000"')+input('evidence_url','Evidence link (optional)','url','','pattern="https://.*"'),'Submit incident')}<h2>Your reports</h2>${reports.filter(r=>r.reporter_id===user.id).map(r=>`<article class="notification">${badge(r.status)}<p>${e(r.details)}</p></article>`).join('')||empty('No incident reports submitted.')}</section>`;
 else if(['admin','steward','amend'].includes(page)){
 if(role.role==='driver')body=`<section class="page narrow"><h1>Access restricted</h1><p>Race control requires an assigned staff role.</p></section>`;
 else if(!role.verified)body=`<section class="page narrow"><h1>Verify your identity.</h1><p>Use your authenticator to unlock race control.</p><a class="button primary" href="#verify">Continue to verification</a></section>`;
 else body=adminPage(page);
 }else if(page==='verify')body=`<section class="page narrow"><h1>Authenticator verification.</h1><p>Staff access requires a six-digit code from your authenticator app.</p><button data-click="setupmfa">Set up / select authenticator</button><div id="mfa-qr">${qr?`<p>Scan this code using your authenticator app.</p><img alt="Authenticator setup QR code" src="${e(qr)}"><h2>Using this phone?</h2><p>Copy the setup key below. In your authenticator app, add an account manually, paste the key and choose <strong>Time based</strong>. Return here and enter its six-digit code.</p><label>Setup key<input id="mfa-setup-key" type="text" readonly autocomplete="off" spellcheck="false" value="${e(setupKey)}"></label><button data-click="copysetupkey" type="button">Copy setup key</button><p class="muted">Keep this key private. It can generate your verification codes.</p>`:''}</div>${factor?form('verify',input('code','Six-digit code','text','','required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6"'),'Verify'):''}</section>`;
 else if(page==='credits')body=`<section class="page narrow"><h1>Image credits.</h1><p>GT3 racing photography by <a href="https://commons.wikimedia.org/wiki/User:MarcelX42" target="_blank" rel="noopener">MarcelX42</a>, via Wikimedia Commons, licensed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Images are resized and cropped by the slideshow; the photography remains available under this license. No endorsement is implied.</p><ul><li><a href="https://commons.wikimedia.org/wiki/File:2024_6_Hours_of_Spa-Francorchamps_Proton_Competition_Ford_Mustang_GT3_No.88_(DSC04264).jpg">Ford Mustang GT3 No.88 at Spa 2024</a></li><li><a href="https://commons.wikimedia.org/wiki/File:2024_6_Hours_of_Spa-Francorchamps_Iron_Dames_Lamborghini_Hurac%C3%A1n_GT3_Evo2_No.85_(DSC02627).jpg">Iron Dames Lamborghini GT3 No.85 at Spa 2024</a></li><li><a href="https://commons.wikimedia.org/wiki/File:2024_6_Hours_of_Spa-Francorchamps_Manthey_PureRxcing_Porsche_911_GT3_R_No.92_(DSC05555).jpg">Porsche 911 GT3 R No.92 at Spa 2024</a></li></ul></section>`;
 else if(page==='regulations')body=regulationsPage();
 else if(page==='privacy')body=`<section class="page narrow"><h1>Privacy notice</h1><p class="muted">Version ${settings.policy_version}</p><div class="prose">${e(settings.privacy_text)||'The league has not published this document yet.'}</div><p>Data controller: ${e(settings.controller_name)}<br>Contact: ${e(settings.privacy_email)}</p></section>`;
 else body=`<section class="page narrow"><h1>Page not found</h1><a href="#home">Return home</a></section>`;
 shell(body);
}
function discordPanel(welcome=false){
 return `<article class="panel discord-panel${welcome?' discord-panel-welcome':''}">${welcome?'':`<div class="discord-copy"><h2>Join the SVR Discord</h2><p>Connect with other drivers and keep up with race announcements and briefings.</p></div>`}<div class="discord-card" data-discord-card aria-label="Sector Vale Racing Discord server" aria-live="polite">${discordCardHTML(discordState,e)}</div></article>`;
}
function discordCommunityPrompt(){
 return '<aside class="discord-community" aria-label="SVR Discord community"><div><h2>Race with the SVR community.</h2><p>Join the driver chat, follow race announcements and get ready for the next session.</p></div><a class="button discord-community-link" href="#discord-welcome">Join our Discord ↗</a></aside>';
}
function repaintDiscord(){
 const card=root.querySelector('[data-discord-card]');
 if(card)card.innerHTML=discordCardHTML(discordState,e);
}
function updateDiscord(force=false){
 if(discordRequest||(!force&&discordCheckedAt&&Date.now()-discordCheckedAt<60000))return;
 if(force){discordState={status:'loading'};repaintDiscord()}
 discordRequest=fetchDiscordWidget().then(data=>{discordState={status:'ready',...data}}).catch(()=>{discordState={status:'error'}}).finally(()=>{discordRequest=null;discordCheckedAt=Date.now();repaintDiscord()});
}
function regulationsPage(){
 return `<section class="page narrow"><h1>Sporting regulations.</h1><article class="panel regulations-document"><h2>SVR Racing Guidelines</h2><p class="muted">December 2026 · PDF · 20 pages</p><p>The official league-wide rulebook, covering attendance, racing standards, championship scoring, penalties and stewarding.</p><div class="buttonrow">${regulationsLink('Open regulations PDF','button primary')}<a class="button" href="${sportingRegulationsPDF}" download="SVR Sporting Regulations.pdf">Download PDF</a></div></article>${settings.regulations?`<details class="panel regulations-summary"><summary>Website rules summary · version ${e(settings.policy_version)}</summary><div class="prose">${e(settings.regulations)}</div></details>`:''}</section>`;
}
function winterHero(){
 return `<section class="cup-hero"><img class="cup-photo" src="/images/gt3-2.jpg" alt="" loading="eager"><div class="cup-hero-copy"><p class="eyebrow">Sector Vale Racing · iRacing</p><h1>Porsche<br>Winter Cup <em>2027</em></h1><p>Four rounds of single-make iRacing in the Porsche 718 Cayman GT4 Clubsport MR.</p><div class="cup-actions"><a class="button primary" href="#championships?cup=porsche">Championships &amp; standings</a><a class="button" href="#calendar">Full league calendar</a></div><a class="discord-hero-link" href="#discord-welcome">Join our Discord <span aria-hidden="true">↗</span></a></div></section>`;
}
function winterCupSchedule(){
 const cup=findWinterCup(championships);
 const rounds=cup?races.filter(r=>r.championship_id===cup.id):[];
 const canJoin=cup&&futureChampionships().some(c=>c.id===cup.id);
 const advertised=advertisedRounds.map(({track,startsAt},index)=>`<article class="racecard"><div class="race-date">Round ${index+1}</div><div class="race-detail"><h3>${track}</h3><p>Qualifying · <time datetime="${startsAt}">${date(startsAt)} GMT</time></p></div></article>`).join('');
 return `<section class="page cup-section"><div class="sectionhead"><div><p class="eyebrow">Winter Cup · UK local time</p><h2>Race schedule</h2></div>${canJoin?'<button class="primary" data-click="joinchamp" data-cup="porsche">Enter the Winter Cup</button>':''}</div>${publicLoadFailed?`<p class="muted">Advertised dates. Check the league calendar for confirmed sessions and attendance.</p>${advertised}`:raceCards(rounds,!!user)}${publicLoadFailed?'<p role="status">Live championship data is temporarily unavailable.</p><button data-click="retry">Reload live data</button>':''}</section>`;
}
function driverName(id){const d=drivers.find(d=>d.id===id);return d?d.forename+' '+d.surname:'Driver'}
function joinedRaces(){const ids=new Set(entries.filter(x=>x.driver_id===user?.id).map(x=>x.championship_id));return races.filter(r=>ids.has(r.championship_id))}
function futureChampionships(){return championships.filter(c=>{
 const sessions=races.filter(r=>r.championship_id===c.id&&r.status!=='cancelled');
 const times=[c.starts_at,...sessions.map(r=>r.starts_at)].filter(Boolean).map(x=>new Date(x).getTime());
 return c.published&&c.enrollment_open&&times.length&&Math.min(...times)>Date.now()&&!sessions.some(r=>['checkin','live','finished'].includes(r.status))&&!entries.some(x=>x.championship_id===c.id&&x.driver_id===user?.id);
})}
function nextSessionCard(next){
 if(!next)return '';
 const nextChamp=championships.find(c=>c.id===next.championship_id);
 return `<article class="next-race"><div><p class="eyebrow">YOUR NEXT SESSION</p><h2>${e(next.title)}</h2><p>${e(next.track)} · ${e(nextChamp?.name)}</p></div><div class="race-facts"><div><small>SESSION START · UK</small><strong>${date(next.starts_at)}</strong></div><div><small>FORMAT / DURATION</small><strong>${e(next.format)} · ${e(next.duration_minutes)} minutes</strong></div><div><small>ATTENDANCE DEADLINE</small><strong>${date(new Date(new Date(next.starts_at)-1800000))}</strong></div><div><small>YOUR ATTENDANCE</small><strong>${attendance.some(a=>a.session_id===next.id&&a.driver_id===user.id&&a.attending)?'Confirmed':'Not confirmed'} · ${e(next.status)}</strong></div></div>${next.briefing?`<p class="briefing">${e(next.briefing)}</p>`:''}</article>`;
}
function driverHQ(){
 const own=joinedRaces(),upcoming=upcomingSessions(own),past=own.filter(r=>r.status==='finished'||(!['checkin','live'].includes(r.status)&&new Date(r.starts_at)<=new Date()));
 const overview=driverOverviewStats(championships,driverStats),best=overview.best,standing=best?.standing;
 const unavailable=driverStatsFailed||driverStats.some(row=>row.points==null);
 const rankUnavailable=driverStats.some(row=>row.position_unavailable);
 const noClassification=driverStats.some(row=>Number(row.result_count)===0&&own.some(r=>r.championship_id===row.championship_id&&r.status==='finished'));
 return `<section class="page"><div class="sectionhead"><div><p class="eyebrow">DRIVER HQ</p><h1>Welcome, ${e(profile.forename)}.</h1><p class="muted">Your championships. Your next challenge.</p></div><div class="buttonrow"><a class="button" href="#regulations">Sporting regulations</a><a class="button" href="#championships">Join a championship ↗</a></div></div>${profile.status==='rejected'?'<p class="notice">Your driver access is restricted. Contact the organiser for help.</p>':''}<div class="stats"><article><small>HIGHEST CHAMPIONSHIP POSITION</small><strong${standing?'':' class="stat-title"'}>${standing?'P'+e(standing.position):rankUnavailable||driverStatsFailed?'Unavailable':'Unranked'}</strong><span>${best?e(best.championship.name):rankUnavailable||driverStatsFailed?'Standings unavailable':noClassification?'Awaiting published result':'No ranked championship yet'}</span></article><article><small>SEASON POINTS</small><strong${unavailable?' class="stat-title"':''}>${unavailable?'Unavailable':e(overview.points)}</strong><span>Total across your championships</span></article><article><small>YOUR CHAMPIONSHIPS</small><strong>${myChampionships().length}</strong><span>Manage each race below</span></article></div>${unavailable?'<p class="muted" role="status">Some championship standings could not be loaded.</p>':''}${nextSessionCard(upcoming[0])}<section class="calendar-panel"><div class="sectionhead"><div><p class="eyebrow">YOUR SEASON</p><h2>Your calendar</h2></div><div class="buttonrow"><button class="history-button ${showPast?'selected':''}" data-click="past" aria-pressed="${showPast}">Past races (${past.length})</button><a class="button quiet" href="#incident">Report incident ↗</a></div></div><p class="muted">Only championships you have joined appear here. Confirm each race before its attendance deadline.</p>${showPast?(past.length?past.map(r=>`<article class="racecard past-race"><div class="race-detail"><small>${e(championships.find(c=>c.id===r.championship_id)?.name)}</small><h3>${e(r.title)}</h3><p>${e(r.track)} · ${date(r.starts_at)}</p>${badge(r.status)}</div><button data-click="raceresults" data-id="${r.id}">Standings ↗</button></article>`).join(''):empty('No past races in your championships yet.')):raceCards(upcoming,true)}</section><div class="sectionhead"><h2>Championship standings</h2>${championshipPicker()}</div>${standingsTable()}${discordPanel()}</section>`;
}
function championshipDashboard(){
 const c=memberChampionship();
 if(!c)return `<section class="page narrow"><h1>Championship dashboard unavailable</h1><p>Join a championship to access its driver dashboard.</p><a class="button primary" href="#championships">View championships ↗</a></section>`;
 const sessions=races.filter(r=>r.championship_id===c.id),upcoming=upcomingSessions(sessions),finished=sessions.filter(r=>r.status==='finished').sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
 const rows=joinedStandings.get(c.id)??null,standing=driverStats.find(row=>row.championship_id===c.id);
 const awaitResult=finished.length>0&&!standing?.result_count;
 const position=standing?.position;
 const bestFinish=standing?.best_finish;
 const disqualified=finished.some(r=>ownResults.some(x=>x.session_id===r.id&&x.driver_id===user.id&&x.disqualified)||penalties.some(p=>p.session_id===r.id&&p.driver_id===user.id&&p.type==='disqualification'&&!p.removed_at));
 const positionUnavailable=standing?.position_unavailable||driverStatsFailed;
 const pointsUnavailable=standing?.points===null||driverStatsFailed;
 const finishUnavailable=standing?.best_finish_unavailable||driverStatsFailed;
 return `<section class="page championship-dashboard"><div class="sectionhead"><div><p class="eyebrow">CHAMPIONSHIP DASHBOARD · ${e(c.season)}</p><h1>${e(c.name)}</h1></div><div class="buttonrow"><a class="button" href="#regulations">Sporting regulations</a><a class="button" href="#dashboard">Driver dashboard ↗</a></div></div><div class="stats"><article><small>YOUR POSITION</small><strong${position?'':' class="stat-title"'}>${position?'P'+e(position):positionUnavailable?'Unavailable':'Unranked'}</strong><span>${position?'Overall championship standings':positionUnavailable?'Standings unavailable':awaitResult?'Awaiting published result':'Not ranked yet'}</span></article><article><small>YOUR SEASON POINTS</small><strong${pointsUnavailable?' class="stat-title"':''}>${pointsUnavailable?'Unavailable':e(standing?.points??0)}</strong><span>Points from published results</span></article><article><small>YOUR BEST FINISH</small><strong${!bestFinish&&(finishUnavailable||!disqualified)?' class="stat-title"':''}>${bestFinish?'P'+e(bestFinish):finishUnavailable?'Unavailable':disqualified?'DQ':'No finish'}</strong><span>${bestFinish?'Best classified race result':finishUnavailable?'Results unavailable':disqualified?'Disqualified · no valid finish':'No classified finish yet'}</span></article></div>${nextSessionCard(upcoming[0])}<section class="calendar-panel"><h2>Upcoming sessions</h2>${raceCards(upcoming,true)}</section><section class="champ-section"><h2>Championship standings</h2>${standingsTable(rows,true)}</section><section class="champ-section"><h2>Race results</h2>${ownResultsFailed?'<p role="status" class="muted">Personal results are temporarily unavailable. Full race results are still available below.</p>':''}${finished.length?table(['Race','Date','Your result','Points','Classification'],finished.map(r=>{
 const result=ownResults.find(x=>x.session_id===r.id);
 const decisions=penalties.filter(p=>p.session_id===r.id&&p.driver_id===user.id&&!p.removed_at);
 const penalty=worstRacePenalty(decisions,result?.disqualified);
 return [e(r.title)+'<br><small>'+e(r.track)+'</small>',date(r.starts_at),penalty?.type==='dq'?resultPenaltyBadge(penalty):(result?.position?'P'+e(result.position):'<span class="muted">Awaiting result</span>')+resultPenaltyBadge(penalty),penalty?.type==='dq'?0:result?e(result.points):'—',`<button data-click="raceresults" data-id="${e(r.id)}">Full results ↗</button>`];
 })):empty('Race results will appear here after the first session is finished.')}</section></section>`;
}
function championshipsPage(){return `<section class="page"><div class="sectionhead"><div><p class="eyebrow">THE SEASON SO FAR</p><h1>Championships.</h1></div><button class="primary" data-click="joinchamp">Sign up to a championship ↗</button></div>${entries.filter(x=>x.driver_id===user?.id).length?`<p class="muted">Your entries: ${entries.filter(x=>x.driver_id===user?.id).map(x=>e(championships.find(c=>c.id===x.championship_id)?.name)).join(' · ')}</p>`:''}${championshipPicker()}${standingsTable()}<p class="muted">Entries are available for future championships with open registration. Ongoing championships cannot be joined. Points ties use wins; exact ties share rank.</p>${discordCommunityPrompt()}</section>`}
function championshipFields(c={}){return input('name','Championship name','text',c.name||'','required maxlength="150"')+input('season','Season','text',c.season||String(new Date().getFullYear()),'required')+input('starts_at','Championship start (device local time)','datetime-local',localInput(c.starts_at),'')+select('published','Visibility',[['false','Draft'],['true','Public']],String(c.published??false))+select('enrollment_open','Championship signups',[['true','Open for future entries'],['false','Closed']],String(c.enrollment_open??true))}
function localInput(value){if(!value)return '';const d=new Date(value);return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
function raceFields(r={}){return (!r.id?select('championship_id','Championship',championships.map(c=>[c.id,c.name])):'')+input('title','Session title','text',r.title||'','required maxlength="150"')+input('track','Circuit','text',r.track||'','required maxlength="150"')+input('starts_at','Session start (device local time)','datetime-local',localInput(r.starts_at),'required')+input('duration_minutes','Duration (minutes)','number',r.duration_minutes||60,'required min="1" max="1440"')+input('format','Session format','text',r.format||'Race','required maxlength="100"')+textarea('briefing','Driver briefing / next-race information',r.briefing||'','maxlength="5000"')}
function adminPage(page){
 const tabs=`<div class="control-nav"><a class="${page==='admin'?'active':''}" href="#admin">Overview</a><a class="${page==='steward'?'active':''}" href="#steward">Steward</a>${role.role==='admin'?`<a class="${page==='amend'?'active':''}" href="#amend">Amend</a>`:''}</div>`;
 let content='';
 if(page==='admin')content=`<div class="control-overview"><a class="panel overview-card" href="#steward"><span class="eyebrow">01 / RACE DAY</span><h2>Steward</h2><p>Open registration, check drivers in, start racing and manage live decisions.</p><strong>Open race desk ↗</strong></a>${role.role==='admin'?`<a class="panel overview-card" href="#amend"><span class="eyebrow">02 / LEAGUE MANAGEMENT</span><h2>Amend</h2><p>Championships, race details, drivers, results and league settings.</p><strong>Manage league ↗</strong></a>`:''}</div><div class="stats"><article><small>UPCOMING RACES</small><strong>${races.filter(r=>r.status==='scheduled').length}</strong><span>Scheduled sessions</span></article><article><small>ACTIVE DRIVERS</small><strong>${drivers.filter(d=>d.status==='approved').length}</strong><span>Registered drivers</span></article><article><small>OPEN INCIDENTS</small><strong>${reports.filter(r=>r.status!=='resolved').length}</strong><span>Steward review needed</span></article></div>`;
 else if(page==='steward')content=stewardPage();
 else if(role.role!=='admin')content=empty('Amend requires administrator permissions.');
 else content=amendPage();
 return `<section class="page control-page"><p class="eyebrow">Sector Vale Racing / RACE CONTROL</p><h1>${page==='admin'?'Race control.':page==='steward'?'Steward.':'Amend.'}</h1>${tabs}${page==='steward'?`<div class="regulations-shortcut">${regulationsLink()}<span class="muted">Opens in a new tab, so you can keep the race desk open.</span></div>`:''}${content}</section>`;
}
function roster(r){return attendance.filter(a=>a.session_id===r.id&&a.attending).map(a=>drivers.find(d=>d.id===a.driver_id)).filter(d=>d?.status==='approved')}
function stewardPage(){
 const r=races.find(r=>r.id===selectedRace);
 if(!r){const list=races.filter(r=>['checkin','live'].includes(r.status)||(r.status==='scheduled'&&new Date(r.starts_at)>new Date())).sort((a,b)=>(a.status==='live'?-1:0)-(b.status==='live'?-1:0)||new Date(a.starts_at)-new Date(b.starts_at));return `<div class="sectionhead"><div><h2>Choose a race</h2><p class="muted">Registration → driver check-in → live penalties</p></div></div>${list.length?list.slice(0,12).map(r=>`<article class="racecard control-race"><div class="race-detail"><small>${e(championships.find(c=>c.id===r.championship_id)?.name)}</small><h3>${e(r.title)}</h3><p>${e(r.track)} · ${date(r.starts_at)} · ${r.duration_minutes} min</p><p>${roster(r).length} registered drivers</p>${badge(r.status)}</div><button class="primary" data-click="${r.status==='scheduled'?'startregistration':'openrace'}" data-id="${r.id}">${r.status==='scheduled'?'Start registration':r.status==='live'?'Live penalties →':'Continue check-in →'}</button></article>`).join(''):empty('No upcoming races. Create sessions in Amend.')}<details class="panel"><summary>Incident review & announcements</summary>${incidentReview()}</details>`}
 const people=roster(r),present=people.filter(d=>checkins.some(k=>k.session_id===r.id&&k.driver_id===d.id&&k.checked_in)),remaining=people.filter(d=>!checkins.some(k=>k.session_id===r.id&&k.driver_id===d.id));
 const steps=`<div class="race-steps"><span class="done">01 Registration</span><span class="${r.status==='checkin'?'current':'done'}">02 Check-in</span><span class="${r.status==='live'?'current':''}">03 Live penalties</span></div>`;
 let list='';
 if(r.status==='checkin')list=`<p class="muted">Select green for present or red for absent beside every driver. ${remaining.length} still to mark.</p><div class="driver-list">${people.map(d=>{const check=checkins.find(k=>k.session_id===r.id&&k.driver_id===d.id);return `<article class="driver-row"><div><h3>${e(d.forename+' '+d.surname)}</h3><small>${check?check.checked_in?'Present':'Absent':'Awaiting decision'}</small></div><div class="checkin-buttons"><button class="absent ${check&&!check.checked_in?'selected':''}" aria-label="Mark ${e(d.forename+' '+d.surname)} absent" aria-pressed="${!!check&&!check.checked_in}" data-click="markdriver" data-id="${d.id}" data-present="false">✕ <span>Absent</span></button><button class="present ${check?.checked_in?'selected':''}" aria-label="Mark ${e(d.forename+' '+d.surname)} present" aria-pressed="${!!check?.checked_in}" data-click="markdriver" data-id="${d.id}" data-present="true">✓ <span>Present</span></button></div></article>`}).join('')||empty('No active drivers confirmed attendance for this race.')}</div><div class="race-start-bar"><span>${present.length} present · ${people.length-present.length-remaining.length} absent</span><button class="primary large" data-click="startrace" ${remaining.length||!present.length?'disabled':''}>Start →</button></div>`;
 else if(r.status==='live')list=`<div class="sectionhead"><div><h2>Live penalty desk</h2><p class="muted">Only drivers marked present appear here. Select a penalty, choose a reason, then give it.</p></div><button data-click="finishrace">Finish race</button></div><div class="driver-list">${present.map(d=>`<article class="driver-row penalty-driver"><div><h3>${e(d.forename+' '+d.surname)}</h3><div class="penalty-history">${penalties.filter(p=>p.driver_id===d.id&&p.session_id===r.id&&!p.removed_at).map(p=>`<span class="badge" title="${e(p.reason)}">${e(penaltyLabel(p.type,p.seconds))} · ${e(p.reason)}</span>`).join('')||'<small>No decisions</small>'}</div></div><div class="penalty-buttons">${penaltyChoices.map(([type,label,seconds])=>`<button class="penalty-${type}" data-click="givepenalty" data-id="${d.id}" data-type="${type}" data-seconds="${seconds}">${label}</button>`).join('')}</div></article>`).join('')||empty('No drivers checked in.')}</div>`;
 else list=`<p class="notice">This session is ${e(r.status)}. Final classifications and points can be published in Amend.</p><button data-click="raceresults" data-id="${r.id}">View race standings</button>`;
 return `<button class="quiet back-button" data-click="raceslist">← All races</button><div class="sectionhead"><div><h2>${e(r.title)}</h2><p class="muted">${e(r.track)} · ${date(r.starts_at)}</p></div>${badge(r.status)}</div>${steps}${list}<details class="panel support-panel"><summary>Incident review & announcements</summary>${incidentReview()}</details>`;
}
const penaltyChoices=[['disqualification','DQ',0],['drive_through','DT',0],['time','+10',10],['time','+5',5],['warning','Warn',0],['note','Note',0],['investigation','Investigate after race',0]];
const penaltyReasons={warning:['Track limits','Unsafe rejoin','Blocking / weaving','Avoidable contact'],note:['Racing incident noted','Driving standards reminder','Minor contact','Position returned'],time:['Causing a collision','Gaining an advantage','Unsafe pit entry / exit','Repeated track limits'],disqualification:['Dangerous driving','Ignoring steward instructions','Repeated serious offences','Unsporting conduct'],drive_through:['Jump start','Pit-lane speeding','Unsafe rejoin','Repeated avoidable contact'],investigation:['Disputed contact','Evidence review required','Possible rule breach','Driver protest']};
function penaltyLabel(type,seconds){return type==='time'?`+${seconds}s`:({disqualification:'DQ',drive_through:'DT',warning:'Warning',note:'Note',investigation:'Post-race investigation'}[type]||type)}
function resultPenaltyBadge(penalty){
 return penalty?`<span class="result-penalty-badge penalty-${e(penalty.type)}" aria-label="${penalty.type==='dq'?'Disqualified':'Total time penalty '+e(penalty.label)}">${e(penalty.label)}</span>`:'';
}
function raceResultsContent(state){
 const r=races.find(r=>r.id===state.id);
 const heading=`<h3>${e(r?.title)}</h3><p class="muted">${e(r?.track)} · ${r?date(r.starts_at):''}</p>`;
 if(state.loading)return heading+'<p role="status">Loading results…</p>';
 const rows=raceResultRows(state.rows||[],state.penaltyRows||[]);
 const classification=rows.length?table(['Pos','Driver','Points'],rows.map(row=>[
  row.penalty?.type==='dq'?'—':e(row.position??'—'),
  `<span class="result-driver">${e(row.display_name)}${resultPenaltyBadge(row.penalty)}</span>`,
  row.penalty?.type==='dq'?0:e(row.points??'—')
 ])):empty(state.error||'Final results have not been published for this race yet.');
 return heading+classification+(state.error&&rows.length?empty(state.error):'')+(state.penaltyError?empty('Time penalties could not be loaded.'):'');
}
function incidentReview(){return `<h2>Incident review</h2>${reports.map(r=>`<details><summary>${e(driverName(r.reporter_id))} · ${e(races.find(s=>s.id===r.session_id)?.title)} · ${badge(r.status)}</summary><p>${e(r.details)}</p>${r.evidence_url?`<a href="${e(r.evidence_url)}" target="_blank" rel="noopener">Open evidence ↗</a>`:''}${form('incident_status',`<input type="hidden" name="id" value="${r.id}">`+select('status','Review status',[['submitted','Submitted'],['reviewing','Reviewing'],['resolved','Resolved']],r.status))}</details>`).join('')||empty('No incident reports.')}<h2>League announcement</h2>${form('announcement',textarea('message','Message','','required minlength="3" maxlength="3000"'),'Notify active drivers')}`}
function deleteControl(kind,id){
 return `<button type="button" class="delete-control" data-click="delete-racing-record" data-kind="${kind}" data-id="${e(id)}">Delete ${kind}</button>`;
}
function resultEntryForm(){
 const finished=races.filter(r=>r.status==='finished');
 if(!finished.length)return empty('Finish a race before publishing results.');
 const race=finished.find(r=>r.id===resultSession)||finished[0];
 resultSession=race.id;
 const eligible=eligibleResultDrivers(race,drivers,entries,staffResults,checkins);
 const raceSelect=select('session_id','Finished race',finished.map(r=>[r.id,r.title]),race.id);
 const driverOptions=eligible.map(d=>[d.id,d.name+(d.entered?(d.checkedIn?' · Checked in':' · Entered'):' · Existing result (not entered)')]);
 if(!driverOptions.length)return `<form data-form="result">${raceSelect}<p class="muted">No entered drivers for this race.</p></form>`;
 return form('result',raceSelect+select('driver_id','Driver',driverOptions)+input('position','Final position','number','1','required min="1"')+input('points','Championship points','number','0','required min="0" max="1000" step="0.5"'),'Publish result');
}
function amendPage(){
 const sections=[['championships','Championships'],['races','Races & briefings'],['drivers','Drivers'],['results','Results & points'],['penalties','Penalty records'],['settings','Settings & signups']];
 let content='';
 if(amendSection==='championships')content=`<h2>Championships</h2><p class="muted">Publish and open future entries. A start date or first scheduled race is required before drivers can join. Ongoing championships are automatically excluded.</p><details class="panel"><summary>Create championship +</summary>${form('championship',championshipFields(),'Create championship')}</details>${championships.map(c=>`<details class="panel" ${modalState?.kind==='delete'&&modalState.recordId===c.id?'open':''}><summary>${e(c.name)} · ${e(c.season)} ${badge(c.published?'Public':'Draft')} ${badge(c.enrollment_open?'Entries open':'Entries closed')}</summary><p class="muted">${entries.filter(x=>x.championship_id===c.id).length} driver entries</p>${form('championship_update',`<input type="hidden" name="id" value="${c.id}">`+championshipFields(c),'Save championship')}<h3>Entered drivers</h3>${entries.filter(x=>x.championship_id===c.id).map(x=>`<p>${e(driverName(x.driver_id))}</p>`).join('')||empty('No entries yet.')}${deleteControl('championship',c.id)}</details>`).join('')}`;
 else if(amendSection==='races')content=`<h2>Races & driver briefings</h2><details class="panel"><summary>Create race +</summary>${championships.length?form('race',raceFields(),'Create race'):empty('Create a championship first.')}</details>${races.map(r=>`<details class="panel" ${modalState?.kind==='delete'&&modalState.recordId===r.id?'open':''}><summary>${e(r.title)} · ${date(r.starts_at)} ${badge(r.status)}</summary>${form('race_update',`<input type="hidden" name="id" value="${r.id}">`+raceFields(r),'Save race details')}<p class="muted">Live/check-in/finished sessions cannot be rescheduled.</p>${deleteControl('race',r.id)}</details>`).join('')}`;
 else if(amendSection==='drivers')content=`<h2>Drivers</h2><p class="muted">New driver accounts are active automatically. Restrict or restore access only when moderation is required.</p>${drivers.map(d=>`<details class="panel"><summary>${e(d.forename+' '+d.surname)} · ${badge(driverStatus(d))}</summary><p>${e(d.category)} · ${e(levels.find(([v])=>v===d.experience)?.[1]||d.experience)}</p>${form('registration',`<input name="driver_id" type="hidden" value="${e(d.id)}">`+select('status','Driver access',[['approved','Active'],['rejected','Restricted']],d.status),'Save access')}</details>`).join('')||empty('No registered drivers.')}`;
 else if(amendSection==='results')content=`<h2>Results & championship points</h2><p class="muted">Finish a race in Steward, then enter the final classification for each entered driver after reviewing time penalties. These results update championship standings and the driver dashboards.</p>${resultEntryForm()}<h3>Inspect published race standings</h3><div class="buttonrow">${races.filter(r=>r.status==='finished').map(r=>`<button data-click="raceresults" data-id="${r.id}">${e(r.title)} ↗</button>`).join('')}</div>`;
 else if(amendSection==='penalties')content=`<h2>Penalty records & removals</h2>${penalties.map(p=>`<details class="panel"><summary>${e(driverName(p.driver_id))} · ${e(penaltyLabel(p.type,p.seconds))} ${p.removed_at?'· removed':''}</summary><p>${e(races.find(r=>r.id===p.session_id)?.title)} · ${e(p.reason)}</p>${!p.removed_at?form('remove_penalty',`<input name="id" type="hidden" value="${p.id}">`+input('reason','Reason for removal','text','','required minlength="3"'),'Remove & notify'):`<p>Removal reason: ${e(p.removal_reason)}</p>`}</details>`).join('')||empty('No penalties.')}`;
 else content=`<h2>Settings & public signup</h2><article class="signup-panel"><div><h3>${settings.registration_open?'Signups are open':'Signups are closed'}</h3><p>Existing drivers can sign in in either state.</p></div><button class="primary" data-click="togglesignup" data-enabled="${!settings.registration_open}">${settings.registration_open?'Disable signups':'Enable signups'}</button></article>${form('settings',input('league_name','League name','text',settings.league_name,'required')+input('controller_name','Data controller name','text',settings.controller_name,'required')+input('privacy_email','Contact email','email',settings.privacy_email,'required')+textarea('privacy_text','Privacy notice',settings.privacy_text,'required minlength="50"')+textarea('regulations','Racing regulations',settings.regulations,'required minlength="50"')+`<input type="hidden" name="registration_open" value="${settings.registration_open}">`,'Save league settings')}<p class="muted">Saving policies creates a new policy version.</p>`;
 return `<div class="amend-layout"><aside class="amend-menu" aria-label="Amend sections">${sections.map(([key,label])=>`<button data-click="amendsection" data-id="${key}" class="${amendSection===key?'active':''}" aria-current="${amendSection===key?'page':'false'}">${label}</button>`).join('')}</aside><div class="amend-content">${content}</div></div>`;
}
function modalHTML(){
 if(!modalState)return '';
 let title='',body='';
 if(modalState.kind==='join'){
 title='Join a championship';const cup=modalState.cup?findWinterCup(championships):null;const available=futureChampionships().filter(c=>!modalState.cup||c.id===cup?.id);body=!user?`<p>Sign in or create a driver account to join a championship.</p><a class="button primary" href="#login">Sign in</a>`:available.length?form('join_championship',select('championship_id','Choose a future championship',available.map(c=>[c.id,`${c.name} · ${c.season}`]))+'<p class="muted">Your entry adds a dedicated championship dashboard. Confirm attendance separately for each race.</p>','Join championship →'):empty('No future championships are accepting new entries. You may already have joined the available championships.');
 }else if(modalState.kind==='delete'){
 const {recordKind,recordId}=modalState;
 const record=recordKind==='championship'?championships.find(c=>c.id===recordId):races.find(r=>r.id===recordId);
 title='Delete '+recordKind;
 const name=recordKind==='championship'?`${record?.name} (${record?.season})`:record?.title;
 const count=races.filter(r=>r.championship_id===recordId).length;
 const impact=recordKind==='championship'?`This also removes its ${count} race session(s) and its championship entries.`:'';
 body=record?`<form data-form="delete-racing-record"><p>Permanently delete <strong>${e(name)}</strong>?</p>${impact?`<p>${impact}</p>`:''}<p>Attendance, check-ins, results, penalties and incident reports for the affected races will also be deleted.</p>${input('confirmation','Type DELETE to confirm','text','','required pattern="DELETE" autocomplete="off"')}<p class="delete-error" role="alert"></p><div class="delete-actions"><button type="button" data-click="closemodal">Cancel</button><button class="delete-control" type="submit">Delete ${recordKind}</button></div></form>`:empty('This record is no longer available.');
 }else if(modalState.kind==='results'){
 title='Race results';body=raceResultsContent(modalState);
 }else if(modalState.kind==='penalty'){
 title=`Give ${penaltyLabel(modalState.type,modalState.seconds)}`;body=`<p>${e(driverName(modalState.driverId))} · ${e(races.find(r=>r.id===selectedRace)?.title)}</p>${form('penalty',`<input type="hidden" name="session_id" value="${selectedRace}"><input type="hidden" name="driver_id" value="${modalState.driverId}"><input type="hidden" name="type" value="${modalState.type}"><input type="hidden" name="seconds" value="${modalState.seconds}"><div class="reason-grid">${penaltyReasons[modalState.type].map(reason=>`<button type="button" data-click="penaltyreason" data-reason="${e(reason)}">${e(reason)}</button>`).join('')}</div>`+textarea('reason','Reason (choose above or enter your own)','','required minlength="3" maxlength="2000"'),'Give')}`;
 }
 return `<dialog id="league-modal" aria-labelledby="modal-title"><div class="modal-heading"><h2 id="modal-title">${e(title)}</h2><button class="modal-close quiet" data-click="closemodal" aria-label="Close popup">✕</button></div>${body}</dialog>`;
}
function closeModal({restoreFocus=true}={}){
 if(!modalState)return;
 modalState=null;
 const dialog=root.querySelector('#league-modal');
 dialog?.close();
 dialog?.remove();
 if(restoreFocus){
  const trigger=[...root.querySelectorAll('[data-click]')].find(el=>el.dataset.click===modalTrigger?.click&&el.dataset.id===modalTrigger?.id);
  (trigger||root.querySelector('main'))?.focus();
 }
 modalTrigger=null;
}
function openModal(target,kind,options={}){
 modalTrigger={click:target.dataset.click,id:target.dataset.id};
 modalState={kind,...options};
 render();
}
async function applyRouteSelection(){
 if(route()!=='championships'||routeParams().get('cup')!=='porsche')return;
 const cup=findWinterCup(championships);
 if(!cup||cup.id===champ)return;
 champ=cup.id;
 standings=[];
 try{await loadStandings(champ)}catch{toast('Standings are temporarily unavailable.')}
}

root.addEventListener('submit',async event=>{
 const f=event.target;if(!f.dataset.form)return;event.preventDefault();const button=f.querySelector('button[type="submit"]');if(!button)return;const originalLabel=button.textContent;button.disabled=true;button.textContent='Please wait…';f.setAttribute('aria-busy','true');
 try{
 const kind=f.dataset.form;const data=Object.fromEntries(new FormData(f));
 if(kind==='delete-racing-record'){
  f.querySelector('.delete-error').textContent='';
  const submittedModal=modalState;
  const {recordKind,recordId}=submittedModal;
  await query(db.rpc('delete_racing_record',{record_kind:recordKind,record_id:recordId,confirmation:data.confirmation}));
  if(modalState===submittedModal)closeModal({restoreFocus:false});
  await refresh();
  root.querySelector('main')?.focus({preventScroll:true});
  toast(recordKind==='race'?'Race deleted.':'Championship deleted.');
 }else if(kind==='register'||kind==='owner_setup'){
 if(kind==='register'){
 const details=validateRegistration({...data,privacy_acknowledged:!!data.privacy_acknowledged,regulations_accepted:!!data.regulations_accepted,marketing_consent:!!data.marketing_consent,policy_version:settings.policy_version});
 const response=await fetch(url+'/functions/v1/register-driver',{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+edgeKey},body:JSON.stringify({email:details.email,password:details.password,...details.metadata})});
 const result=await response.json();if(!response.ok)throw new Error(result.error||'Registration is unavailable. Please try again.');
 const login=await db.auth.signInWithPassword({email:details.email,password:details.password}).catch(error=>({error}));
 // Account creation succeeded: invite the new driver even if automatic sign-in fails.
 go('discord-welcome');
 if(login.error){toast('Account created. Join Discord, then sign in.')}else{await refresh();toast('Account created. Join the SVR Discord to stay up to date.')}
 return;
 }
 const {email,password,...meta}=data;meta.privacy_acknowledged=kind==='register';meta.regulations_accepted=kind==='register';meta.marketing_consent=!!data.marketing_consent;meta.policy_version=settings.policy_version;
 const result=await db.auth.signUp({email,password,options:{data:meta,emailRedirectTo:location.origin+'/?auth=confirmed'}});if(result.error)throw result.error;
 toast('Check your email to confirm your account, then sign in.');go('login');
 }else if(kind==='login'){
 const result=await db.auth.signInWithPassword(data);if(result.error)throw result.error;if(await refresh())go('dashboard');
 }else if(kind==='reset'){
 const result=await db.auth.resetPasswordForEmail(data.email,{redirectTo:location.origin+'/?auth=recovery'});if(result.error)throw result.error;toast('If the account exists, a reset email has been requested.');
 }else if(kind==='password'){
 const result=await db.auth.updateUser({password:data.password});if(result.error)throw result.error;toast('Password updated.');go('dashboard');await refresh();
 }else if(kind==='verify'){
 const result=await db.auth.mfa.challengeAndVerify({factorId:factor,code:data.code});if(result.error)throw result.error;factor=null;qr='';setupKey='';toast('Authenticator verified.');go(role.role==='driver'?'profile':'admin');await refresh();
 }else{
 if(kind==='profile')data.marketing_consent=!!data.marketing_consent;
 if(['race','race_update','championship','championship_update'].includes(kind)&&data.starts_at)data.starts_at=new Date(data.starts_at).toISOString();
 if(kind==='penalty'&&data.type!=='time')data.seconds=0;
 if(['checked_in','published','registration_open','enrollment_open'].some(k=>k in data))for(const k of ['checked_in','published','registration_open','enrollment_open'])if(k in data)data[k]=data[k]==='true';
 await action(kind,data);if(['penalty','join_championship'].includes(kind))closeModal();toast(kind==='penalty'?'Penalty given. Driver notified.':kind==='join_championship'?'Championship joined. Your championship dashboard is ready.':'Saved successfully.');const refreshed=await refresh();
 if(kind==='join_championship'&&refreshed)go(championshipRoute(data.championship_id));
 }
 }catch(err){
  const deleteError=f.querySelector('.delete-error');
  if(deleteError&&f.isConnected)deleteError.textContent=err.message;
  else toast(err.message);
 }finally{button.disabled=false;button.textContent=originalLabel;f.removeAttribute('aria-busy')}
});
root.addEventListener('change',async event=>{
 const target=event.target;
 try{
 if(target.name==='championship'){
  champ=target.value;
  if(routeParams().has('cup'))history.replaceState(null,'','#'+route());
  standings=[];
  render();
  try{if(await loadStandings(champ))render()}catch{toast('Standings are temporarily unavailable.')}
 }
 if(target.dataset.attend){target.disabled=true;await action('attend',{session_id:target.dataset.attend,attending:target.checked});await refresh();toast('Attendance updated.')}
 if(target.name==='session_id'&&target.closest('form')?.dataset.form==='result'){resultSession=target.value;render();return}
 if(target.id==='reason-preset')target.closest('form').elements.reason.value=target.value;
 }catch(err){toast(err.message);await refresh()}
});
root.addEventListener('click',async event=>{
 const navLink=event.target.closest('#main-nav a');
 if(navLink)root.querySelector('#menu-toggle')?.setAttribute('aria-expanded','false');
 const target=event.target.closest('[data-click],[data-read]');if(!target)return;
 try{
 if(target.dataset.read){await action('read',{id:target.dataset.read});await refresh()}
 if(target.dataset.click==='closemodal'){closeModal();return}
 if(target.dataset.click==='skip'){event.preventDefault();root.querySelector('main').focus();return}
 if(target.dataset.click==='menu'){target.setAttribute('aria-expanded',String(target.getAttribute('aria-expanded')!=='true'));return}
 if(target.dataset.click==='delete-racing-record'){
  if(role.role==='admin'&&role.verified)openModal(target,'delete',{recordKind:target.dataset.kind,recordId:target.dataset.id});
  return;
 }
 if(target.dataset.click==='joinchamp'){openModal(target,'join',{cup:target.dataset.cup});return}
 if(target.dataset.click==='raceresults'){
  const id=target.dataset.id;
  openModal(target,'results',{id,loading:true});
  const [classification,decisions]=await Promise.allSettled([query(db.rpc('race_standings',{session:id})),query(db.rpc('race_penalty_summary',{session:id}))]);
  if(modalState?.kind==='results'&&modalState.id===id){modalState={...modalState,rows:classification.status==='fulfilled'?classification.value:[],penaltyRows:decisions.status==='fulfilled'?decisions.value:[],error:classification.status==='rejected'?'Race classification is temporarily unavailable.':null,penaltyError:decisions.status==='rejected',loading:false};render()}
  return;
 }
 if(target.dataset.click==='past'){showPast=!showPast;render();return}
 if(target.dataset.click==='amendsection'){amendSection=target.dataset.id;render();return}
 if(target.dataset.click==='raceslist'){selectedRace='';render();return}
 if(target.dataset.click==='openrace'){selectedRace=target.dataset.id;render();return}
 if(target.dataset.click==='startregistration'){target.disabled=true;await action('start_registration',{session_id:target.dataset.id});selectedRace=target.dataset.id;await refresh();toast('Registration opened. Registered drivers notified.');return}
 if(target.dataset.click==='markdriver'){target.disabled=true;await action('checkin',{session_id:selectedRace,driver_id:target.dataset.id,checked_in:target.dataset.present==='true'});await refresh();return}
 if(target.dataset.click==='startrace'){target.disabled=true;await action('session_state',{session_id:selectedRace,status:'live'});await refresh();toast('Race started. Live penalties are ready.');return}
 if(target.dataset.click==='finishrace'){target.disabled=true;await action('session_state',{session_id:selectedRace,status:'finished'});await refresh();toast('Race finished. Publish results in Amend.');return}
 if(target.dataset.click==='givepenalty'){openModal(target,'penalty',{driverId:target.dataset.id,type:target.dataset.type,seconds:Number(target.dataset.seconds)});return}
 if(target.dataset.click==='penaltyreason'){const f=target.closest('form');f.elements.reason.value=target.dataset.reason;f.querySelectorAll('[data-click="penaltyreason"]').forEach(b=>b.classList.toggle('selected',b===target));return}
 if(target.dataset.click==='discord-retry'){updateDiscord(true);return}
 if(target.dataset.click==='retry')await refresh();
 if(target.dataset.click==='togglesignup'){target.disabled=true;const enabled=target.dataset.enabled==='true';await action('signup_toggle',{enabled});await refresh();toast(enabled?'Signups enabled. New drivers can register.':'Signups disabled. Existing accounts can still sign in.')}
 
 if(target.dataset.click==='logout'){const {error}=await db.auth.signOut();if(error)throw error;factor=null;qr='';setupKey='';go('home');await refresh()}
 if(target.dataset.click==='prevslide'||target.dataset.click==='nextslide'){slide=(slide+(target.dataset.click==='nextslide'?1:2))%3;paintSlides()}
 if(target.dataset.click==='copysetupkey'){if(!setupKey)throw new Error('Start authenticator setup first.');await navigator.clipboard.writeText(setupKey);toast('Setup key copied. Paste it into your authenticator app.')}
 if(target.dataset.click==='setupmfa'){
 target.disabled=true;const factors=await query(db.auth.mfa.listFactors());const verified=factors.totp.find(f=>f.status==='verified');
 if(verified){factor=verified.id;qr='';setupKey=''}else{for(const pending of factors.all.filter(f=>f.status==='unverified'&&f.factor_type==='totp')){const {error}=await db.auth.mfa.unenroll({factorId:pending.id});if(error)throw error}const enrolled=await query(db.auth.mfa.enroll({factorType:'totp',friendlyName:'Sector Vale Racing authenticator'}));factor=enrolled.id;setupKey=enrolled.totp.secret;qr=enrolled.totp.qr_code.startsWith('data:')?enrolled.totp.qr_code:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(enrolled.totp.qr_code)}render();
 }
 }catch(err){toast(err.message);target.disabled=false}
});
root.addEventListener('cancel',event=>{if(event.target.id==='league-modal'){event.preventDefault();closeModal()}},true);
window.addEventListener('hashchange',async ()=>{
 closeModal({restoreFocus:false});
 root.querySelector('#menu-toggle')?.setAttribute('aria-expanded','false');
 const selection=applyRouteSelection();
 render();
 window.scrollTo(0,0);
 root.querySelector('main')?.focus({preventScroll:true});
 await selection;
 if(route()==='championships'&&routeParams().has('cup'))render();
});
if(db)db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){factor=null;qr='';setupKey=''}if(event==='PASSWORD_RECOVERY')go('password');if(['SIGNED_OUT','TOKEN_REFRESHED','MFA_CHALLENGE_VERIFIED'].includes(event))setTimeout(refresh,0)});
setInterval(()=>{if(document.visibilityState==='visible'&&user&&!root.querySelector('form'))refresh()},30000);
setInterval(()=>{document.querySelectorAll('[data-attend]').forEach(el=>{const r=races.find(r=>r.id===el.dataset.attend);if(r&&(!canAttend(r.starts_at,Date.now(),r.status)||r.status!=='scheduled'))el.disabled=true})},1000);
shell(`<section class="page narrow loading-screen" aria-busy="true"><div class="loading-spinner" aria-hidden="true"></div><h1>Getting the grid ready.</h1><p>Loading your league…</p></section>`);
await refresh();
if(routeParams().has('cup')){await applyRouteSelection();render()}

