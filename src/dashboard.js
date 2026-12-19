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
