# Security and privacy

## Stored data

Supabase Auth stores the Google login identity. Application tables store authenticated UUIDs, a display name, up to five optional character aliases, last-seen timestamps, friendships/requests, rooms, memberships, removal exclusions, invitation digests/targets/expiry, block pairs and temporary voice leases/removal jobs. Display/character search is available to signed-in users and returns at most 20 matches; there is no ownership verification of a character alias.

Master volume is local browser storage. Pending invite links are session storage. No game frames, game chat, voice recordings or transcripts are collected. Supabase sessions use the SDK's browser storage and PKCE flow; serve through HTTPS and keep the CSP in place.

## Permission matrix

| Action | Owner | Moderator | Member | Nonmember |
| --- | --- | --- | --- | --- |
| Join voice | yes | yes | yes | no |
| Invite to guild | yes | yes | no | no |
| Invite to party | yes | yes | yes | no |
| Revoke guild invitations | yes | yes | no | no |
| Revoke party invitations | all | all | own | no |
| Change moderator role | yes (guild) | no | no | no |
| Remove regular members | yes | yes | no | no |
| Remove moderators | yes | no | no | no |
| Remove owner | no | no | no | no |
| Close room | yes | no | no | no |

Blocking removes the friendship and pending requests, revokes direct invitations between the pair, ends shared private-call rooms and filters search. In guild/party rooms it is a persistent local hearing block, not a ban from a community owned by someone else. The server still signs genuine account identities, so renaming cannot bypass it.

## Defenses

- No client-selected actors, SQL, privileged room names, role claims, or admin voice tokens.
- Parameterized SQL, transaction/uniqueness constraints, RLS and revoked client grants.
- API bodies limited to 16 KB; per-IP general limits and per-account mutation limits. The in-memory limiter is for a single API instance. Distributed deployment needs a shared rate-limit store.
- Bearer auth is not automatically sent cross-site; mutation origins are checked. Do not switch to cookies without adding CSRF protection.
- Helmet headers, CSP, no-referrer, no-store API responses. React escapes text; no HTML injection API is used.
- No provider secrets or database passwords are exposed via `/api/config`.
- No fake-auth option exists in the production entrypoint. Fixture tokens are accepted only by the explicit test executable.

## Release limits

Voice revocation depends on control-plane connectivity and periodic reconciliation. It is not instantaneous, and self-hosted token replay has a bounded initial-token window plus reconciliation delay. Do not market the system as having strict immediate revocation. Test the chosen hosting provider's semantics and failover before public release.

The initial app has no reporting/moderation dashboard, owner transfer, removed-member restoration or account-deletion UI. Deleting the Supabase Auth account cascades its application rows; owned communities also disappear. Establish a support/export/deletion process before launch. Database retention/backup policy belongs to deployment configuration.
