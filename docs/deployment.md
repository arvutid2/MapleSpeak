# Deployment

Use a dedicated Supabase project, one Node API/web container, and LiveKit Cloud or a self-hosted LiveKit server. Nothing has been deployed by this task.

## Supabase and Google

1. In Google Cloud, create a Web OAuth client, configure the consent screen, and add Supabase's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI. Copy the client ID and secret into Supabase Auth → Providers → Google. See [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google).
2. Set Supabase Auth's Site URL to `http://127.0.0.1:5173` for local work and add the same URL under allowed redirect URLs. Production must use its own HTTPS origin; do not use a wildcard.
3. Configure the API's `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and private session-pooler/direct `DATABASE_URL`. The first two are enough for the browser auth client; the server-only database URL is additionally required for profiles, Friends, Party and Guild. Require validated TLS; use the project's CA/certificate configuration where needed. Never disable certificate validation to work around setup.
4. Apply `npm run db:migrate` once from a secure administration environment, using the Supabase database-owner connection. The runner records applied files in a locked-down table. Do not concurrently run migration jobs.
5. Inspect the new schema/grants/RLS and run Supabase advisors on staging. No changes were made to any existing connected Supabase project during development.
6. Leave `maple_voice` outside Supabase's exposed schemas. All application data goes through the verified-account API. A publishable key alone cannot read those tables.

## Application service

Set `NODE_ENV=production`, `APP_ORIGIN=https://voice.example.com`, `HOST=0.0.0.0`, `PORT=3001` and all credential variables. Production refuses to start without configured auth/database/voice/origin.

```sh
npm ci
npm run build
npm start
```

Or build `infra/Dockerfile` from the repository root. It includes the TypeScript runtime and pinned lockfile dependencies. Terminate TLS at a reverse proxy and proxy the application to port 3001. Restrict direct API-port access to the proxy. The sample uses a single API instance and default Express proxy trust; if adding proxy trust, configure exact proxy ranges, never blindly trust all forwarding headers. Rate limits otherwise use the proxy IP, so configure this deliberately for the deployment.

`GET /api/health` is liveness/configuration only. Monitor actual database queries and LiveKit connectivity separately. Do not log Authorization headers or invite fragments. Use a supervisor/restart policy and route maintenance-error logs to an alert.

## LiveKit

Set the public WSS URL and server-only API key/secret. The app uses standard LiveKit SDKs and is not tied to Cloud-only endpoints. `infra/livekit.yaml.example` describes a Linux self-hosted instance; replace the example secret and external address. Never use development keys in production.

Typical configuration uses HTTPS/WSS termination for signaling, TCP 7881 for RTC fallback, and a configured UDP range (example 50000–50100) for media. Expose only the ports your actual LiveKit configuration uses. TURN over TLS (often 5349 or dedicated 443) requires a valid certificate and reachable domain; verify restrictive-network connectivity using the deployed configuration. Consult [LiveKit deployment](https://docs.livekit.io/transport/self-hosting/deployment/) and [token/revocation behavior](https://docs.livekit.io/frontends/reference/tokens-grants/).

The API reconciles membership and actual voice participants every 10 seconds. Run only one maintenance loop per instance; this sample's single-process guard avoids overlap. If deploying multiple API workers, introduce a distributed leader/lease for maintenance and shared rate limits. Read the revocation limitation before public release.

## Operations and budget

The brief's approximately EUR 50/month is a target, not a verified estimate. Record provider subscription/compute, outbound voice bandwidth, database backup, monitoring and TURN costs. Measure representative concurrent rooms/participants, CPU, RAM, network egress, failed joins/reconnects and maintenance errors. No participant capacity has been established from a two-browser local test.

Back up Supabase Auth and the `maple_voice` schema together through the provider's supported backup tooling. Test restore into an isolated project, verify auth UUID references, invitations and roles, and rotate secrets if an environment is compromised. Preserve the migration files and deployment configuration in source control. Keep backups encrypted with a defined retention/deletion policy.

Before opening registration, complete the manual and hosted checks in `docs/testing.md` and establish a user support/privacy process.
