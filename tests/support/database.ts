import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import type { Database, Queryable } from '../../services/api/src/db.js';
export const accounts = {
  alice: '11111111-1111-4111-8111-111111111111',
  bob: '22222222-2222-4222-8222-222222222222',
  cara: '33333333-3333-4333-8333-333333333333',
  drew: '44444444-4444-4444-8444-444444444444',
};
export async function testDatabase() {
  const pg = new PGlite();
  await pg.exec(
    `create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
     create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
     grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`,
  );
  for (const name of (await readdir('supabase/migrations'))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    await pg.exec(await readFile(`supabase/migrations/${name}`, 'utf8'));
  const db: Database = {
    query: <T>(sql: string, params?: unknown[]) => pg.query<T>(sql, params),
    transaction: (work) =>
      pg.transaction((tx) =>
        work({
          query: <T>(sql: string, params?: unknown[]) => tx.query<T>(sql, params),
        } as Queryable),
      ),
    close: () => pg.close(),
  };
  return { db, pg };
}
export async function seedAccounts(db: Queryable) {
  await db.query('truncate auth.users cascade');
  for (const [name, id] of Object.entries(accounts)) {
    await db.query('insert into auth.users values($1)', [id]);
    await db.query(
      'insert into maple_voice.accounts(id,display_name,characters) values($1,$2,$3)',
      [
        id,
        name[0].toUpperCase() + name.slice(1),
        [name === 'bob' ? 'StarMage' : name + 'Character'],
      ],
    );
    // Historical social fixtures use these as already OCR-associated character
    // labels, not freely editable profile names. Identity-specific tests start
    // with an unassociated account and exercise the real confirmation flow.
    const display = name[0].toUpperCase() + name.slice(1);
    const character = (await db.query<{ id: string }>("insert into maple_voice.character_associations(account_id,name,world) values($1,$2,'Windia') returning id", [id, display])).rows[0];
    if (name === 'bob') await db.query("insert into maple_voice.character_associations(account_id,name,world) values($1,'StarMage','Windia')", [id]);
    await db.query("update maple_voice.accounts set active_character_id=$2::uuid,character_state='current',character_observed_at=now(),character_observation=jsonb_build_object('establishedCharacterId',$2::uuid::text) where id=$1", [id, character.id]);
  }
}
