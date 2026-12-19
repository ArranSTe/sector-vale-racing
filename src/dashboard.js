// Shared dashboard selectors. They only use the signed-in driver's entries.
export function joinedChampionships(championships, entries, driverId) {
  const ids = new Set(entries.filter(entry => entry.driver_id === driverId).map(entry => entry.championship_id));
  return championships.filter(championship => ids.has(championship.id));
}

export function upcomingSessions(sessions, now = Date.now()) {
  const active = session => ['live', 'checkin'].includes(session.status);
  const priority = session => session.status === 'live' ? 0 : session.status === 'checkin' ? 1 : 2;
  return sessions.filter(session => active(session) || (session.status === 'scheduled' && new Date(session.starts_at).getTime() > now))
    .sort((a, b) => priority(a) - priority(b) || new Date(a.starts_at) - new Date(b.starts_at));
}

export function highestChampionshipPosition(championships, standingsByChampionship, driverId) {
  return championships.flatMap(championship => {
    const standing = standingsByChampionship.get(championship.id)?.find(row => row.driver_id === driverId);
    return standing && Number(standing.position) > 0 ? [{ championship, standing }] : [];
  }).sort((a, b) => Number(a.standing.position) - Number(b.standing.position) ||
    Number(b.standing.points) - Number(a.standing.points) || a.championship.name.localeCompare(b.championship.name))[0];
}

// These rows come from the signed-in driver's authoritative database summary,
// including officially published legacy results even if their entry is absent.
export function driverOverviewStats(championships, rows) {
  const known = new Map(championships.map(c => [c.id, c]));
  const relevant = rows.filter(row => known.has(row.championship_id));
  const best = relevant.filter(row => Number(row.position) > 0)
    .sort((a,b) => Number(a.position)-Number(b.position) ||
      Number(b.points)-Number(a.points) ||
      known.get(a.championship_id).name.localeCompare(known.get(b.championship_id).name))[0];
  return {best:best ? {standing:best,championship:known.get(best.championship_id)} : null,
    points: relevant.reduce((total,row) => total+Number(row.points || 0),0)};
}

export function eligibleResultDrivers(session, drivers, entries, results, checkins) {
  if (!session) return [];
  const entered = new Set(entries.filter(e => e.championship_id === session.championship_id).map(e => e.driver_id));
  const existing = new Set(results.filter(r => r.session_id === session.id).map(r => r.driver_id));
  const present = new Set(checkins.filter(k => k.session_id === session.id && k.checked_in).map(k => k.driver_id));
  return drivers.filter(d => entered.has(d.id) || existing.has(d.id))
    .map(d => ({id:d.id,name:d.forename+' '+d.surname,
      checkedIn:present.has(d.id),entered:entered.has(d.id),existing:existing.has(d.id)}))
    .sort((a,b) => Number(b.entered)-Number(a.entered) || Number(b.checkedIn)-Number(a.checkedIn) || a.name.localeCompare(b.name));
}

export function groupPenalties(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.removed_at) continue;
    const seconds = row.type === 'time' ? Number(row.seconds || 0) : 0;
    const key = row.type+':'+seconds;
    const group = groups.get(key) || {type:row.type,seconds,count:0};
    group.count += Number(row.penalty_count ?? 1);
    groups.set(key,group);
  }
  return [...groups.values()];
}

// Use both sources of published race data so a missing or stale summary RPC
// cannot hide a driver's result. Never infer a finishing position from a
// sanction or from another driver's score.
export function reconcileDriverStats({championships, entries, sessions, ownResults, standingsByChampionship, summaryRows, driverId, ownResultsFailed=false, summaryFailed=false}) {
  const published = new Set(championships.filter(c=>c.published).map(c=>c.id));
  const finished = new Map(sessions.filter(s=>s.status==='finished'&&published.has(s.championship_id)).map(s=>[s.id,s.championship_id]));
  const relevant = new Set(entries.filter(e=>e.driver_id===driverId&&published.has(e.championship_id)).map(e=>e.championship_id));
  const personal = ownResults.filter(r=>r.driver_id===driverId&&finished.has(r.session_id));
  personal.forEach(r=>relevant.add(finished.get(r.session_id)));
  summaryRows.filter(s=>published.has(s.championship_id)).forEach(s=>relevant.add(s.championship_id));
  return [...relevant].map(id=>{
    const summary=summaryRows.find(s=>s.championship_id===id);
    const races=personal.filter(r=>finished.get(r.session_id)===id);
    const row=standingsByChampionship.get(id)?.find(s=>s.driver_id===driverId);
    const best=races.filter(r=>!r.disqualified&&Number(r.position)>0).map(r=>Number(r.position));
    const points=races.reduce((sum,r)=>sum+(r.disqualified?0:Number(r.points||0)),0);
    // The database summary is authoritative if more results were found than
    // the bounded personal-results query returned.
    const useSummary=summary&&(ownResultsFailed||Number(summary.result_count)>races.length);
    return {championship_id:id,
      position:row?.position??summary?.position??null,
      points:useSummary?Number(summary.points):ownResultsFailed?(row?Number(row.points):summaryFailed?null:0):points,
      best_finish:useSummary?summary.best_finish:best.length?Math.min(...best):null,
      result_count:useSummary?Number(summary.result_count):races.length,
      disqualified_count:races.filter(r=>r.disqualified).length,
      position_unavailable:standingsByChampionship.get(id)==null&&summaryFailed,
      best_finish_unavailable:ownResultsFailed&&summaryFailed};
  });
}

// Only the highest-priority sanction is displayed: DQ outranks every time
// penalty. Time penalties are accumulated across all active records.
export function worstRacePenalty(decisions, disqualified=false) {
  const active=decisions.filter(p=>!p.removed_at);
  if(disqualified||active.some(p=>p.type==='disqualification'))return {type:'dq',label:'DQ'};
  const seconds=active.filter(p=>p.type==='time').reduce((total,p)=>total+Number(p.seconds||0)*Number(p.penalty_count??1),0);
  return seconds>0?{type:'time',label:'+'+Number(seconds.toFixed(3))+'s'}:null;
}

export function raceResultRows(classifications, decisions) {
  const rows=classifications.map(row=>({...row,penalty:worstRacePenalty(decisions.filter(p=>p.driver_id===row.driver_id),row.disqualified)}));
  const ids=new Set(rows.map(row=>row.driver_id));
  // Keep substantive steward decisions in the same table even if race
  // control hasn't published a final classification for that driver.
  for(const id of new Set(decisions.map(p=>p.driver_id))) {
    if(ids.has(id))continue;
    const own=decisions.filter(p=>p.driver_id===id),penalty=worstRacePenalty(own);
    if(!penalty)continue;
    rows.push({driver_id:id,display_name:own[0].display_name,position:null,points:penalty.type==='dq'?0:null,disqualified:penalty.type==='dq',penalty});
  }
  return rows.sort((a,b)=>Number(a.penalty?.type==='dq')-Number(b.penalty?.type==='dq') || (Number(a.position)||Infinity)-(Number(b.position)||Infinity) || String(a.display_name).localeCompare(String(b.display_name)));
}
