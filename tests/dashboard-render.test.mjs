import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canAttend,escapeHTML,date} from '../src/domain.js';
import {advertisedRounds,findWinterCup} from '../src/winter-cup.js';
import {joinedChampionships,upcomingSessions,highestChampionshipPosition} from '../src/dashboard.js';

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
  ownResults:[{session_id:'r1',driver_id:'driver',position:3,points:12,disqualified:false}]
};
function renderFixture(hash,overrides={}){
 const root={innerHTML:'',querySelector:()=>null};
 const doc={querySelector:()=>root};
 const location={hash};
 const window={matchMedia:()=>({matches:true})};
 const setup=`user=fixture.user; profile=fixture.profile; championships=fixture.championships; entries=fixture.entries; races=fixture.races; joinedStandings=fixture.joinedStandings; ownResults=fixture.ownResults; standings=joinedStandings.get('wc')||[]; champ='wc'; settings={registration_open:true}; render();return root.innerHTML;`;
 return new Function('document','location','window','canAttend','e','date','advertisedRounds','findWinterCup','joinedChampionships','upcomingSessions','highestChampionshipPosition','fixture',source+setup)(doc,location,window,canAttend,escapeHTML,date,advertisedRounds,findWinterCup,joinedChampionships,upcomingSessions,highestChampionshipPosition,{...fixture,...overrides});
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
 assert.match(html,/YOUR NEXT SESSION<\/p><h2>Next Race/);
 assert.match(html,/Your calendar/);assert.match(html,/Report incident/);
 assert.doesNotMatch(html,/Your next grid is waiting/);
 assert.match(html,/href="#championship\/wc"/);assert.match(html,/href="#championship\/summer"/);assert.doesNotMatch(html,/href="#championship\/other"/);
});
test('member championship shows its own standing, personal results and full classification control',()=>{
 const html=renderFixture('#championship/wc');
 assert.match(html,/YOUR POSITION<\/small><strong>P3/);
 assert.match(html,/YOUR SEASON POINTS<\/small><strong>12/);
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
