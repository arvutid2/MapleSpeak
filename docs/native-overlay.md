# Native Maple Voice overlay

`mapleocr-overlay.exe` is a small Windows companion for the existing native
`mpl-ocr` helper. It does not capture the desktop and it does not contain a
second OCR implementation. It subscribes to the helper's loopback WebSocket at
`ws://127.0.0.1:8765/v1/stream` and polls `/v1/status` for diagnostics.
When the Maple Voice web app is open it also connects to the overlay's
loopback bridge at `ws://127.0.0.1:8770/v1/overlay`. That bridge carries the
existing browser LiveKit/Friends/Party/Guild state to the native window and
returns mouse actions to the browser; it does not contain a second voice or
OCR implementation.

## Run

Build the executable once on a development machine:

```powershell
cargo build --release -p mapleocr-overlay --manifest-path external/mpl-ocr/Cargo.toml
```

End users only need the resulting
`external/mpl-ocr/target/release/mapleocr-overlay.exe` and the packaged
`mapleocr.exe`. From the repository, run:

```powershell
npm run dev                 # API, web app, native OCR helper and overlay
npm run overlay             # overlay only, when the other services are already running
```

`npm run dev` and `npm run dev:all` both start API, Vite, the helper and the
overlay together. Use `npm run overlay` only when those services are already
running and you want to launch/relaunch the overlay separately.

The launchers check the executable timestamp. If a previous helper or overlay
process is still running from an older build, the next one-command start
restarts only that stale native process; an up-to-date process is reused. This
prevents the overlay and website from silently using different native builds.

If the helper executable is installed elsewhere, set `MAPLE_OCR_EXE` for the
helper launcher and `MAPLE_OCR_OVERLAY_EXE` for the overlay launcher.

## Controls

- All controls are mouse-only. No global keyboard hooks or shortcuts are
  registered, so MapleStory input is never intercepted.
- Drag the top strip directly with the left mouse button; the position is
  saved automatically.
- The `—`/`+` header button switches between the expanded panel and the small
  visible bar. Minimize is a presentation mode, not a hidden window; the bar
  continues to show the current map and participant count.
- The `×` button closes the overlay window. Click the Maple Voice leaf icon
  in the Windows notification area to restore it. OCR and Voice keep running.
  Running `npm run overlay` also restores an already-running hidden window.
- In the expanded panel, Map/Friends/Party/Guild tabs and the mic/deafen,
  Join, call, mute, volume and block controls send explicit commands to
  the existing website and LiveKit state.
- Developer diagnostics remain opt-in with
  `MAPLE_OCR_OVERLAY_DIAGNOSTICS=1`; the diagnostics strip itself is mouse
  clickable and is never enabled for normal users.

Position, minimized state and the last diagnostics preference are persisted in
`%LOCALAPPDATA%\mapleocr\overlay.toml` (the legacy opacity field is retained
for config compatibility). A stored position is clamped to the current
Windows work area so a resolution change cannot strand the bar underneath the
taskbar.

The blue-framed companion is 480 pixels wide. Its normal height starts at
268 pixels and adds one aligned 44-pixel row per participant beyond two
(up to six visible rows); the compact bar is 480×48. Each update is composed
in an off-screen buffer before display. Audio actions dim while disconnected.
Per-person sliders receive the same local volume value used by the website.

Explicit UI checks: `node scripts/verify-companion-ui.mjs` captures the web
at desktop widths 1440 and 1366 and checks World/Channel dropdowns and Apply against the
running local services. Native illustrative participant captures use
`node scripts/verify-overlay-layout.mjs` with an isolated overlay launched
with `MAPLE_OCR_OVERLAY_BRIDGE_PORT=18770`; the normal bridge stays on 8770.
These fixtures prove rendering and controls, not actual participant audio.

The overlay window is frameless, topmost, non-activating and click-through
outside its visible controls. Tabs and voice actions accept mouse input while
the remaining card area passes normal game clicks through. The MapleStory
helper remains the only capture target; the overlay never injects into or hooks the game. Desktop
capture exclusion is opt-in with
`MAPLE_OCR_OVERLAY_EXCLUDE_FROM_CAPTURE=1`; the default keeps the overlay
visible in screen-share and diagnostic screenshots.

## Displayed state

The minimized view shows the current confirmed map (or a neutral
`Detecting…`/`Map unavailable` state), microphone state and the actual
LiveKit participant count. The expanded view shows map/region/world/channel,
mic/deafen state, the active room and the four quick-action tabs. It does not
show redundant OCR, recognition or last-transition fields. Developer
diagnostics remain available only with `MAPLE_OCR_OVERLAY_DIAGNOSTICS=1`; then
the optional diagnostics panel shows anchor verification/score, source and
client capture sizes, template scale/profile, native OCR timing,
capture-to-publish timing, raw map text and retained state transitions.

Map changes are confirmed only after three distinct native frame readings in
the overlay; the latest pending native title is displayed immediately while
that gate completes. Hidden/empty readings clear the current map and never
trigger a room switch. A helper disconnect keeps the last map visible as stale
until reconnection, matching the website state contract.
The overlay is a connected quick-control client. The website remains the
authority for authentication, map acceptance, room tokens and LiveKit state;
opening a tab never changes the active room. Only an explicit Join/Call/Leave
action changes Voice, while confirmed map auto-joining continues through the
existing website path.

The overlay uses the same checked-in map-name dictionary as the web validator.
It canonicalizes safe OCR typos (for example `Perion Streer Corner` becomes
`Perion Street Corner`) and rejects ambiguous or malformed titles instead of
showing a different confirmed map. `npm run dev`/`npm run dev:all` refresh the
runtime dictionary before starting the native clients.

## Limitations

The overlay has been compile-tested against the current Windows 11 SDK and
uses the native helper protocol plus the loopback browser bridge. Automated
tests cover map canonicalization, bridge state compilation, the web build and
the native release build. A foreground real-game visual matrix covering all
four minimap corners, exclusive fullscreen, borderless capture, real
participant audio and helper restart must still be performed on the target
machine. Protected or exclusive fullscreen capture behavior depends on
Windows Graphics Capture and is not bypassed by this overlay. If the helper
or browser bridge is not running, the native window reconnects with backoff
and displays an unavailable/stale state instead of fabricating OCR values.
