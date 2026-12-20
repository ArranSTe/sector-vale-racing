export function findWinterCup(championships){
 const matches=(c,year)=>{
  const title=String(c.name??'').trim().replace(/\s+/g,' ').toLowerCase();
  return c.published&&(title===`porsche winter cup ${year}`||(title==='porsche winter cup'&&String(c.season).trim()===year));
 };
 // Prefer the confirmed 2027 championship; retain compatibility during the season rollover.
 return championships.find(c=>matches(c,'2027'))??championships.find(c=>matches(c,'2026'));
}

export const advertisedRounds=Object.freeze([
 {track:'Oulton Park',startsAt:'2027-01-09T19:00:00Z'},
 {track:'Okayama',startsAt:'2027-01-16T19:00:00Z'},
 {track:'Snetterton 300',startsAt:'2027-01-23T19:00:00Z'},
 {track:'Spa-Francorchamps',startsAt:'2027-01-30T19:00:00Z'},
]);
