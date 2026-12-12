# Voice MVP implementation checklist — 2026-12-12

Audit before changes:

| Area | Existing | Required work |
|---|---|---|
| Authentication/identity | Supabase PKCE, verified account API, saved OCR associations, safe public names | Reuse unchanged |
| Audio | One VoiceEngine, microphone-only LiveKit, account mute/volume/block, 300 ms Map fade | Shared session controller, stale-connect cancellation, scoped cleanup |
| Navigation | Website and overlay tabs | Website currently disconnects on navigation; separate browsing from active room |
| Map | Real native OCR, confirmed map state, bot-verified audio, World/Channel selection | Explicit initial join, server-derived scope, active-MAP-only transitions, bounded loss grace |
| Friends | Requests, presence, invitations, consent membership, account blocks | No audio before acceptance; ringing/accept/decline/cancel/end/timeout and reconnect lifecycle |
| Party | Private rooms, links, membership, audio | Transfer creator ownership; creation timeout; activate only after two concurrent voice participants; 60 s grace thereafter |
| Guild | Persistent membership, owner/mod permissions, one room, revocation queue | Preserve; verify with shared controller |
| Overlay | Mouse tabs/audio/person controls, same browser bridge, restore button | Active mode banner independent of tab, call/leave actions, consistent block confirmation |
| Authorization | Account UUID tokens, private schema/RLS, periodic actual-participant reconciliation | Join fencing, lifecycle authority, scoped leaves and stale lease handling |

The user's Party clarification takes precedence: a newly created singleton does
not start the 60-second countdown. Two concurrent authorized voice participants
must have been observed first. Network interruptions do not delete membership.

Results and final manual two-player steps will be recorded in `voice-mvp-results.md`.

Implementation and local verification are recorded in
[`voice-mvp-results.md`](voice-mvp-results.md). The checklist above is the initial
audit, not a list of remaining work. Two human players on separate networks and
current live game transitions remain manual acceptance.
