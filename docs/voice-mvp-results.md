# Voice modes and lifecycle — 2026-12-12

## Reused

Supabase Google/PKCE authentication, authenticated account UUIDs, saved OCR
character associations, the existing LiveKit microphone-only token provider,
VoiceEngine, 300 ms Map audio fade, participant volume/local mute/block controls,
friend requests/presence, Party/Guild invitations and membership, moderation,
private service schema/RLS, native OCR and the native overlay bridge are reused.
The OCR recognizer, calibration, minimap tracking and website styling were not
changed for this work.

## Implemented

`apps/web/src/voiceSession.ts` is the sole primary-room controller for Map,
Friends calls, Party and Guild. UI navigation is independent of its intent and
current room. Explicit actions cancel older joins, disconnect old playback
immediately, serialize token requests and fence server operations with increasing
generations. VoiceEngine also ignores callbacks from superseded transports.
New mode joins and transport recovery start muted; Map-to-Map transitions retain
the already enabled microphone. Deafen, local mute, account blocks and individual
volumes remain listening preferences across switches.

Map joining is explicit. Only an active Map session follows current, confirmed
map observations. World/Channel changes switch safely; uncertain OCR never
selects another room. A missing map has a bounded 3-second grace, after which
audio stops and confirmed detection can resume the same Map intent. Explicit
Leave clears that intent, so ending a call does not silently return to Map.
The server derives room keys from structured World, Channel, region and map
label. Manual map input remains available for local testing. This is a label
scope, not an anti-cheat attestation or a client-supplied arbitrary room key.

Friends calls ring for 60 seconds and connect only after recipient acceptance.
Cancel, decline, missed/unavailable, accepted and ended states are exposed.
Crossed calls reuse the same pair; other simultaneous calls are rejected. Only
the two authorized UUIDs can join. Either side ending the call removes both
leases. Actual transport loss has a 20-second reconnect grace. A refreshed
browser may explicitly rejoin an accepted call after the backend verifies the
previous transport is absent; the microphone remains muted. An old session or
failed older token request cannot clear a newer lease.

Party creation gets 30 minutes for invitations. Membership alone does not start
the active countdown: two concurrent authorized LiveKit participants must first
be observed. After activation, one remaining voice participant gets 60 seconds;
two returning participants cancel expiry. No voice participants or no members
get a short 20-second empty grace. Temporary transport loss keeps membership and
gets its own 20-second reconnect grace. Microphone mute does not count as leaving.
The creator can leave membership; ownership transfers to the oldest remaining
member. Actual expiry deletes the temporary room and invitations and revokes
audio access. Guild membership and its main room persist when empty.

Overlay tabs are navigation only. Its title shows the actual active group even
on another tab. Incoming accept/decline, outgoing cancel, Leave, mic/deafen and
participant actions use the same browser controller. Block requires confirmation
in the website or native dialog. No avatars, hotkeys or second LiveKit connection
were added. Browser disconnect clears overlay voice controls. Native executable
was rebuilt in release mode.

## Database and authorization

Applied `20261212220000_voice_modes_lifecycle.sql` to the configured PostgreSQL.
Existing tables were extended: Party activation/deadline; call parties, state,
deadline/reason; account session-generation fence; lease generation, issue,
connection/disconnection and unavailable-map timestamps. A partial unique index
prevents duplicate open calls for a pair. Existing calls were backfilled and
duplicate historical pairs ended. Existing room-name capacity was expanded for
composite map labels. No duplicate membership or auth tables were introduced.

All joins still require authenticated account membership. Call acceptance,
World/Channel validation, owner transfer, expiry and member revocation are server
controlled. LiveKit tokens last 60 seconds and allow microphone audio only,
without metadata impersonation/admin/video permissions. Reconciliation checks
actual participants every 2 seconds in the normal API (1 second in the isolated
test server), independent of browser timers. A room disappearing during a
LiveKit RPC is treated as absent; other control-plane errors do not falsely
count everyone as disconnected. A renewed authorized same-room lease supersedes
an already-read removal queue item.

Actual configured PostgreSQL audit passed: all 12 domain tables have RLS enabled;
`anon` and `authenticated` cannot directly read rooms, memberships or voice leases.
Existing character/block owner policies and rejected cross-account inserts were
rechecked. Temporary test grants rolled back. Secrets remain server-only.
The API contract is now version 3; old browser/API combinations show the existing
restart message instead of silently using the old map/join contract.

## Verification

| Check | Result and boundary |
|---|---|
| `npm test` | 82/82, 13 files; database/auth/permissions/lifecycle, map scopes, distinct current evidence, A→B→A, join/leave fencing, engine callback races and call reconnect |
| Native overlay tests | 11/11; active room versus tab, incoming call parsing, account identity and existing recognition/display regressions |
| Production web build | Passed; existing large-bundle advisory remains |
| Native overlay release | Built successfully with installed official MSVC/SDK |
| Four-mode browser test | Passed with two fixture-authenticated accounts and real local LiveKit media; Map A→B→A, navigation, explicit Party/Guild switch, owner departure, recipient already in Guild, call acceptance, received audio, browser refresh/rejoin, both-side end and empty audio elements |
| Native overlay integration | Same real four-mode test passed with the rebuilt executable on isolated loopback bridge 8870; Party title remained active while browsing Map, and actual native Leave click ended both call transports |
| Existing real audio browser test | Passed: received nonzero audio, mic, deafen, local mute, block-after-rejoin, removed member disconnected |
| Existing identity browser test | Passed with real local LiveKit and controlled native-protocol observations; name changes preserve the same audio track and account-based controls |
| Existing Party link/removal browser test | Passed; invitation entry and removed-member denial preserved |
| Existing Friends/Guild browser test | Functional steps passed through call, guild invitation, revoked-link denial and moderator promotion. Final Axe assertion still fails: green-button contrast 4.42 vs 4.5, missing level-one heading and tagline outside landmarks. Styling was not changed and assertions were not suppressed |
| Live initial OCR identity rerun | Not passed: running helper returned `type: empty` for both fields at the time of this rerun. No recognition success is inferred from the controlled observations |
| Party real timer | Passed with two real LiveKit clients: active singleton expired after **61.583 s**, including polling/reconciliation; a separate never-active creation remained available after the same wait. No accelerated clock or DB deadline edits |

The four-mode media checks used two independent browser contexts, test-only
authenticated UUIDs, a temporary local LiveKit server and synthetic microphone
input transported through real WebRTC. Map labels in that test were explicitly
entered through the existing manual test controls. They do not prove a new real
MapleStory transition, production Google sign-in, physical microphones or two
human players on separate networks. Expiry edge cases in unit tests manipulate
stored deadlines; those are distinct from the real timer test.

For developer reproduction, start the already installed local test server in a
separate terminal with `.local\livekit\livekit-server.exe --dev --bind 127.0.0.1
--node-ip 127.0.0.1`. Then in PowerShell set `$env:TEST_LIVEKIT='1'` and run
`npx playwright test tests/e2e/voice-modes.spec.ts --reporter=line`.
Run the existing audio check with
`npx playwright test tests/e2e/social.spec.ts --grep "real local LiveKit" --reporter=line`.
The test-only API runs on 3002, Vite on 5174, and local LiveKit on 7880. Fixture
authentication is confined to `tests/support/e2e-server.ts`, never production.
The optional native-overlay relay uses an isolated executable/bridge port via
`OVERLAY_TEST_BRIDGE_PORT`; normal users continue using the existing 8770 bridge.
`TEST_NATIVE=1` requires actual nonempty map/name helper readings and never
silently substitutes a fixture if live capture is unavailable.

Evidence: `artifacts/voice-mvp-overlay-party-browsing-map.png` is native PrintWindow
rendering during the real media test; `artifacts/voice-modes-call-ended.png` shows
the browser after the call. PrintWindow does not establish exclusive-fullscreen
composition. No continuous screenshot logging was introduced.

## Remaining manual acceptance and exact steps

1. Run `npm run dev`, refresh the website and sign in with two different Google
   accounts on two computers. Connect each real MapleStory window and confirm
   the detected character association if prompted. Open the overlay from Voice
   status; test X → Open overlay and minus → plus with the mouse.
2. Both choose **Windia**, **CH 5**, enter the same game map and explicitly click
   **Join voice** in Map Voice. Unmute deliberately and confirm speech both ways.
   Move A→B→A together; test different Channel, World and map isolation. Hide the
   minimap briefly and for more than 3 seconds, then reopen. Check silence while
   unavailable and automatic recovery only while Map intent remains active.
3. Add/accept each other as Friends. Call while the recipient is in Map or Guild.
   Confirm it rings without joining, **Accept & switch**, speech both ways, decline,
   cancel and an unanswered 60-second timeout. End from each side; both must be
   disconnected with no Map audio returning automatically. Refresh one browser
   and explicitly rejoin the accepted call within the reconnect grace.
4. Create a Party and leave it alone for over 60 seconds: it must stay available
   for invitations. Send the code/link, join both memberships and explicitly join
   Party Voice on both computers. Browse all tabs and change map/channel: Party
   audio must continue. Creator leaves membership: the other member becomes owner.
   After an active Party drops to one voice participant, return within 60 seconds
   to cancel expiry; repeat without returning and verify closure. Briefly interrupt
   network, not just microphone, and check that membership is preserved.
5. Create/invite into a Guild, explicitly join Guild Voice, leave both and reload:
   membership/room must remain. Remove a member and revoke a link; that member
   cannot rejoin. Check local mute, per-person volume and confirmed account block
   from website and overlay; blocking must not kick someone for other listeners.
6. During each mode, browse another tab, rapidly switch via explicit joins and
   compare website/overlay mode, room, participants, mic and deafen. Try another
   tab logged into the same account: it must not take over a live transport.

The existing optional bot test remains available with
`npm run voice:map-bot -- --map "Rocky Road II" --channel 5` after explicitly
joining the matching Map room. It verifies remote audio/fade alone, not Friends,
Party or Guild consent and membership. No new paid service or deployment was used.
