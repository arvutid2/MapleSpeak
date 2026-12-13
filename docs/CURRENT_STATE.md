# Current state — 2026-12-13

## Direct local project captures and compact numeric titles

The actual 2560×1440 compact Line 1 <Area 1> capture exposed a semantic bug:
sparse OCR returned `Kerning City Subway :Line 1 <Area 1` with the closing `>`
omitted. The native semantic helper then changed the final bare 1 to Roman I,
preventing an exact dictionary match. Browser now checks literal structured
text for an exact dictionary match before native normalization. It never
invents a missing region separator/index or changes a numeral to guess a room;
native code/calibration remains unchanged. Live check: 37/37 observations were
Line 1 <Area 1> / MasterPaint, with the website current. The original failing
frame is pinned in the compact regression manifest.

Local Vite development now mirrors diagnostic samples into `.local/ocr-failures`
as separate lossless full-frame/map/name PNGs and metadata JSON. The existing
five-second failure gate, one-minute cooldown and distinct source-frame logic
are reused. Mirroring and automatic collection default on only when the exact
loopback Vite capability is present and the user has not opted out. Hosted
production stays default-off and never probes this route. Browser storage and
the project folder each retain at most five samples / 20 MB; expiry is pruned
on access/startup, and Delete clears both. Test Vite uses a separate
`.local/ocr-failures-e2e` directory.

The Vite-only handler validates socket/Host/Origin, fixed paths, JSON limits,
PNG payloads and IDs; rejects cross-origin writes and redirected directories;
deletes only its own recognized files and preserves unrelated files. It is not
part of the account/API/production server. Storage errors remain diagnostic
errors and do not gate map confirmation or voice. No cloud writes or additional
capture/recognition worker is introduced.

A real production-provider manual capture created four files in the actual
project folder and was read directly from disk. Automatic capture from a saved
real negative frame was tested end-to-end through the production Worker,
IndexedDB, loopback route and PNG files in the isolated e2e folder. Retention,
expiry, invalid paths/payloads, deletion and origin restrictions passed unit
tests. Saving frames does not invoke an autonomous agent; Codex reads this
local folder during subsequent debugging tasks.

## Subway single-line recognition and bounded local failure samples

The actual 2560×1440 compact Subway Ticketing Booth frame was fully localized,
and the map label already existed in the shared dictionary. Block OCR erased
the visible colon and read `Victoria Foad Subway Ticketing Booth`, so parsing
had no separate region. Browser now retries sparse single-line segmentation
for compact/text-only layouts when exact structured validation fails. It reads
`Victoria Road : Subway Ticketing Booth` from those actual pixels; there is no
new map-specific alias, invented separator or confidence reduction.

Live: 37/37 observations returned Subway Ticketing Booth / MasterPaint. A
separate 21-observation real-window run verified the manual diagnostic capture,
download and deletion controls; its POST list was empty. These measurements
are unchanged-map tests, not a new complete gameplay transition benchmark.
The original Kerning regression manifest also pins this real Subway frame.

Optional Browser failure capture defaults off. When enabled it waits for five
seconds of consecutive actual failed recognition frames, deduplicates reasons,
and rate limits automatic samples to one per minute. It does not react to a
background pause with no new source frames. Exact source frame/map/name crops
and the raw reading, geometry and rejection reason are kept in local IndexedDB.
Retention is five samples / 20 MB and seven days, pruned on access or the active
panel's cleanup. No screenshots are uploaded or downloaded automatically.
The explicit JSON export embeds the lossless PNGs and metadata; users can also
capture a good frame manually for comparison and delete all local samples.

Tests cover bounded storage, persistence/export/delete, default-off collection,
and opted-in automatic capture on an existing real negative frame through the
production recognition Worker. Storage-only fixtures do not establish OCR
accuracy. Capture/storage errors remain diagnostic errors and do not change
confirmed map/voice state. The live reproduction and export are saved locally
under `.local/browser-poc/subway-booth-diagnostics/`.

## Browser expanded map text and complete identity cells — 2026-12-13

The actual 2560×1440 expanded Kerning City failure was reproduced through
`getDisplayMedia` and independently saved through native WGC. Localization was
already correct (caption NCC 1.000); fixed 3× OCR enlargement returned
`Herning City` at .73–.76, below the existing fuzzy-quality gate. The source ROI
also extended into scenery. Browser now bounds the title using the native panel
edge algorithm, normalizes OCR scaling to the source UI scale, and retries the
original scale/native-grid reconstruction only if exact validation fails.
Dictionary entries, .750 anchor threshold and temporal confirmation are unchanged.
No per-map templates, names or spelling substitutions were added.

Browser character geometry now locates the full identity cell using the matched
HUD, orange level boxes, blue-gray fill and divider before HP. Job/name use
separate rows of that cell, and name ink touching its capture edges is rejected
as incomplete. On the real 1440p frame, name capture changed from
`650,1408 216×26` to `640,1404 262×32`. A name-sized calibration override is no
longer used by Browser Mode. Native-grid line segmentation/height normalization
also recovers `ProudGay`; it must pass the existing .85 recognition quality,
agree with the sparse OCR pass and all known bitmap glyphs. Account ownership
and user confirmation rules remain separate from this display label.

Measured live expanded Kerning City: 35/35 observations returned `Kerning City`
and `MasterPaint`, with the website showing both current. First processing was
471 ms; subsequent median 5.9 ms, P95 8.1 ms, maximum 9.5 ms. The second distinct
observation arrived 270 ms after the first. These are one unchanged live-map
sample, not a population-wide map-transition latency claim.

The 14-frame existing corpus now yields exact maps and characters on all 13
positive frames, with no accepted labels on its one negative frame, deterministic
over three repeats. This includes 768p/1440p, expanded/compact/text-only, Roman
suffixes, long map labels and the distinct `MasterPaint`/`ProudGay` HUDs. Separate
Kerning browser/WGC regression frames also pass recognition and actual frontend
confirmation. The stronger image tests require all positive labels, replacing
the previous 11-map/3-character PoC floor. This is a finite regression corpus;
arbitrary names, other UI themes/scales and every game map are not certified.

Commands: `TEST_BROWSER_IMAGES=1 npx playwright test tests/e2e/browser-images.spec.ts`;
`node scripts/inspect-browser-frame.mjs <frame.png> <local-output-dir>` exports
exact source/preprocessed crops only when explicitly invoked. Original helper
and standalone overlay SHA-256 hashes still match the pre-browser checkpoint.
Full captures remain local/ignored; pinned paths and hashes are in
`tests/fixtures/browser-detector/kerning-regression.json`.

## Background capture and voice feedback — 2026-12-13

Browser capture now feeds `MediaStreamTrackProcessor.readable` into the existing
recognition Worker. Frame processing no longer depends on the website video
compositor/rVFC. The worker keeps one reusable canvas, processes one frame at a
time and drops excess frames; no additional OCR engine or image logging is added.
A no-new-frame pause is explicitly stale (`capturePaused`), keeping the previous
display and existing room without accepting a new location. Ended capture and
fresh invalid OCR still follow the ordinary disconnect/validation paths.

The actual 2560×1440 MapleStory window was captured while the website tab was
truly hidden for 20 seconds, using raw CDP without Playwright focus emulation.
Readings advanced 2→104, consistently `Excavation Site II` / `MasterPaint`.
The same real-window check with fixture authentication and actual local LiveKit
advanced 10→112; Map Voice remained Connected at every five-second sample.
The controlled rVFC fallback check stalled at frame 3 while hidden, reproducing
the scheduling problem, but its explicit pause state retained the previous map.
See `.local/background-capture/after.json`, `voice.json`, `fallback.json` and
`scripts/verify-background-capture.mjs`. Earlier focus-emulated samples whose
visibility stayed visible are not counted as background verification.

Both overlays receive the shared voice-controller transition immediately.
The native Join voice button is beside the character name, shows Joining… and
prevents duplicate joins until the shared result arrives. Native/web button
presses depress by 1px. Mic/sound controls show red Muted or green Unmuted with
matching crossed/uncrossed icons. Success notices dismiss after four seconds;
actionable errors remain. The Map view no longer lists visited map rooms as
saved private rooms; Party/Guild membership and storage are unchanged.

The new browser UI test verifies notice timeout, absence of map-room history,
joining bridge state and actual RTC mic/deafen toggles. The existing real local
LiveKit four-mode test and real capture replay A→B→A passed. Running the latter
and four-mode tests back-to-back initially hit an old fixture account's voice
lease during cleanup; the isolated fresh-server rerun passed. Native visual
states under `.local/overlay-controls` are explicitly illustrative render tests,
not extra signed-in participants. Full exclusive-fullscreen, OS sleep/discard
and other browser engines remain outside this check.

## One map state for the website and overlay — 2026-12-13

The website's map card, Document PiP and native app overlay now render one
`useMapPresentation` result. Their separate retained-name/grace implementations
and the 80 ms bridge overwrite loop were removed. The app overlay applies complete
website snapshots (including null map/name and region), acknowledges the applied
state, and opens no native OCR socket or status poll when launched by Maple Voice.
It therefore cannot display a native map while the selected Browser provider is
still confirming another result. One bridge socket survives map/provider changes.

The demonstrated Browser delay was a second pixel-hash settling gate: actual live
compact captures returned the correct dictionary-exact `Excavation Site II` with
confidence .60, but changing hashes repeatedly reset confirmation. Browser state
now confirms the validated structured label over two distinct capture frames;
fuzzy output still requires three observations and the recognition validator is
unchanged. Hashes still control recognition caching. Voice routing continues to
consume evidence state, not the presentation grace.

Real 2560×1440 MapleStory capture → production Browser Worker → visible website
→ actual native overlay bridge passed. First website map took 1631–1897 ms from Start
(includes capture and worker startup); first valid reading to confirmation was
about 250 ms, and the overlay applied it 2–3 ms after the website DOM update. Seventeen
live observations kept `Excavation Site II / Victoria Road` and `MasterPaint`;
no detecting flashes followed confirmation. Switching the same page to Native
displayed the current live map in 65–80 ms. Explicit evidence and the repeatable
check are `.local/overlay-sync/result.json` and `scripts/verify-overlay-sync.mjs`.
These are unchanged-map measurements, not live A→B→A transition percentiles.

The updated presentation executable is built separately into
`.local/app-overlay/release/mapleocr-overlay.exe` (`npm run build:overlay`).
The launcher uses that artifact and restores/replaces old presentation processes.
Original checkpointed `external/mpl-ocr/target/release` helper/overlay binaries,
native capture/recognizer source and calibration remain intact. Running the
original executable still permits independent standalone evaluation. The new
overlay source also retains standalone mode when launched directly without
`MAPLE_VOICE_OVERLAY_APP_STATE=1`.

## Browser detection addition: experimental, Native preserved

**Live follow-up, 2026-12-13:** the game is now available. The actual 1366×768
window passed a ten-second Browser capture check: Excavation Site II and
MasterPaint were accepted in all 40 retained observations. Chrome source sizing,
OS-caption origin handling and a blank exported 1× WORLD template were corrected
only in Browser Mode. Native live readings still return the same map/name.
At 2560×1440 the browser receives native-size pixels and the name crop is
complete. A guarded PSM-13 pass now agrees with the bitmap matcher and confirms
MasterPaint; weak standalone text such as `mMasterFaint` remains rejected.
See [`browser-live-window-check.md`](browser-live-window-check.md) for exact
geometry, evidence and remaining limits. 95 unit/API tests, original image
regression, two new real-window fixtures and build pass. Earlier measurements
below describe the initial evaluation, before the game was started.

See [`browser-detection-poc.md`](browser-detection-poc.md) for the architecture,
checkpoint identities, native algorithm reuse, exact fixture comparisons and
verification boundaries. Native remains the default. Browser is an explicit
separate provider with local Screen Capture + native-derived WASM geometry,
bitmap OCR and Tesseract WASM fallback. It shares existing auth, identity, voice
and social systems; stopping Browser capture does not end Party Voice.

On 13 visible real saved frames Browser localized 13/13, accepted the exact map
11/13 and character 3/13; Native identical-image CLI accepted exact map 12/13 and
character 13/13. No incorrect Browser labels were accepted in this small corpus.
The live Screen Capture replay → account association → real local LiveKit test
passed, including A/B/A room changes. The latest real 2560×1440 live check
received 39 readings in 8 seconds; first complete result was 452 ms and included
MasterPaint. Browser remains experimental and is not public-default ready.

`npm run dev:browser` starts only API/web; choose Browser Detection explicitly
under Detection settings. `npm run dev` and Native's helper/overlay remain
available. No runtime image logging or frame upload was added.

## Scope and phase

Simplified Friends, Party, Guild and opt-in Map Voice capture implementation complete locally; integration configuration and staging verification remain. OCR is deliberately a local proposal signal, not an authority for membership.

## Implemented

The four-mode MVP session/lifecycle changes are documented in
[`voice-mvp-results.md`](voice-mvp-results.md), which supersedes older automatic
initial Map-join and generic 24-hour Party descriptions below. One shared
controller owns Map/Friends/Party/Guild transport; browsing tabs never switches
voice. Map initial joining is explicit; only active Map follows confirmed
location changes. Calls require acceptance and end both sides. A Party starts
its 60-second singleton deadline only after two concurrent real voice participants;
new creation has 30 minutes for invitations. Guild remains persistent.

The lifecycle migration is applied to configured PostgreSQL; all 12 domain
tables passed RLS checks. Latest automated checks: 82/82 unit/API tests, 11/11
native overlay tests, real local LiveKit four-mode/audio/identity browser tests
with fixture accounts, and an actual native-overlay Leave command. A new live
OCR identity rerun received empty helper values and was not counted as passed.
Two human players, production Google login and network interruption/foreground
gameplay remain final manual acceptance. See the report for the real Party timer
measurement and precise test boundaries.

### Current API startup and website overlay restore — 2026-12-12

The reported `Not found.` regression came from a stale API listener: PID 10204 had started at 18:22 through tsx without `watch`, before the character routes were added. Vite served newer source while the browser screenshot still showed the former Correct control. The map-room route existed in the old API, explaining why map switching succeeded alongside missing newer API calls. The old listener was replaced with the current API under file watching. Health now reports service/contract/build identity; the running fingerprint was checked against source (`64f1a8b0221365f1`, matched at verification).

Both `npm run dev` and `dev:all` now use `scripts/dev-api.mjs`: reuse a matching API, replace a demonstrably same-workspace outdated listener, refuse to terminate an unrelated port owner, and start tsx watch when absent. Full `npm run dev` was exercised with all four services present: API, Vite, native OCR and overlay were reused successfully, with no Vite-lock or unsettled-await exit. Frontend initialization rejects an incompatible API with an explicit restart instruction instead of continuing into generic missing-route errors.

Voice status now contains a visible Open overlay button. It calls a loopback-only, same-origin local action that restores the existing native window or starts the fixed workspace executable if absent. No Google login is required for this desktop action; hosted production does not expose a server-side desktop launcher. The restore reuses the native tray/WM_RESTORE implementation and does not change window design, OCR or voice behavior.

Verification: 62 unit/API tests pass; production build passes. Two browser tests pass, including the actual local 5173/3001 app, real native MapleStory reading, X-close of the running native overlay and restoration through the website with HTTP 200 and a visible window. The desktop test uses a guest browser and leaves the user's overlay state socket alone; it does not claim another Google sign-in. Evidence: `artifacts/overlay-open-browser.png`, `artifacts/overlay-restored-from-website.png`. Existing fullscreen-composition and accessibility limitations below remain separate.

### Active character display in voice — 2026-12-12

Public identity now requires a stable native HUD reading followed by one explicit confirmation for each new character/World pair. Returning saved pairs activate automatically after fresh recognition. `Your info → Active character → Confirm character` saves an association; `Rescan character` replaces the former arbitrary name correction. Nickname and typed-character profile editing are removed, and the old `profile.save` API is rejected. Voice APIs accept no character name overrides: the server resolves its own saved association. The account menu, social search/member lists, all voice-room types and the overlay use the same public identity; private Google/legacy nickname fields never enter that projection. Missing association uses `Player <account tag>` explicitly as a temporary identity. Account IDs remain the keys for auth, friends, membership, moderation, mute, volume and blocks.

Migration `20261212200000_confirmed_character_associations.sql` adds one normalized association table (the old alias array had no World or confirmation), account-owned active reference, observation nonce/revision and owner RLS. Existing tables are reused. Old typed aliases are not automatically treated as confirmations. Duplicate claims are saved separately and disclosed as conflicts; no exclusive or Nexon-verified ownership is asserted. An established name survives transient OCR loss with an unavailable/pending label, but a new session or stable unknown character cannot inherit an old active identity. Distinct captured frames are required by the existing two-reading character gate. Identical cached frames cannot refresh the server's 45-second live freshness indefinitely. Native map localization/OCR/fast switching are unchanged.

Real WGC regression `external/mpl-ocr/fixtures/local/proudgay-20261212/0001_full.png` reproduced `ProudGav`. The 129×21 crop at `(650,1408)` ended before the visible y-descender at row 1429. The corrected crop preserves its origin, extends to the end of the HUD name cell and includes the full font line: 216×26. No spelling substitution or expected-name lookup is used. The existing WinOCR engine reads `ProudGay` from that exact frame, 5/5 repeats, and from five distinct live WGC frames. Saved 1366×768 and 2560×1440 MasterPaint captures each passed 5/5. Run `external/mpl-ocr/scripts/verify-character-descenders.ps1`; real local capture files and calibration profiles are required, with no synthetic fallback. These are development regressions, not a held-out accuracy estimate.

`TEST_LIVEKIT=1 TEST_NATIVE=1 OVERLAY_TEST_BRIDGE_PORT=18770 npx playwright test tests/e2e/active-character.spec.ts` passed with a real initial WGC reading of ProudGay, explicit character confirmation, two fixture-authenticated browser accounts, real local LiveKit and the native overlay. Subsequent character switches are explicitly controlled protocol fixtures, not a live game logout/login claim. The same audio track and single join survived switches; local mute, 40% individual volume and account blocks stayed attached to the same participant. Saved associations restored after reload without another confirmation; duplicate claims displayed a warning. A 24-character test name ellipsized inside the native overlay without displacing controls. Images: `artifacts/character-associated-native.png`, `artifacts/character-associated-overlay.png`, `artifacts/character-associated-overlay-long.png`. Overlay images use PrintWindow native rendering; desktop composition over exclusive fullscreen remains unverified.

Verification: 60/60 unit/API tests; 9/9 native overlay tests; release overlay build and production web build passed. Existing Party invitation/removal browser test and actual LiveKit audio/mute/deafen/removal browser test passed. Friends/Guild browser functional steps passed through moderation, but the final existing Axe assertion fails on unchanged green-button contrast (#23885c on white, 4.42 vs 4.5). No unrelated color redesign was made. Both migrations are applied to configured PostgreSQL. `npx tsx --env-file-if-exists=.env scripts/check-character-security.ts` additionally verified actual PostgreSQL owner policies, direct browser denial and an RLS-rejected cross-account insert; temporary grants rolled back. New Google OAuth sign-in and a physical in-game character logout/login cycle have not been performed for this change. See `docs/character-identity.md` for the file list and exact test boundaries.

Typed React/Node monorepo; Google OAuth integration; account-ID-based friendships, optional character search aliases, requests, calls, blocks; temporary private parties; persistent guild memberships; links/codes/direct invitations, expiry and revocation; owner/moderator/member permissions; member exclusion; actual audio-only LiveKit integration, muted joins, deafen, volume/local mute, block-after-reconnect, one active room/session, actual speaking/connection state; cleanup and voice-reconciliation worker; schema migration/RLS; setup and deployment documentation.

The website uses one top navigation and a location-first Map Voice view. Both World and Channel have Change buttons, opening required dropdowns for Windia/Zenith and CH 1–40 inclusive. Drafts apply together; automatic map-room selection waits for a valid world/channel. Desktop browser checks at 1440 and 1366 pixels verify both lists, draft semantics, navigation and native map display. The overlay follows the supplied mockup with audio icons beside the map and no separate bottom toolbar. Its base 480×268 card grows by 44 pixels per row beyond two, up to 480×444; minimized is 480×48. Minus leaves the compact bar, X closes the window to the notification area, and the leaf icon or npm run overlay restores it. Explicit participant fixtures only demonstrate UI layout.

Confirmed map readings reuse a shared `mapKey` (world/map/channel when supplied), so authenticated users who confirm the same map and channel are placed in the same Map Voice room. The room-key utility retains backwards compatibility with `5`, `CH 5`, `Channel 5` and legacy empty fallback values. The user-facing selectors now require Windia/Zenith and CH 1–40 before automatic joining. When the client joins a map room, newly subscribed remote audio ramps from silence to the configured effective volume over 300 ms. Party, guild and direct-call joins keep their existing immediate-audio behavior. This fade is implemented in the browser voice engine and still respects master volume, per-person volume/mute, blocks and deafen.

Map Voice now prefers the independent native `mpl-ocr` helper over the old browser OCR path. The frontend connects to the loopback WebSocket, subscribes to `map_name` and `character_name`, and maps native readings into explicit current/pending/stale/unavailable states. Native map readings can confirm a map, and the corrected bottom-HUD ROI now confirms `MasterPaint` after two consistent native readings. If the helper is unavailable, the UI shows an actionable error and manual controls instead of silently confirming browser OCR. Automatic room selection is still gated on a confirmed map; stale or uncertain OCR cannot switch or disconnect Voice. No video frames or OCR-detected names are written to the server.

The Map Voice panel now has an opt-in developer test-tone toggle. After the browser receives a confirmed map transition, it plays a short local Web Audio tone (first confirmed map higher, subsequent map changes lower); the tone is never published to LiveKit and is not used for room selection. This makes Rocky Road II entry/exit easy to correlate with the room/participant state during a two-client test.

In development builds, a connected map room also exposes `Broadcast test voice`. It publishes a looping synthetic speech-like audio track as the current authenticated browser participant, so a second client can verify real LiveKit subscription/hearing without a physical microphone. It is not shown in production builds and is stopped automatically when leaving the room.

For one-computer testing, `npm run voice:map-bot -- --map "Rocky Road II" --channel 5` runs a separate local Node RTC bot. It waits for a recent exact matching database map/channel room, joins LiveKit as `Map Voice test bot`, and publishes the same synthetic speech-like track until Ctrl+C. The API reconciliation bypass for this `map-test-bot-*` identity is development-only; production account-ID enforcement is unchanged.

The native helper now explicitly reports `expanded`, `compact`, `hidden` or `unknown` minimap layout. Expanded mode continues to use the `MINI MAP` caption; compact mode uses the full-client `WORLD` button anchor and a separate dark-text title ROI. Anchor loss publishes a stale/hidden map state and suppresses OCR from the old geometry, while a changed anchor or mode invalidates only the minimap geometry and re-calibrates without restarting the helper. Compact geometry is now measured from the real header border: the captured short-title panel was 624×40 at WORLD `(544,6)`, while the longer Thicket title panel was 646×40 at WORLD `(566,6)`. The old fixed offset would have produced `x=-7` for the short title and was the confirmed cause of the reported rejection. Diagnostics now expose anchor candidates, panel bounds, score, verification state, search timestamp, scanned candidate count, rejection reasons, search duration and current map ROI.

Character-name probing is also resilient to a partially rendered first WGC frame. A hash-only cache could otherwise pin a truncated value such as `sterPain` while the same verified HUD crop already contained `MasterPaint`. The helper now bypasses the per-ROI caches for a small `character_name` probe every 500 ms; map and other HUD ROIs retain their fast cache paths. On the live 2560×1440 window, the rebuilt helper's `/v1/read/character_name` returned `MasterPaint` at frame 2690 after the previous server had remained on frame 2 / `sterPain`.

Compact/text-only minimap recovery now merges same-scale anchor profiles. The real 2560×1440 Free Market capture showed `Hidden Street : Free Market <7>` and a perfect `WORLD` match at `(444,6)`, but the live `scale-1.875` profile had been learned while expanded and contained no WORLD images; runtime therefore incorrectly reported `hidden` while offline OCR still succeeded. Missing anchors are now supplemented from the same-scale legacy set, yielding `compact`, ROI `(15,4,421,32)`, and the structured `Hidden Street / Free Market` reading without lowering the `0.750` threshold.

Resolution handling now keeps native anchor templates per physical UI scale. The previous single 1.875-scale template set was bilinearly reduced for a 1.0-scale client, which blurred thin `MINI MAP`, `WORLD` and `LV.` glyphs before matching; this is why the 2560×1440 path passed while the reported 1366×768 path fell below 0.75 and the character ROI could fall onto the job line. The helper now stores scale-qualified sets under `anchors/scale-1.875`, `anchors/scale-1.000`, etc., learns a new set from the first real frame at an unseen scale without overwriting the existing set, and only reuses a legacy set when its measured scale matches. The NCC threshold remains 0.75 and the existing asynchronous recovery/fast ROI path is unchanged.

Windowed/fullscreen capture geometry is now measured rather than assumed. WGC can expose either the client surface or the complete DWM frame; the helper selects `(0,0)` when the source texture already equals the client size and applies the DWM client offset only when the source dimensions equal the frame dimensions. `/v1/status` and dataset sidecars now expose source size, client size, client origin, frame bounds, DPI, monitor coverage and the chosen origin. This directly covers the reported same-resolution fullscreen-versus-windowed failure without lowering anchor thresholds or reusing an unverified template.

The saved real 1366x768 WGC frame proves the remaining failure was scale-profile data, not a second origin error. Its source is `1368x800`, client is `1366x768`, and selected client origin is `(1,31)`. The legacy `scale-1.000/minimap_caption.png` differs from the native `(6,7,46,11)` crop (grayscale MAE `52.66`, correlation `0.1016`, approximately `62.8%` exact pixels), while the native `scale-1.000-windowed` profile matches at `1.0000004` with the unchanged `0.750` threshold. The old character crop `(347,751,69,11)` clipped the right side of the name; the measured job-relative crop `(362,751,101,11)` plus the scale-1 glyph mode reads `MasterPaint` and keeps `Assassin` in the separate job ROI.

The latest live failure had a different, measured cause: the stored `minimap_caption.png` and the native crop at `(11,13,86,21)` were byte-identical (`1806/1806` pixels), but the coarse pyramid selected a false `(899,838)` candidate at score `0.422`. A correctness-only exact fallback now runs for minimap anchors when the coarse score is below `0.750`; it finds `(11,13)` at `0.9999995` without changing the threshold. Cached anchors are verified in a small local window during normal scouts; full-client recovery is only entered after anchor loss or at the hidden retry cadence, so the multi-million-position search is not repeated for every scout.

The website map rejection was separate from localization: native `Victoria Road / Excavation Site III` was flattened into text, but the browser's 423-label list did not contain `Excavation Site III`; the old pipeline then passed the missing dictionary candidate into `unavailable` while displaying the native default confidence `0.50` as if it were OCR quality. Native acceptance now consumes the structured `{region,name}` value, uses the measured Maple dictionary for exact/fuzzy canonicalization, and records the full value/engine/frame/timestamps/reason in diagnostics. Exact dictionary matches can confirm from one distinct native observation; fuzzy matches and well-formed uncatalogued numbered/variant names (for example `Remains I`) require three distinct observations. Duplicate cached snapshots and out-of-order events cannot advance map stability. Hidden minimap readings clear the current map safely, and a later valid observation can recover it.

The single-line minimap title-bar variant is now localized as `TEXT_ONLY` even when title glyphs create holes in the light header strip. Its panel and map ROI are derived from the native header (`270×20` panel and `199×16` title crop in the real 1366×768 fixture), while `WORLD` and caption anchors remain independent. The lossless `live-text-only-20261212/0001_full.png` fixture replays as `Victoria Road : Excavation Site III` with `MasterPaint`.

The real 2560×1440 Kerning City Subway fixture exposed a separate OCR failure: the native crop visibly contained `Line 1 <Area 3>`, but Windows OCR's white-key pass returned only `Line 1 <Area`. Because the browser dictionary correctly treats that as ambiguous, the website stayed unavailable. The map pipeline now runs a narrowly gated raw-pixel recovery probe only when an angle-bracket/`<Area` suffix is visibly truncated. On the lossless fixture it returns `Line 1 <Area 33`; the existing dictionary canonicalizes that measured OCR artifact to `Line 1 <Area 3>`. Ordinary maps keep the single-pass fast path and incomplete suffixes remain rejected.

The map dictionary now preserves multi-digit numeric suffixes during OCR normalization. This fixes `Free Market <11>` being rewritten as Roman `II` and then rejected as ambiguous; the other Free Market room labels continue to use exact dictionary matches. If compact OCR clips the angle-bracket suffix completely, a structured native `{region,name}` reading may expose the validated unsuffixed variant family (`Free Market`) without guessing a room number; explicit numeric glyph noise such as `e-7>` is canonicalized to the exact `<7>` entry and does not wait on duplicate cache snapshots.

A real WGC capture from `Hidden Street / Free Market <7>` exposed a separate anchor bug: the NCC numerator was not subtracting the candidate window mean, so a false caption candidate could report the impossible score `2.193` and hide the real `(11,13)` anchor. NCC is now properly normalized and the same frame matches `(11,13)` at `0.99999994`; its native OCR crop reads `Hidden Street / Free Market e-7>`, which the frontend canonicalizes to `Free Market <7>`.

A separate Windows native overlay now consumes the same `mpl-ocr` loopback WebSocket and `/v1/status` endpoint, and connects to the Maple Voice browser through a loopback-only `ws://127.0.0.1:8770/v1/overlay` bridge. It never captures MapleStory or runs OCR itself. The frameless topmost window is a regular GDI popup (the reliable rendering path on this DWM setup), non-activating, and click-through outside visible controls; it reconnects with backoff and displays the actual browser map/region/world/channel, character, active LiveKit room and participant controls. The compact user card no longer shows OCR/recognition/transition diagnostics; developer diagnostics are opt-in with `MAPLE_OCR_OVERLAY_DIAGNOSTICS=1`. It remains visible in ordinary desktop screenshots by default; `MAPLE_OCR_OVERLAY_EXCLUDE_FROM_CAPTURE=1` opts into `WDA_EXCLUDEFROMCAPTURE` for full-monitor capture setups. The minimized bar is the default and stays visible with current map, mic state and participant count; the header plus/minus and close controls are mouse-only. Minus collapses to the visible 480×48 bar. X closes the window while retaining the Maple Voice notification-area icon; clicking that icon restores the expanded card. The launcher also restores a hidden existing window. Map/Friends/Party/Guild tabs and explicit Join/Call, mute, volume and block actions route back to the existing website and LiveKit authority. No global keyboard hooks or shortcuts are registered. Position and minimized-state preference persist under `%LOCALAPPDATA%\mapleocr\overlay.toml` (the legacy opacity field is retained for compatibility), and the launcher reuses an existing overlay process instead of creating duplicates.

Normal runtime capture is memory-only: native WGC frames and browser diagnostic `toDataURL()` crops are not written to disk. PNGs are created only by explicit developer actions (`capture-dataset`, calibration/offline dumps, or the diagnostics save links); the overlay's optional export is a small JSON transition log, not a frame archive. `npm run dev` now starts the overlay together with API, Vite and the native helper; `npm run dev:all` remains equivalent.

Map-change latency instrumentation now reports native OCR time, native capture→publish time, frontend receipt/confirmation latency, observation count, capture dispatch totals and per-ROI recognition totals. The confirmed live bottleneck was recovery scheduling, not OCR or WebSocket delivery: the old single-thread full-client search measured 1.6–2.7 s over roughly 1.8–4.4 million candidates and previously blocked the capture loop. Focused recovery now searches only the previous minimap anchor family, uses a stride-2 exact proposal with pixel-exact refinement, and evaluates rows in parallel; the current live compact calibration/recovery measured 338 ms over 1,759,178 diagnostic positions. Recovery remains detached from the capture worker while cached ROI recognition continues. Same-value map readings are broadcast only when their native frame advances, so fuzzy dictionary matches can receive independent observations without counting duplicate snapshots.

## Verified

- 20 PostgreSQL-backed service/API tests passed.
- Four multi-browser E2E scenarios passed with local LiveKit 1.14.0 and synthetic microphones, including nonzero received audio samples and server-enforced removal.
- Guest and authenticated Axe scans: zero violations.
- Desktop 1440, narrow desktop 1024, and 390-width fallback screenshots inspected; no horizontal overflow.
- Independent visual finish review: ship after correcting the current-user microphone icon to reflect the actual muted state. A focused LiveKit browser rerun verified both icon states.
- TypeScript check and production build passed. Dependencies are exact-version pinned with a lockfile.
- The real fixture manifest/test passes for the upstream Minerva crops plus lossless 2560×1440 expanded and compact MapleStory captures. Localization is tested independently of OCR: expanded mode uses the `MINI MAP` caption, compact mode uses the `WORLD` anchor, both are cropped at native pixels, and the LV/job/HP/MP/EXP HUD anchors the character crop. On the live compact window, the corrected native crop contains the complete `MasterPaint` name and the website confirms it after repeated readings.
- No connected Supabase projects were changed and no paid resources or pushes were created. Native checkpoint commits are `c8aafa6` (diagnostics) and `70eeb97` (panel-derived compact geometry).
- The running helper is `E:\Maplespeak\external\mpl-ocr\target\release\mapleocr.exe` (SHA-256 `18349532192E3D89808F94459DD71F403210C1EAA5C9D1D619AD92493F55A093`), launched with `serve map_name character_name --title MapleStory --allow-origin http://127.0.0.1:5173`. Its 1366×768 WGC text-only fixtures report client-relative headers `(0,0,310,20)` and `(0,0,270,20)`, title ROIs `(3,1,239,16)` and `(3,1,199,16)`, structured map readings, and `MasterPaint`. The expanded 1366 fixtures still replay with the native `scale-1.000-windowed` profile and `MasterPaint`.

## Unverified

Real Google OAuth, hosted Supabase grants/advisors, production LiveKit/TURN/TLS, human real-device conversations, Windows foreground-game/sleep/wake scenarios, WAN reconnects, Docker deployment, capacity, backups and cost target.

## Known failures and limits

Compact-mode coverage is now implemented and exercised on a real 2560×1440 capture; the full expanded↔compact transition and relocation matrix is still an explicit test item rather than a claimed pass.

No unresolved failures in the executed automated suites. The local Windows LiveKit binary warns that CPU capacity monitoring is unsupported. Voice revocation is asynchronous and control-plane dependent; existing-token replay is not a hard instantaneous-revocation guarantee. The local ignored `.env` now contains only the supplied Supabase URL and publishable key; the private `DATABASE_URL`, Google provider dashboard setup and real OAuth round-trip remain outstanding. The native helper was verified on the live 2560×1440 borderless window after a real minimap close/reopen and relocation to a new position; a complete four-corner drag matrix, real A→B→A transition and resizable-window matrix remain unmeasured. Manual correction remains available. See `known-limitations.md` for exact behavior.

## OCR comparison and evidence boundary

The implementation follows the inspected Maple-specific designs rather than a generic full-screen threshold: `mpl-ocr`'s caption-relative layout, UI-scale calibration, dirty/settle concept and panel crop; the EXP tracker's local map dictionary, Roman-normalization and Levenshtein matching; Minerva's orange WORLD anchor, whole-client scout followed by lock-on, open/collapsed minimap handling and last-known value; and the overlay's stale/manual correction behavior. Native capture backends were not copied into the browser. The 423 map labels are retained as a local validation dataset with the upstream MeowDB attribution; the inspected code repositories were treated as MIT-licensed references where their licenses state MIT.

Measured locally so far:

| Check | Result |
| --- | --- |
| TypeScript/build | pass |
| Real fixture loading | 11/11 PNG fixtures, deterministic |
| Earlier live heuristic baseline | 0/1 exact map and 0/1 exact character on the captured frame; raw outputs were garbage (`rir mar`/`mir mAF`, `ve`) |
| Native-crop Tesseract baseline (`npm run ocr:fixture-benchmark`) | 0/4 exact map snaps and 0/4 exact character reads without anchor-relative panel preprocessing |
| Full-window minimap localization | 1/1 lossless 2560×1440 capture; native frame, WORLD anchor, minimap frame and two-line title crop aligned |
| Full-window character localization | 1/1 lossless 2560×1440 capture; bottom HUD crop visibly contains `MasterPaint` |
| Expanded offline native recognition | `calibrate/screen.png`: `Victoria Road / Right Around Lith Harbor` and `MasterPaint`; both ROIs matched at native 2560×1440 coordinates |
| Previously failing live frame replay | `live-failure-20261211/0001_full.png` now localizes `(11,13,86,21)` at `0.9999995` and reads `Victoria Road / Excavation Site III` plus `MasterPaint` |
| Compact offline native recognition | `compact-20261211/0001_full.png` with compact fixture layout: `Victoria Road : Thicket Around the Beach I` parsed to region/name and `MasterPaint`; `WORLD` matched at `(566,6)` |
| Compact search diagnostics | Real compact fixture: both WORLD templates matched at `(566,6)` with score `~1.000`; `879,589` candidate positions per template in the 2× pyramid/refinement path |
| Compact panel-size regression | Real captures measured 624×40 (`Perion Department Store`) and 646×40 (`Thicket Around the Beach I`); dynamic title ROIs stay inside their detected panels |
| Text-only shop regression | Real 1366×768 WGC capture: header `(0,0,310,20)`, title ROI `(3,1,239,16)`, `Victoria Road / Perion Department Store`, `MasterPaint`; no reliable WORLD template required |
| Live/offline search timing | Current real window: compact calibration/recovery `338.1 ms` (1,759,178 stride-2/refinement positions); subsequent cached-anchor verification stays local and does not repeat that scan; compact fixture full-client search + recognition `0.39 s`; live compact relocation timing still needs a manual move event |
| Independent native `mpl-ocr` map accuracy | 5/5 exact `Lith Harbor`; unchanged for 10-second watch |
| Independent native `mpl-ocr` character accuracy | `MasterPaint` returned from the corrected ROI; Maple Voice confirmed it after 2 consistent readings |
| Native helper WebSocket adapter | browser shows Native/Connected, raw readings, accepted map and `MasterPaint`, disconnect error and reconnection |
| Native minimap revalidation | compact live capture: `WORLD` matched at `(566,6)`; map recovered as `Victoria Road / Thicket Around the Beach I`; helper status reports `compact` |
| Compact moved live observation | `WORLD` matched at `(1760,616)` in a real compact window; map `Victoria Road / Lith Harbor`, character `MasterPaint`; operator did not time the move |
| Character verification | live browser/native helper shows `MasterPaint`, `Confirmed`; raw native crop remains separately visible |
| Native overlay release build | `cargo build -p mapleocr-overlay --release --locked` passes; the `480×48` mouse-draggable bar expands to a content-sized `480×268`–`480×444` Map/Friends/Party/Guild panel and bridges browser/LiveKit state over loopback `127.0.0.1:8770`; developer diagnostics are opt-in via `MAPLE_OCR_OVERLAY_DIAGNOSTICS=1`, and capture exclusion remains opt-in |
| Kerning Subway suffix regression | Real `2560×1440` WGC fixture `live-kerning-subway-20261212-b/0001_full.png`: verified anchor `0.9999995`, production recognizer raw `Kerning City Subway\nLine 1 <Area 33>`, frontend dictionary canonicalization `Line 1 <Area 3>`; the original keyed pass alone returned the incomplete `Line 1 <Area` |
| Resolution-specific templates | 2560×1440 / UI scale 1.875 fixture and 1366×768 / UI scale 1.000 real WGC fixture both replay successfully; the 1366 mode uses the native `scale-1.000-windowed` profile |
| Capture geometry diagnostics | Real 1366×768 WGC: source/client `1368×800`/`1366×768`, client origin `(1164,127)`, frame `[1163,96,2531,896]`, chosen origin `(1,31)`, DPI 96; the 2560 fixture remains correct at origin `(0,0)` |
| Compact/expanded transition matrix | explicit runtime state machine, panel-boundary diagnostics and relocation diagnostics implemented; live expanded→compact→expanded and four-corner compact drag matrix still require a foreground gameplay session |
| Native helper performance | map ~3.09 ms/read, character ~6.15 ms/read; ~1.25% of one CPU core in 10-second watch |
| Live native stage sample | map OCR 3.21 ms; cache-backed fresh map probes every ~153 ms; WebSocket snapshot delivery 6–7 ms; recovery search 1.63 s (detached from capture hot path) |
| Map-change latency target | A real foreground A→B→A transition was not performed in this run; median/P95/max and missed/incorrect transition counts remain unmeasured. |
| CPU/memory in browser capture | not measured; helper path avoids browser full-screen OCR |

The real 1366×768 windowed frame is now a permanent regression fixture and passes the exact native-profile replay. Its pixels show `Victoria Road / Rocky Road III`, not the original sidecar label `East Rocky Mountain I`; that expected map frame was not preserved and remains unverified. A separate real shop capture now exercises the `TEXT_ONLY` state: the header is detected structurally at the client origin without relying on the WORLD template, and the map ROI is derived before the minimize/plus/WORLD controls. Expanded→compact→expanded, four-corner compact relocation, close/reopen and A→B→A still require timed foreground gameplay measurements.

The saved frame's map crop is localized correctly. At UI scale 1.0 Windows OCR returns `Rocky Road Ill` for the visible `Rocky Road III`; the native semantic layer canonicalizes that terminal OCR glyph variant to the structured name `Rocky Road III` without hardcoding a map. The frontend dictionary accepts the exact structured result and still rejects an incomplete `Rocky Road` reading. Map-specific preprocessing is limited to a 2× map-title crop upscale; character and high-resolution paths remain unchanged.

## Localization evidence

The lossless capture is `tests/fixtures/maple-ocr/florina-live.png`. The corrected diagnostic overlay is `tests/fixtures/maple-ocr/florina-live-diagnostics.png`; its red box contains the complete two-line minimap title and its lime box contains the bottom-HUD `MasterPaint` text. Native crops are saved as `florina-map-crop.png`, `florina-character-crop.png`, `external/mpl-ocr/fixtures/local/compact-20261211/0001_compact_map.png` and `0001_compact_character.png`. These are visual localization checks, not mocked OCR output.

## Exact next steps

1. Select/create the dedicated Maple Voice Supabase project and configure Google OAuth and allowed origins.
2. Put its publishable URL/key and private PostgreSQL connection into `.env`; apply the supplied migration and run hosted advisors.
3. Configure LiveKit credentials and WSS endpoint; verify permissions/removal behavior on that actual provider.
4. Run two real Google-authenticated clients with physical microphones through friendship, invite, guild persistence, block, reconnect, removal and Map Voice window/OCR flows.
5. Package the pinned `mapleocr.exe` helper and its local layout override for Windows users; validate TLS/TURN/network failures, restore a backup, measure load/cost, and then choose a deployment. Do not add continuous OCR social synchronization.
