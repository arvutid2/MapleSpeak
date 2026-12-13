# Maple Voice

A small, independent voice companion for MapleStory players. Friends, temporary parties, and persistent guild communities share a single, simple page.

This repository implements the **Simplified Friends, Party and Guild System** requested in this chat. The attached master prompt is architecture and visual context, not a claim that the entire OCR/Map Voice roadmap is implemented.

## Run locally

Requires Node.js 24 and npm.

For **Browser Detection** (no Windows helper needed):

```powershell
npm ci
Copy-Item .env.example .env  # only on a fresh checkout; keep your existing .env
npm run dev:browser
```

Open http://127.0.0.1:5173, select **Detection settings → Browser Detection**,
then **Start Game Detection** and share the actual MapleStory window. Local map
and character recognition works without sign-in; account/voice features require
the Supabase/database/LiveKit settings below. Browser WASM/OCR assets are included,
so running this mode does not require Rust, Visual Studio or native calibration.

For an unreadable map, Browser Detection settings offer **Keep failed detection
samples on this device**, **Save diagnostic now**, **Download
samples**, and **Delete samples**. Samples contain the selected game frame,
exact native-resolution OCR crops and failure metadata. They remain in this
browser's IndexedDB: at most five samples / 20 MB, automatic capture after five
seconds of failure and at most once per minute. Samples older than seven days
are removed on the next access/cleanup. Downloading is an explicit action that
creates one `maple-detection-samples.json`; there are no automatic file downloads
or cloud screenshot uploads. This file may contain visible in-game chat/names, so
review it before sharing it with a developer.

In this local Vite development checkout, capture/project mirroring defaults on
unless explicitly disabled. Samples also appear as ordinary `.frame.png`,
`.map.png`, `.character.png` and `.json` files in **`.local/ocr-failures/`**.
Codex can inspect these files directly, without downloading or attaching a
report. Each store (browser cache and project folder) is independently limited
to five samples / 20 MB. **Delete samples** clears both. The development route
accepts only the exact loopback website; hosted production builds have no such
filesystem route and retain the original default-off browser-only behavior.
All game captures remain ignored by Git. A new Codex task is still needed to
investigate/fix a reported error; saving a frame does not run an autonomous
code-changing agent.

For the optional Windows companion:

```powershell
npm ci
npm run dev
```

`npm run dev` (also `npm run dev:all`) starts the API, Vite, native OCR and overlay together. Matching running services are reused; an outdated API belonging to this workspace is replaced with the current version under file watching. The native binaries are expected at `external/mpl-ocr/target/release/mapleocr.exe` and `mapleocr-overlay.exe`; `MAPLE_OCR_EXE` can override the OCR helper path. No second Vite listener is started when the existing Maple Voice web server is available.

Open **http://127.0.0.1:5173**. Without credentials, the app shows a setup state and local native OCR/overlay remain usable without login. It does not fabricate users, sign-in, membership, or connected voice. Manual map input remains available; public character names require native recognition and the account's initial confirmation.

The native overlay is a separate Windows executable started by the dev command.
If you close it with X, use **Open overlay** in the website's **Voice status**
panel to restore it, without a keyboard shortcut or Google login. `npm run overlay`
also restores the existing window. It displays the selected detection provider's map/name state and
the browser's existing LiveKit/Friends/Party/Guild state through a loopback
bridge, without capturing or injecting into MapleStory. All controls are
mouse-only. See [the overlay guide](docs/native-overlay.md) for persistence
and fullscreen limitations.

To start API, web, native helper and overlay together, use `npm run dev:all`.

To enable browser authentication locally, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The checked-out `.env` contains the publishable project values supplied for this local setup; it contains no service-role key or Google secret. A Google dashboard provider configuration and a real OAuth round-trip are still required before sign-in can be claimed as working.

Run `npm run supabase:check` to verify the current project’s Google provider, Site URL, local redirect allow-list and server database configuration without printing any secret values.

To enable account and voice services:

1. Copy `.env.example` to `.env`.
2. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and the server-only `DATABASE_URL` for a dedicated Supabase project. The URL/key alone do not provide the private database connection used by profiles, Friends, Party or Guild.
3. Enable Google in Supabase Auth. Configure the Google client ID/secret in Supabase, and add `http://127.0.0.1:5173` to allowed redirect URLs for development.
4. Configure `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` for your LiveKit server.
5. Run `npm run db:migrate`, then `npm run dev`.

Never put database passwords, Google secrets, a Supabase service-role key, or LiveKit secrets in frontend variables. This app needs only the publishable Supabase key in the browser. Secrets belong in `.env` or the deployment secret store, not chat.

## What works

- Search signed-in accounts by display name or up to five optional character aliases. Account IDs remain the identity even when names change or collide.
- Send, accept, decline, cancel, and remove friendships. Start a private call with one click; the friend accepts the invitation and explicitly joins audio.
- Create private party rooms; join by a random code or link. Temporary party/call rooms expire after 24 hours without activity.
- Create persistent guilds without proving game leadership. Membership survives reloads and sign-ins. Joining voice remains an explicit action with the microphone muted.
- Invite friends directly or create reusable seven-day links. Revoke invitations. Owners assign moderators; moderators can invite and remove regular members, but cannot change roles or remove owners/peers.
- Removed members cannot use old or new generic links to regain membership. Removal is an account-level exclusion from that community.
- LiveKit audio-only voice: mute, deafen, local per-person mute/volume, master volume, input/output selection where supported, speaking indicators and connection/reconnection state.
- Confirmed Map Voice readings use a shared room key (world/map/channel when supplied), so users on the same detected map and channel meet in the same room. The Channel field accepts `5`, `CH 5` and `Channel 5` as the same value; leaving it empty intentionally uses the shared all-channel fallback. New remote audio in map rooms fades in over 300 ms; direct calls, parties and guild rooms retain immediate audio.
- For a one-computer voice-room smoke test, start `npm run voice:map-bot -- --map "Rocky Road II" --channel 5` after the server is configured. The development-only bot waits for a recent exact map/channel room, joins it as `Map Voice test bot`, and publishes synthetic speech-like audio until stopped with Ctrl+C. It is not available in production and does not change room membership.
- Persistent account blocking suppresses requests, discovery and direct invitations/calls, and silences that account locally in every room, including after reconnect.
- Map Voice capture: explicitly share a MapleStory window, read the upper-left map/minimap and lower-left character area with local OCR, confirm stable text, and optionally switch to the active map room automatically. A manual map/character input is included for testing and low-confidence frames.

There is **no in-game party detection, guild roster syncing, automatic OCR removal, or guild-management dashboard**. OCR runs only while the user is sharing a window, never mutates membership, and never uploads video frames. `GuildImportProposal` is only a future adapter contract and has no path to membership mutations.

## Verification

```powershell
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The automated suite currently passes 40 Vitest tests on embedded PostgreSQL (PGlite) and auth-session fixtures. Three browser scenarios passed in the current local run (the fourth LiveKit scenario is explicitly skipped without `TEST_LIVEKIT=1`). The suite covers fixture authentication, session restoration/logout behavior, social permissions and room lifecycle. Axe reported no violations in the inspected guest and guild states.

By default, the real voice browser scenario is explicitly skipped unless `TEST_LIVEKIT=1`. See [testing](docs/testing.md) for reproduction. No real Google OAuth account, human headset conversation, hosted database, TURN/network matrix, or production deployment has been verified.

## Important release boundary

Private room grants are checked server-side using the authenticated account ID. New tokens are denied immediately after removal. LiveKit removal is asynchronous: the API reconciles actual voice participants every 10 seconds, and initial tokens expire after 60 seconds. A self-hosted server may accept a previously issued token before its expiry; reconciliation removes unauthorized re-entries. **This is not an instantaneous, hard real-time revocation guarantee**, especially during control-plane outages. See [known limitations](docs/known-limitations.md) before a public launch.

## Project map

| Path | Responsibility |
| --- | --- |
| `apps/web` | React interface, Supabase browser auth, API client |
| `packages/shared` | Input validation and typed public contracts |
| `packages/voice-engine` | Browser LiveKit/audio lifecycle |
| `services/api` | Verified authentication, social permissions, database and voice grants |
| `supabase/migrations` | Service-only PostgreSQL schema, RLS and constraints |
| `tests` | Database/API security tests and multi-client browser tests |
| `infra` | Container and self-hosted LiveKit examples |

Read [current state](docs/CURRENT_STATE.md), [architecture](docs/architecture.md), [deployment](docs/deployment.md), and [privacy/security](docs/security.md) before continuing development.
