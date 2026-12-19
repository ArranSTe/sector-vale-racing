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
