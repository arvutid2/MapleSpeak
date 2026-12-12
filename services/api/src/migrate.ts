import { readFile, readdir } from 'node:fs/promises';
import { postgres } from './db.js';
if (!process.env.DATABASE_URL)
  throw new Error('Set DATABASE_URL in .env before running migrations.');
const db = postgres(process.env.DATABASE_URL);
try {
  await db.query(
    'create table if not exists public.maple_voice_migrations(name text primary key,applied_at timestamptz not null default now())',
  );
  await db.query('alter table public.maple_voice_migrations enable row level security');
  await db.query('revoke all on public.maple_voice_migrations from public,anon,authenticated');
  for (const name of (await readdir('supabase/migrations'))
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    const found = await db.query('select 1 from public.maple_voice_migrations where name=$1', [
      name,
    ]);
    if (found.rows.length) continue;
    await db.transaction(async (q) => {
      await q.query(await readFile(`supabase/migrations/${name}`, 'utf8'));
      await q.query('insert into public.maple_voice_migrations(name) values($1)', [name]);
    });
    console.log(`Applied ${name}`);
  }
} finally {
  await db.close();
}
