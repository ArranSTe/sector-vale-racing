import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canAttend,escapeHTML,date} from '../src/domain.js';
import {advertisedRounds,findWinterCup} from '../src/winter-cup.js';
import {joinedChampionships,upcomingSessions,highestChampionshipPosition,driverOverviewStats,eligibleResultDrivers,groupPenalties,reconcileDriverStats,worstRacePenalty,raceResultRows} from '../src/dashboard.js';

const source = readFileSync(new URL('../src/app.js',import.meta.url),'utf8')
  .split('root.addEventListener(\'submit\'')[0].replace(/^import .*;$/gm,'').replaceAll('import.meta.env','{}');
const fixture = {
  user: {id:'driver',email:'example@example.test'},
  profile: {forename:'Driver',status:'approved'},
  championships: [
    {id:'wc',name:'Porsche Winter Cup',season:'2026',published:true,enrollment_open:false},
    {id:'summer',name:'Summer Cup',season:'2027',published:true,enrollment_open:true},
    {id:'other',name:'Other Cup',season:'2027',published:true}
  ],
  entries: [{driver_id:'driver',championship_id:'wc'},{driver_id:'driver',championship_id:'summer'},{driver_id:'different',championship_id:'other'}],
  races: [
    {id:'r1',championship_id:'wc',title:'Race One',track:'Oulton Park',starts_at:'2026-12-01T19:00:00Z',status:'finished',format:'Race',duration_minutes:60},
    {id:'r2',championship_id:'summer',title:'Next Race',track:'Spa',starts_at:'2099-01-01T19:00:00Z',status:'scheduled',format:'Race',duration_minutes:60}
  ],
  joinedStandings:new Map([
    ['wc',[{driver_id:'driver',display_name:'Driver E.',position:3,points:12,wins:0}]],
    ['summer',[{driver_id:'driver',display_name:'Driver E.',position:1,points:25,wins:1}]]
  ]),
  driverStats:[{championship_id:'wc',position:3,points:12,best_finish:3,result_count:1},{championship_id:'summer',position:1,points:25,best_finish:1,result_count:1}],
  ownResults:[{session_id:'r1',driver_id:'driver',position:3,points:12,disqualified:false}],
  penalties:[{session_id:'r1',driver_id:'driver',type:'time',seconds:5,removed_at:null},{session_id:'r1',driver_id:'driver',type:'warning',seconds:0,removed_at:null}]
};
function renderFixture(hash,overrides={}){
 const root={innerHTML:'',querySelector:()=>null};
 const doc={querySelector:()=>root};
 const location={hash};
 const window={matchMedia:()=>({matches:true})};
 const setup=`user=fixture.user;driverStats=fixture.driverStats;penalties=fixture.penalties; profile=fixture.profile; championships=fixture.championships; entries=fixture.entries; races=fixture.races; joinedStandings=fixture.joinedStandings; ownResults=fixture.ownResults; standings=joinedStandings.get('wc')||[]; champ='wc'; settings={registration_open:true}; render();return root.innerHTML;`;
 return new Function('document','location','window','canAttend','e','date','advertisedRounds','findWinterCup','joinedChampionships','upcomingSessions','highestChampionshipPosition','driverOverviewStats','eligibleResultDrivers','groupPenalties','reconcileDriverStats','worstRacePenalty','raceResultRows','fixture',source+setup)(doc,location,window,canAttend,escapeHTML,date,advertisedRounds,findWinterCup,joinedChampionships,upcomingSessions,highestChampionshipPosition,driverOverviewStats,eligibleResultDrivers,groupPenalties,reconcileDriverStats,worstRacePenalty,raceResultRows,{...fixture,...overrides});
}
test('Home is Winter Cup detail page and old series navigation is absent',()=>{
 const html=renderFixture('#home');
 assert.match(html,/Porsche<br>Winter Cup/);assert.match(html,/Race schedule/);
 assert.match(html,/href="#home" aria-current="page">Home/);
 assert.doesNotMatch(html,/href="#series"|href="#winter-cup"/);
});
test('driver dashboard shows highest joined position and next session, retains calendar and incident report',()=>{
 const html=renderFixture('#dashboard');
 assert.match(html,/HIGHEST CHAMPIONSHIP POSITION<\/small><strong>P1/);
 assert.match(html,/SEASON POINTS<\/small><strong>37/);
 assert.match(html,/YOUR NEXT SESSION<\/p><h2>Next Race/);
 assert.match(html,/Your calendar/);assert.match(html,/Report incident/);
 assert.doesNotMatch(html,/Your next grid is waiting/);
 assert.match(html,/href="#championship\/wc"/);assert.match(html,/href="#championship\/summer"/);assert.doesNotMatch(html,/href="#championship\/other"/);
});
test('member championship shows its own standing, personal results and full classification control',()=>{
 const html=renderFixture('#championship/wc');
 assert.match(html,/YOUR POSITION<\/small><strong>P3/);
 assert.match(html,/YOUR SEASON POINTS<\/small><strong>12/);
 assert.match(html,/YOUR BEST FINISH<\/small><strong>P3/);
 assert.match(html,/>\+5s<\/span>/);assert.doesNotMatch(html,/Warning/);
 assert.doesNotMatch(html,/YOUR WINS/);
 assert.match(html,/Race One/);assert.match(html,/Full results/);
 assert.doesNotMatch(html,/Next Race/);
});
test('unjoined championship dashboard cannot be accessed by direct navigation',()=>{
 assert.match(renderFixture('#championship/other'),/Championship dashboard unavailable/);
});
test('no next-session placeholder when no upcoming races',()=>{
 const html=renderFixture('#dashboard',{races:[]});
 assert.doesNotMatch(html,/Your next grid is waiting|YOUR NEXT SESSION/);
 assert.match(html,/Your calendar/);
});

test('unclassified entered driver shows zero points, no invented position, and pending result',()=>{
 const html=renderFixture('#championship/wc',{driverStats:[{championship_id:'wc',position:null,points:0,best_finish:null,result_count:0}],ownResults:[]});
 assert.match(html,/YOUR POSITION<\/small><strong class="stat-title">Unranked/);
 assert.match(html,/Awaiting published result/);
 assert.match(html,/YOUR SEASON POINTS<\/small><strong>0/);
 assert.match(html,/YOUR BEST FINISH<\/small><strong class="stat-title">No finish/);
 assert.match(html,/>\+5s<\/span>/);
});
test('full classification displays penalties even for a driver without published result',()=>{
 const state={id:'r1',rows:[{driver_id:'driver',display_name:'Driver E.',position:1,points:25}],penaltyRows:[{driver_id:'driver',display_name:'Driver E.',type:'time',seconds:5,penalty_count:3},{driver_id:'unclassified',display_name:'Other D.',type:'disqualification',seconds:0,penalty_count:1},{driver_id:'unclassified',display_name:'Other D.',type:'warning',seconds:0,penalty_count:3}]};
 const html=new Function('document','location','window','canAttend','e','date','advertisedRounds','findWinterCup','joinedChampionships','upcomingSessions','driverOverviewStats','eligibleResultDrivers','groupPenalties','reconcileDriverStats','worstRacePenalty','raceResultRows','fixture','state',source+'races=fixture.races;return raceResultsContent(state);')({querySelector:()=>({})},{hash:'#dashboard'},{},canAttend,escapeHTML,date,advertisedRounds,findWinterCup,joinedChampionships,upcomingSessions,driverOverviewStats,eligibleResultDrivers,groupPenalties,reconcileDriverStats,worstRacePenalty,raceResultRows,fixture,state);
 assert.doesNotMatch(html,/Penalties awaiting classification/);
 assert.match(html,/Other D\.<span class="result-penalty-badge penalty-dq"/);
 assert.equal((html.match(/<table>/g)||[]).length,1);
 assert.match(html,/>DQ<\/span>/);
 assert.doesNotMatch(html,/Warning|Note|Investigation/);
 assert.match(html,/>\+15s<\/span>/);
});

test('corrected DQ classification yields zero points, championship rank and no valid finish',()=>{
 const ownResults=[{session_id:'r1',driver_id:'driver',position:null,points:0,disqualified:true}];
 const joinedStandings=new Map([['wc',[{driver_id:'driver',position:1,points:0,wins:0}]],['summer',[]]]);
 const driverStats=reconcileDriverStats({...fixture,sessions:fixture.races,ownResults,standingsByChampionship:joinedStandings,summaryRows:[{championship_id:'wc',position:1,points:'0',best_finish:null,result_count:1}],driverId:'driver'});
 const penalties=[...fixture.penalties,{session_id:'r1',driver_id:'driver',type:'disqualification'}];
 const model={ownResults,joinedStandings,driverStats,penalties};
 const dashboard=renderFixture('#dashboard',model);
 assert.match(dashboard,/HIGHEST CHAMPIONSHIP POSITION<\/small><strong>P1/);
 assert.match(dashboard,/SEASON POINTS<\/small><strong>0/);
 const html=renderFixture('#championship/wc',model);
 assert.match(html,/YOUR POSITION<\/small><strong>P1/);
 assert.match(html,/YOUR SEASON POINTS<\/small><strong>0/);
 assert.match(html,/YOUR BEST FINISH<\/small><strong>DQ/);
 assert.match(html,/Disqualified · no valid finish/);
 assert.match(html,/>DQ<\/span>/);
 assert.doesNotMatch(html,/\+5s|Warning|Penalties awaiting classification/);
});
