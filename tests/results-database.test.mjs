import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const migrationDir=new URL('../supabase/migrations/',import.meta.url);
const migrationFile=process.env.SVR_MIGRATION_FILE||new URL(readdirSync(migrationDir).find(name=>name.endsWith('_driver_stats_and_race_penalties.sql')),migrationDir);
const migration=readFileSync(migrationFile,'utf8');
const ids={
 me:'00000000-0000-0000-0000-000000000001',other:'00000000-0000-0000-0000-000000000002',legacy:'00000000-0000-0000-0000-000000000003',noresult:'00000000-0000-0000-0000-000000000004',
 cup:'00000000-0000-0000-0000-000000000011',second:'00000000-0000-0000-0000-000000000012',draft:'00000000-0000-0000-0000-000000000013',
 r1:'00000000-0000-0000-0000-000000000021',r2:'00000000-0000-0000-0000-000000000022',r3:'00000000-0000-0000-0000-000000000023',draftRace:'00000000-0000-0000-0000-000000000024',future:'00000000-0000-0000-0000-000000000025'
};
const {me,other,legacy,noresult,cup,second,draft,r1,r2,r3,draftRace,future}=ids;
test('database stats, completed-race penalty projection and result entry guard',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role authenticated; create role anon;
 create schema auth; create schema private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function private.is_staff() returns boolean language sql stable as $$select false$$;
 grant usage on schema auth, private to authenticated;
 grant usage on schema auth to anon;
 create table public.championships(id uuid primary key,published boolean);
 create table public.championship_entries(championship_id uuid,driver_id uuid);
 create table public.race_sessions(id uuid primary key, championship_id uuid,status text);
 create table public.drivers(id uuid primary key,display_name text);
 create table public.results(session_id uuid,driver_id uuid,position integer,points numeric,disqualified boolean,primary key(session_id,driver_id));
 create table public.penalties(session_id uuid,driver_id uuid,type text,seconds numeric,removed_at timestamptz,reason text);
 grant select on all tables in schema public to authenticated,anon;
 alter table public.penalties enable row level security;
 create policy own_penalties on public.penalties for select to authenticated using(driver_id=auth.uid());
 create function public.championship_standings(championship uuid)
 returns table(driver_id uuid,display_name text,points numeric,wins bigint,"position" bigint)
 language sql stable set search_path='' as $$
 with totals as (select d.id,d.display_name,sum(case when r.disqualified then 0 else r.points end) as points,
 count(*) filter(where r.position=1 and not r.disqualified) as wins
 from public.results r join public.race_sessions s on s.id=r.session_id join public.championships c on c.id=s.championship_id
 join public.drivers d on d.id=r.driver_id where c.id=championship and c.published and s.status='finished' group by d.id,d.display_name)
 select id,display_name,points,wins,rank() over(order by points desc,wins desc) from totals order by points desc,wins desc,display_name
 $$;
 insert into public.championships values ('${cup}',true),('${second}',true),('${draft}',false);
 insert into public.drivers values ('${me}','Driver A.'),('${other}','Driver B.'),('${legacy}','Legacy C.'),('${noresult}','Driver D.');
 insert into public.championship_entries values ('${cup}','${me}'),('${cup}','${other}'),('${cup}','${noresult}');
 insert into public.race_sessions values ('${r1}','${cup}','finished'),('${r2}','${cup}','finished'),('${r3}','${second}','finished'),('${draftRace}','${draft}','finished'),('${future}','${cup}','scheduled');
 insert into public.results values ('${r1}','${me}',2,18,false),('${r2}','${me}',1,25,true),('${r1}','${other}',1,25,false),('${r3}','${me}',3,15,false),('${draftRace}','${me}',1,25,false),('${future}','${me}',1,25,false);
 insert into public.penalties values ('${r1}','${other}','warning',0,null,'private reason'),('${r1}','${other}','warning',0,null,'private reason 2'),('${r1}','${noresult}','time',5,null,'private reason'),('${r1}','${other}','time',10,now(),'removed'),('${draftRace}','${other}','warning',0,null,'not published'),('${future}','${other}','warning',0,null,'not finished');
 `);
 await db.exec(migration);
 await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${me}',false)`);
 const rows=(await db.query('select championship_id,position::int,points::float8,best_finish,result_count::int from public.driver_championship_stats() order by championship_id')).rows;
 assert.deepEqual(rows,[{championship_id:cup,position:2,points:18,best_finish:2,result_count:2},{championship_id:second,position:1,points:15,best_finish:3,result_count:1}]);
 assert.equal((await db.query('select count(*)::int as n from public.penalties')).rows[0].n,0);
 const penalties=(await db.query('select display_name,type,seconds::float8,penalty_count::int from public.race_penalty_summary($1) order by type',[r1])).rows;
 assert.deepEqual(penalties,[{display_name:'Driver D.',type:'time',seconds:5,penalty_count:1},{display_name:'Driver B.',type:'warning',seconds:0,penalty_count:2}]);
 assert.equal((await db.query('select * from public.race_penalty_summary($1)',[draftRace])).rows.length,0);
 assert.equal((await db.query('select * from public.race_penalty_summary($1)',[future])).rows.length,0);
 await db.exec(`select set_config('request.jwt.claim.sub','${noresult}',false)`);
 assert.deepEqual((await db.query('select position::int,points::float8,best_finish,result_count::int from public.driver_championship_stats()')).rows,[{position:null,points:0,best_finish:null,result_count:0}]);
 await db.exec("reset role; set role anon; select set_config('request.jwt.claim.sub','',false)");
 await assert.rejects(db.query('select * from public.race_penalty_summary($1)',[r1]),/permission denied/);
 await db.exec('reset role');
 await assert.rejects(db.query('insert into public.results values ($1,$2,4,12,false)',[r1,legacy]),/entered in this championship/);
 // A legacy result already present can be corrected, and new entries work.
 await db.query('insert into public.results values ($1,$2,2,16,false) on conflict(session_id,driver_id) do update set points=excluded.points',[r3,me]);
 assert.equal((await db.query('select points::float8 from public.results where session_id=$1 and driver_id=$2',[r3,me])).rows[0].points,16);
 await db.query('insert into public.results values ($1,$2,3,12,false)',[r1,noresult]);
 }finally{await db.close()}
});
