# Testing

Verified on Windows, Node 24.7.0, Chromium 160 and LiveKit Server 1.14.0 on 2026-12-11.

## Database/API

`npm test` currently runs 40 Vitest tests against a real PostgreSQL engine compiled to WebAssembly (PGlite), with minimal test Auth users/roles and a mocked auth-session lifecycle. It is not a cloud Supabase integration test.

Covered: display/character search, literal wildcard inputs, rename-resistant ID relationships, recipient-only acceptance, simultaneous crossed requests, blocking, private call consent, persistent guild membership, token hashing, expired/revoked links, nonmember/IDOR rejection, role escalation prevention, removed-member reentry, concurrent remove/join, temporary cleanup, active map-room reuse and expiry, voice session conflicts, RLS/schema grants, invalid API inputs, authentication/origin spoofing, and restricted signed LiveKit grants.

## Map Voice capture check

1. Open `http://127.0.0.1:5173`, select **Map**, and click **Share MapleStory window**.
2. Choose the MapleStory window in the browser picker. Keep the minimap/map title in the upper-left and the character HUD/name in the lower-left.
3. Open **Developer OCR diagnostics**. Confirm that the full frame, orange anchors, relative ROIs and native-resolution map/character crops are visible. Read the failure class and reason before changing code; do not treat a low generic confidence number as a diagnosis.
4. Leave the game on one map for at least 20 seconds. The map should remain `current`; a short crop/OCR failure should show `stale` without changing the room. Move or resize the minimap, then verify the anchor and ROI boxes move with it.
5. Change maps and verify that the new map remains `pending` until three consistent readings, then becomes `current`. A rejected/ambiguous name must not switch Map Voice.
6. Minimize or hide the game window and verify `unavailable`/`stale` diagnostics without disconnecting Friends, Party or Guild Voice. Restore the window and confirm recovery.
7. Enter World and Channel if you want separate rooms per channel. With **Switch Map Voice automatically** enabled and an authenticated API/LiveKit setup, only a confirmed map selects the matching Map Voice room.
8. To test room switching without OCR, open **Enter a map manually for testing**, enter `Henesys` and confirm. This uses the same room-switch path but marks the source as `Manual`.

Before interpreting any OCR result, use the diagnostics panel's **Save exact native PNG** links. The full-frame overlay and both crops must visibly contain the intended Maple UI: the map crop must include both region and map-name lines, and the character crop must include the bottom-HUD name beside LV/job/HP/MP/EXP. If a box is wrong, classify it as a localization failure and do not adjust OCR thresholds.

Screen capture and OCR are intentionally opt-in and stop when the shared track ends. UI scale, theme, animation and small text can lower confidence; manual correction is the fallback, not an OCR-based membership mutation.

## Repeatable OCR fixture check

`npm test -- tests/maple-ocr-dataset.test.ts` loads the 11 real fixtures in `tests/fixtures/maple-ocr/`, verifies their PNG integrity and repeats dictionary normalization to prove deterministic results. It does not inject fake OCR output and must not be reported as live recognition accuracy. Full-window accuracy and CPU/memory measurements require recording a real MapleStory capture through the browser diagnostics panel and exporting its evidence.

`npm test -- tests/localization-regression.test.ts` checks the native-coordinate localization contract separately from OCR, including a movable WORLD-button minimap anchor and the bottom HUD band. `tests/fixtures/maple-ocr/florina-live.png` and `florina-live-diagnostics.png` are the lossless full-window evidence pair; the current live title is `Florina Road / Lorang and Clang`.

`npm run ocr:fixture-benchmark` runs the real Tesseract worker over those native crops and prints raw text, OCR confidence, dictionary snap and similarity. This is a repeatable OCR baseline for the supplied crops; it is deliberately not presented as full-window gameplay accuracy.

## Browser and real local voice

```powershell
npx playwright install chromium
npm run test:e2e
```

This starts a test-only API at `127.0.0.1:3002` with PGlite and deterministic fixture identities, plus Vite at `127.0.0.1:5174`. The normal application does not accept fixture authentication. Without a local voice server, three scenarios run and the voice scenario is explicitly skipped.

To reproduce the verified full run, download the official Windows amd64 LiveKit 1.14.0 binary, verify its SHA256 against that release's `checksums.txt`, and run it bound to loopback:

```powershell
.\.local\livekit\livekit-server.exe --dev --bind 127.0.0.1 --node-ip 127.0.0.1
```

Then in another terminal:

```powershell
$env:TEST_LIVEKIT='1'
npm run test:e2e
```

Four scenarios pass:

1. Guest navigation, no horizontal overflow at 1440, 1024 and 390 widths, and Axe accessibility check.
2. Separate browser accounts: character-alias search, friend acceptance, one-click private call and recipient consent, mode switch disconnect, guild creation, direct friend invitation, saved membership after reload, link revocation and moderator role change; authenticated Axe check.
3. Party code/link (including same-tab hash navigation), joining, account removal and rejection of the old invitation.
4. Actual LiveKit audio between two Chromium clients with synthetic microphone devices. A Web Audio analyser measures nonzero received waveform samples. Remote playback advances, deafen/undeafen and local mute control volume, account blocking stays silent after leaving/rejoining, and server removal disconnects the member.

The test maintenance interval is one second; production uses ten seconds. Synthetic microphones prove transport and browser audio behavior, not human intelligibility, acoustic echo cancellation or real-headset quality. The local Windows LiveKit binary reports CPU capacity monitoring as unsupported; no server capacity conclusion is drawn.

Screenshots are written to `artifacts/` and failed-run traces to `test-results/`. Test users never seed production.

## Still required before launch

- Real Google OAuth sign-in, logout, expiration and redirect recovery against the chosen Supabase project.
- Apply and inspect the migration on staging; run Supabase advisors there. Local RLS tests do not substitute for hosted configuration checks.
- Two real people, real microphones/speakers, blocked users, provider reconnect and invalidated-token replay on staging.
- LAN/WAN/TURN, corporate firewall, device changes, minimized browser and sleep/wake.
- Backup/restore rehearsal, service restart and voice control-plane outage recovery, load/bandwidth/cost measurements.

No hosted deployment or real-device test is claimed.

## Form guidance applied

The Modern Web Guidance `forms` guide informed native labelled forms, search semantics, identifier inputs without autocorrection, submission feedback, and busy-state double-submit protection. The specific applied rule was: “disable the button after a valid submission is clicked to prevent double-posts.” Browser validation is UX only; the API independently validates and authorizes every command.
