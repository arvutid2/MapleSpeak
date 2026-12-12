# Architecture

One web app, one Node API, Supabase Auth/PostgreSQL and one replaceable LiveKit voice provider. The API also serves the built web app in production. Vite proxies `/api` during development.

## Identity and trust

The browser sends the Supabase access token in the Authorization header. Every API request verifies it with `auth.getUser(token)` and rejects anonymous accounts. The body cannot select an acting account. User-provided display names and optional character aliases only affect display and search.

All domain tables live in the non-exposed `maple_voice` schema. RLS is enabled, and `PUBLIC`, `anon`, and `authenticated` have no schema/table access. There are deliberately no client write policies and no SECURITY DEFINER functions. The API connects using a private privileged PostgreSQL connection. It is the authorization boundary and must never expose a SQL execution endpoint. Do not add the schema to Supabase's exposed schemas.

Mutations are transactional and take one dedicated lock row (`SELECT FOR UPDATE`). This prevents races between crossed friend requests, invite redemption/revocation, removal and voice grants. The simple shared lock suits a small initial community; benchmark and replace with resource-scoped locks before scaling, preserving lock order and these invariants.

## Membership

Friendships store a sorted pair of UUIDs. A unique index prevents duplicate/crossed pending requests. Accepting a request and creating the friendship is one transaction.

Rooms unify party, guild and call storage. Membership carries owner/moderator/member roles. Guilds do not expire. Parties and calls expire after 24 hours of inactivity; actual active LiveKit participants refresh activity, even when browser timers are throttled. Creating and joining rooms also update activity.

Reusable link secrets have 80 bits of cryptographic randomness and only a SHA-256 digest is stored. Links use URL fragments, avoiding server access-log/referrer disclosure. The browser retains a pending invite across the OAuth redirect in session storage. Direct invitations target account IDs and are consumed on acceptance. Links expire after seven days; call invitations after one hour. Revoke does not eject previously accepted members. Remove creates a durable exclusion row and invalidates the member's issued/targeted invitations.

## Voice

The API grants only the authorized room, microphone publishing and audio subscriptions. No video, screen capture, data publication, recording or room administration is granted. Participant identity is the authenticated account UUID, with a display name in the token.

One active voice lease per account prevents accidental duplicate tabs. The client explicitly disconnects before mode or selected-room changes. A room invitation can be accepted without automatically enabling microphone access. Every voice join starts muted.

The engine sets remote volume before attaching audio. Block lists, local mute, deafen, master volume and participant volume compose at that point and are reapplied to new tracks/reconnections. Screen capture has no dependencies or authority over these rooms.

A durable removal queue plus periodic actual-participant reconciliation handles removal and room deletion. The API runs one maintenance pass at a time. Failed maintenance is logged and retried. See known limitations for existing-token replay and outage behavior.

## External adapters

`Authenticate`, `Database`, and `VoiceProvider` are replaceable interfaces. Test authentication exists only in `tests/support/e2e-server.ts`; production code does not import it. PGlite runs the same migration and service queries in tests. No test accounts or demo state ship in the production interface.
