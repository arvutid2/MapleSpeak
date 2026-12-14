import { readFile } from 'node:fs/promises';
import { preferredLanIPv4 } from './dev-network.mjs';

function loadEnv(text) {
  const values = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    values[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return values;
}

const values = loadEnv(await readFile('.env', 'utf8').catch(() => ''));
const url = values.SUPABASE_URL?.replace(/\/$/, '');
const key = values.SUPABASE_PUBLISHABLE_KEY;
const localOrigin = (values.APP_ORIGIN || 'http://127.0.0.1:5173').replace(/\/$/, '');
const lanAddress = process.argv.includes('--lan') ? preferredLanIPv4() : null;
const lanOrigin = lanAddress ? `http://${lanAddress}:5173` : null;
const redirectAllowed = (origin, redirects) => redirects.some((entry) =>
  entry === origin || entry === `${origin}/` || entry === `${origin}/**`,
);

if (!url || !key) {
  console.error('Supabase is not configured: set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env.');
  process.exitCode = 1;
} else {
  try {
    const response = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!response.ok) throw new Error(`Auth settings returned HTTP ${response.status}`);
    const settings = await response.json();
    // Supabase currently returns `external` as an object of provider flags
    // (older responses used an array). Keep the check compatible with both
    // shapes and do not treat omitted dashboard-only URL fields as empty.
    const external = settings.external ?? {};
    const googleEnabled = Array.isArray(external)
      ? external.includes('google')
      : external.google === true;
    const siteUrl = typeof settings.site_url === 'string' ? settings.site_url : null;
    const redirects = Array.isArray(settings.uri_allow_list) ? settings.uri_allow_list : null;
    console.log(`Supabase project: ${new URL(url).hostname}`);
    console.log(`Google provider: ${googleEnabled ? 'enabled' : 'NOT ENABLED'}`);
    console.log(`Site URL: ${siteUrl ?? 'not reported by public Auth settings; verify in Dashboard'}`);
    console.log(
      `Local redirect: ${redirects ? (redirectAllowed(localOrigin, redirects) ? 'allowed' : 'NOT ALLOWED') : 'not reported by public Auth settings'} (${localOrigin})`,
    );
    if (lanOrigin)
      console.log(
        `LAN redirect: ${redirects ? (redirectAllowed(lanOrigin, redirects) ? 'allowed' : 'NOT ALLOWED') : 'not reported by public Auth settings'} (${lanOrigin})`,
      );
    console.log(`Server database: ${values.DATABASE_URL ? 'configured' : 'MISSING (profiles/Friends/Party/Guild unavailable)'}`);
    if (!googleEnabled) {
      console.error('Action required: enable Google under Supabase Auth → Providers and add the Google client ID/secret.');
      process.exitCode = 1;
    }
    if (siteUrl !== null && siteUrl !== localOrigin) {
      console.error(`Action required: set Site URL and an allowed redirect URL to ${localOrigin}.`);
      process.exitCode = 1;
    }
    if (redirects && !redirectAllowed(localOrigin, redirects)) {
      console.error(`Action required: allow ${localOrigin} in Supabase Auth redirect URLs.`);
      process.exitCode = 1;
    }
    if (redirects && lanOrigin && !redirectAllowed(lanOrigin, redirects)) {
      console.error(`Action required: allow ${lanOrigin} (or ${lanOrigin}/**) in Supabase Auth redirect URLs.`);
      process.exitCode = 1;
    }
    if (!values.DATABASE_URL) {
      process.exitCode = 1;
    } else {
      const { Pool } = await import('pg');
      const pool = new Pool({
        connectionString: values.DATABASE_URL,
        connectionTimeoutMillis: 5000,
        statement_timeout: 5000,
        max: 1,
      });
      try {
        await pool.query('select 1');
        console.log('Database connection: reachable');
      } catch (error) {
        console.error(
          `Database connection: FAILED (${error instanceof Error ? error.message : String(error)})`,
        );
        process.exitCode = 1;
      } finally {
        await pool.end();
      }
    }
  } catch (error) {
    console.error(`Could not check Supabase: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
