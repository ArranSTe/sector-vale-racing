import test from 'node:test';
import assert from 'node:assert/strict';
import {joinedChampionships, upcomingSessions, highestChampionshipPosition, driverOverviewStats, eligibleResultDrivers, groupPenalties} from '../src/dashboard.js';

const championships = [{id:'a',name:'Porsche Winter Cup'}, {id:'b',name:'Summer Cup'}, {id:'c',name:'Other Cup'}];
const entries = [{driver_id:'me',championship_id:'a'}, {driver_id:'me',championship_id:'b'}, {driver_id:'another',championship_id:'c'}];
const joined = joinedChampionships(championships, entries, 'me');

test('only the signed-in driver’s joined championships create tabs', () => {
 assert.deepEqual(joined.map(c=>c.id), ['a','b']);
 assert.deepEqual(joinedChampionships(championships,entries,'new-driver'), []);
});
test('highest championship position is independent of the selected public standings', () => {
 const standings = new Map([
  ['a',[{driver_id:'me',position:4,points:95},{driver_id:'another',position:1,points:120}]],
  ['b',[{driver_id:'me',position:2,points:8}]],
  ['c',[{driver_id:'me',position:1,points:50}]]
 ]);
 assert.equal(highestChampionshipPosition(joined,standings,'me').championship.id,'b');
 assert.equal(highestChampionshipPosition(joined,standings,'me').standing.position,2);
});
test('ties use higher season points, and absent standings do not invent a position', () => {
 const tied = new Map([['a',[{driver_id:'me',position:2,points:21}]],['b',[{driver_id:'me',position:2,points:10}]]]);
 assert.equal(highestChampionshipPosition(joined,tied,'me').championship.id,'a');
 assert.equal(highestChampionshipPosition(joined,new Map([['a',null]]),'me'),undefined);
});
test('next session prioritises an active session, then sorts future sessions', () => {
 const sessions = [
  {id:'future-2',status:'scheduled',starts_at:'2026-12-25T00:00:00Z'},
  {id:'past',status:'scheduled',starts_at:'2026-12-01T00:00:00Z'},
  {id:'finished',status:'finished',starts_at:'2026-12-18T00:00:00Z'},
  {id:'future-1',status:'scheduled',starts_at:'2026-12-21T00:00:00Z'},
  {id:'checkin',status:'checkin',starts_at:'2026-12-19T00:00:00Z'},
  {id:'live',status:'live',starts_at:'2026-12-19T00:00:00Z'},
  {id:'cancelled',status:'cancelled',starts_at:'2026-12-20T00:00:00Z'}
 ];
 assert.deepEqual(upcomingSessions(sessions,Date.parse('2026-12-19T12:00:00Z')).map(r=>r.id),['live','checkin','future-1','future-2']);
});

test('driver totals sum their published points including legacy results without membership',()=>{
 const stats=driverOverviewStats(championships,[
  {championship_id:'a',position:3,points:'12.5'},
  {championship_id:'b',position:null,points:0},
  {championship_id:'c',position:1,points:'25'}
 ]);
 assert.equal(stats.points,37.5);
 assert.equal(stats.best.championship.id,'c');
 assert.deepEqual(driverOverviewStats(championships,[]),{best:null,points:0});
});
test('result publishing offers championship entrants first, and permits existing historical classifications',()=>{
 const race={id:'r',championship_id:'a'};
 const people=[{id:'me',forename:'A',surname:'Driver'},{id:'other',forename:'B',surname:'Driver'},{id:'legacy',forename:'C',surname:'Driver'}];
 const eligible=eligibleResultDrivers(race,people,entries,[{session_id:'r',driver_id:'legacy'}],[{session_id:'r',driver_id:'me',checked_in:true}]);
 assert.deepEqual(eligible.map(d=>d.id),['me','legacy']);
 assert.equal(eligible[1].entered,false);
});
test('penalties group by type and time, ignore removed decisions',()=>{
 assert.deepEqual(groupPenalties([{type:'warning',seconds:0,penalty_count:3},{type:'time',seconds:'5'},{type:'time',seconds:5},{type:'time',seconds:10,removed_at:'today'}]),[{type:'warning',seconds:0,count:3},{type:'time',seconds:5,count:2}]);
});
