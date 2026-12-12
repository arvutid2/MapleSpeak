import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { postgres } from '../services/api/src/db.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
const db = postgres(process.env.DATABASE_URL);
try {
  const domain=await db.query<{relname:string;relrowsecurity:boolean}>("select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='maple_voice' and c.relkind='r'");
  assert(domain.rows.length>8 && domain.rows.every((row)=>row.relrowsecurity));
  for(const role of ['anon','authenticated'])for(const table of ['rooms','memberships','voice_sessions']) {
    await assert.rejects(db.transaction(async(q)=>{
      await q.query(`set local role ${role}`);
      await q.query(`select * from maple_voice.${table} limit 1`);
    }),/permission denied/);
  }
  console.log(`Configured PostgreSQL: RLS enabled on all ${domain.rows.length} domain tables; anon/authenticated cannot read rooms, memberships or voice leases directly.`);
  const tables = await db.query<{ relrowsecurity: boolean }>(`select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='maple_voice' and c.relname in ('character_associations','blocks')`);
  assert.equal(tables.rows.length, 2);
  assert(tables.rows.every((row) => row.relrowsecurity));
  const policies = await db.query<{ policyname: string }>("select policyname from pg_policies where schemaname='maple_voice' and policyname in ('character_owner','block_owner')");
  assert.equal(policies.rows.length, 2);
  await assert.rejects(db.transaction(async (q) => {
    await q.query('set local role authenticated');
    await q.query('select * from maple_voice.character_associations');
  }), /permission denied/);
  // All temporary grants and the attempted insert roll back on the expected
  // RLS violation. No test accounts/associations or permission changes persist.
  await assert.rejects(db.transaction(async (q) => {
    await q.query('grant usage on schema maple_voice to authenticated');
    await q.query('grant insert on maple_voice.character_associations to authenticated');
    await q.query('set local role authenticated');
    await q.query("select set_config('request.jwt.claim.sub',$1,true)", [randomUUID()]);
    await q.query("insert into maple_voice.character_associations(account_id,name,world) values($1,'RlsProbe','Windia')", [randomUUID()]);
  }), /row-level security/);
  await assert.rejects(db.transaction(async (q) => {
    await q.query('set local role authenticated');
    await q.query('select * from maple_voice.character_associations');
  }), /permission denied/);
  console.log('Configured PostgreSQL: character/block RLS enabled; owner policies present; direct browser access denied; cross-account insert rejected by RLS; temporary grants rolled back.');
} finally { await db.close(); }
