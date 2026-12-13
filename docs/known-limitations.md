# Known limitations

## Local failure samples

In hosted production, collection is opt-in and Browser Mode only. Samples are stored in that browser
profile's IndexedDB, not on the Maple Voice server; clearing browser site data
removes them. Storage restrictions/quota can prevent capture, with an explicit
diagnostic error. At most five samples / 20 MB are retained; seven-day expiry is
enforced on the next access/cleanup, not by a service running after the browser
closes. Samples include the selected game frame and may include in-game chat.
Export is manual and embeds PNGs in JSON; screenshots are never uploaded
automatically. Native helper capture behavior is unchanged.

Local Vite development additionally exposes a loopback-only project mirror at
`.local/ocr-failures` (default on unless disabled). This makes samples readable
by Codex without a manual report transfer. Browser cache and disk each have
their own five-sample / 20 MB cap; data is duplicated within these finite caps.
The filesystem endpoint does not exist in production. Only the exact
127.0.0.1 origin/Host is accepted, so other local hostnames must use the documented
127.0.0.1 address. The local page/server must be running; Codex does not
automatically start a new task or change code whenever a frame is saved.

Compact Line 1 <Area 1> now passes its original real failing frame and a 37-frame
live run. The bug was native Roman normalization of a missing closing bracket,
not an absent dictionary label. Browser preserves exact literal numeric labels
before reusing the normalizer. Native implementation is unchanged.

Subway Ticketing Booth's newly pinned compact frame is recognized after the
single-line fallback preserves its visible region separator. This fixes a
structured parsing failure despite a complete dictionary entry; it does not
prove all unseen labels/font scales are recognized.

## Recognition coverage after the Kerning City correction

Browser now reads the actual expanded Kerning City capture and the full bottom
HUD identity cell, independently of the measured width of one character name.
All 13 positive frames in the existing real-image corpus return exact map/name
labels; the one negative remains rejected. `ProudGay`, `Primeval Forest I` and
the earlier Subway area suffix are included. These are regression measurements,
not evidence that every possible name, map, UI theme or screen scale works.
Only two different actual character spellings are represented in this corpus;
the new full-cell geometry removes name-length clipping but cannot guarantee
arbitrary OCR glyphs. Incomplete edge-touching names are rejected safely.

The current live measurement is one unchanged 1440p expanded Kerning City run
(35/35 readings), not new manual gameplay through every layout or resolution.
Cold full-client relocation in the old compact Free Market fixture still takes
about two seconds; fast cached ROI work is not end-to-end startup latency.
Earlier 11/13-map figures below describe the initial PoC and are superseded for
the pinned saved corpus by this correction.

## Background capture

Chrome-family browsers with `MediaStreamTrackProcessor` use the capture stream
directly in the recognition Worker. A real hidden-tab test ran 20 seconds with
the actual MapleStory window and local LiveKit, preserving map/name readings
and the Map Voice connection. This is not a long sleep/discard or exclusive
fullscreen test. No production Google sign-in was performed; RTC tests used the
test-only authentication fixture and a real local media server.

Browsers without this API retain the video-element fallback. Its rVFC callbacks
can pause when hidden. The app preserves only the previous confirmed map/room
during this explicit capture pause; it cannot detect transitions until new
frames arrive. Fresh invalid OCR and ended sharing remain different states.
This safeguard does not convert an old reading into a new confirmed location.

## Website/overlay map synchronization

Maple Voice now launches the native window as an app-state display: it has no
independent map confirmation, native-helper subscription or status poll in this
mode. Keep the website open for updates and voice commands. The original
standalone native executable is preserved separately. The app overlay is built
to `.local/app-overlay` and must be included as that presentation artifact when
packaging; rebuilding the original helper alone does not update it.

The 2026-12-13 real-game check verified a stable compact 2560×1440 map, identical
website/overlay state and a Browser→Native provider switch. It measured 1.63–1.90 s
for initial Browser startup and about 250 ms from the first valid reading to display.
No live foreground A→B→A or sustained P95 was measured in this synchronization
change. Browser capture still has to be selected after a page refresh.

## Browser proof of concept

The [actual game-window follow-up](browser-live-window-check.md) now verifies
1366×768 name/map recognition on a real unchanged map: 40/40 retained browser
observations were Excavation Site II / MasterPaint. Capture resizing, caption
offset and the exported 1× WORLD calibration were repaired in Browser Mode.
High-resolution browser character OCR now uses a guarded dual-engine pass: a
weak Tesseract single-line result is accepted only when all known glyphs from
the Maple bitmap matcher agree. The real 2560×1440 check returned MasterPaint;
incorrect text is still rejected. Native recognition/calibration is unchanged.
The earlier "no live game" statement below applies to the initial benchmark.

Browser Mode is optional and experimental; Native remains the default and its
recognizer/overlay/calibration are preserved. See the measured
[`browser report`](browser-detection-poc.md). Native Windows OCR cannot execute
inside browser WASM. The reused bitmap matcher plus guarded Tesseract path now
covers the saved 768p and 1440p MasterPaint captures. Browser accepted 11/13 exact maps on saved real frames; two misses
remain unavailable. Replayed Screen Capture also corrupts Sleepywood on one
768p fixture despite correct original-file recognition. Extra browser/display
scaling (e.g. 2732×1536) is not reliably supported by the two exported profiles.

Fully-confirmed replay transitions took 2.36 and 3.34 seconds, so fast cached
ROI timings must not be presented as end-to-end performance. Resource numbers
are short whole-Chromium benchmark/replay samples, not steady-gameplay estimates.
Map transitions, minimap relocation, background capture, exclusive
fullscreen/PiP, sustained latency and false room switches remain unverified.
A login-menu negative is not proof of hidden-minimap recovery.
Browser promotion to public default is blocked until these tests pass.

While Browser capture remains connected, a short character-OCR miss no longer
overwrites the server's last associated identity immediately. The UI labels that
state as an unverified fresh name and keeps the previous association visible;
actual capture disconnects still report unavailable. Exact dictionary map
readings confirm after two distinct frames, while fuzzy readings keep the
conservative three-frame gate. High-resolution character fallback OCR is capped
at one attempt per 750 ms to keep map processing responsive.

Browser mode now prefers the same native overlay window as Native mode through
the existing loopback bridge; it does not start a second OCR/capture session.
Document Picture-in-Picture remains the zero-install fallback when the native
companion is unavailable, and other browsers may not expose that API. Browser
capture still needs an explicit user gesture and surface selection after
restart. Existing first Map Voice joining remains explicit and all permissions
continue to use authenticated account IDs.

## Four-mode voice acceptance

See [`voice-mvp-results.md`](voice-mvp-results.md) for implemented session rules,
tests and exact two-player steps. Real local LiveKit media was verified with
fixture-authenticated browser accounts and synthetic microphone input, including
the rebuilt native overlay bridge. This is not a new Google sign-in, two human
players, two networks or a live game map-transition test. The latest attempted
initial WGC identity rerun returned empty map/name values; controlled protocol
identity tests passed separately. Native OCR was not modified for this task.

Map has a 3-second unavailable-data grace; actual network disconnection has a
20-second reconnect grace. Party 60 seconds applies only after two actual
concurrent voice participants were observed; abandoned new creation gets 30
minutes. Empty active Party gets 20 seconds. Normal server reconciliation runs
every 2 seconds, so revocation/expiry is bounded by the next successful pass;
LiveKit control-plane outages can delay cleanup. Tokens have a 60-second TTL;
periodic participant authorization also removes late old-token connections.
Browser refresh defaults to disconnected, with an explicit rejoin of accepted
calls within grace; it does not reopen a microphone. Overlay still requires the
browser for authenticated audio and server actions. Native PrintWindow evidence
does not prove exclusive-fullscreen composition. API contract is version 3;
refresh old browser tabs after `npm run dev`.

The current Friends/Guild browser rerun reaches all functional invitation and
moderation checks, then fails Axe on the existing green-button contrast (4.42
versus 4.5), missing level-one heading and tagline outside landmarks. The failing
assertion remains enabled; these presentation/accessibility issues were not
changed by the voice-lifecycle implementation.

## Local API and overlay startup

Use `npm run dev` (or `dev:all`) for the complete local stack. The launcher checks the running API's source fingerprint and contract before reusing it; an old standalone API is replaced only if its process belongs to this workspace. The browser now reports an actionable restart message for incompatible APIs. Refresh a browser tab that still has the old UI loaded.

Open overlay in Voice status restores an X-hidden native window and can start the fixed local executable when absent. This action is Windows-local and same-origin; it is intentionally disabled on a hosted production server, which cannot open a remote user's desktop window. X-close/website-restore was verified on the actual local app without login. No new Google sign-in was performed during that check. Native PrintWindow evidence confirms the restored window; it does not add a claim about exclusive-fullscreen desktop composition.

## Active character identity

OCR plus explicit user confirmation records an association, not proof of in-game character ownership. Native protocol evidence is relayed by the browser and is not an anti-cheat or trusted remote attestation mechanism. An adversarial client could forge observations; associations therefore grant no membership, moderation rights, account access or exclusive ownership. A duplicate name/World pair is allowed on separate accounts with a visible conflict warning. Public account tags and immutable IDs distinguish them. Freely typed character names, nickname edits and voice API name overrides are disabled.

Saved associations persist, but each new detection session must recognize the current character before reactivation. Temporary loss in an already established session preserves the label with a live-detection-unavailable marker. Stable unknown text requires confirmation and cannot silently inherit the previous character. Rescan does not clear saved associations or disturb map OCR. Associations are capped at 30 per account. Legacy typed aliases are retained privately but are not automatically promoted into confirmed records. World remains a user-selected value and Channel remains independent/manual.

The ProudGay clipping fix has real-frame and live 2560×1440 coverage; older MasterPaint real-frame regressions pass at 1366×768 and 2560×1440. The association integration test starts with actual WGC ProudGay recognition and real local LiveKit, then uses controlled protocol fixtures for name switches; authentication is a fixture. A new production Google OAuth sign-in, physical in-game character logout/login cycle, other names with descenders and other UI scales remain unmeasured. Native overlay screenshots use PrintWindow rendering: ordinary desktop capture did not include the overlay over the current fullscreen game, so foreground composition is not established by those images. No continuous image logging was added.

The existing Friends/Guild browser test finishes its functional moderation steps but fails its final Axe accessibility assertion: existing green buttons (#23885c) have white-text contrast 4.42, below 4.5. The identity implementation does not change those colors; this separate visual limitation remains. Production build also reports its existing large-bundle advisory.

## Native minimap layout coverage

The native fixture set now includes lossless expanded, compact and text-only captures. Expanded mode uses the `MINI MAP` caption; compact mode uses full-client `WORLD`/gray-`WORLD` anchors and a dark-text title ROI derived from the detected header border. Text-only shop mode uses the client-relative title-bar geometry and derives the ROI before the control buttons when the WORLD template is absent or visually different. Real compact captures proved the header width is title-dependent: 624×40 for `Victoria Road / Perion Department Store` and 646×40 for `Victoria Road / Thicket Around the Beach I`. The former fixed WORLD-relative ROI clipped to x=-7 and caused the reported failure; the dynamic ROI remains inside the measured panel.

The newer single-line title variant is also covered by `live-text-only-20261212/0001_full.png`: the text holes in the light strip no longer truncate panel detection, and the measured `270×20` panel yields a native `199×16` map-title ROI. Offline replay returns `Victoria Road : Excavation Site III` and `MasterPaint`; the live four-corner relocation matrix remains unmeasured.

The explicit runtime states are `expanded`, `compact`, `text_only`, `hidden` and `unknown`. A lost anchor makes the map stale/hidden and blocks automatic room switching until a new reading is verified. A complete foreground expanded→compact→expanded transition, four-corner compact drag matrix, real A→B→A transition and minimized/hidden-window matrix remain unmeasured. The current client is borderless fullscreen, so normal Windows resize controls could not be exercised.

Resolution-specific anchor sets are now supported. The proven 2560×1440 / UI-scale 1.875 set and a native 1366×768 / UI-scale 1.000 windowed set are stored separately, rather than shrinking the 1.875 templates. The saved 1366×768 WGC frame has sidecar `client_size=[1366,768]` and replays successfully with the native windowed profile. The protected MapleStory process still rejected external `SetWindowPos` calls (`ERROR_ACCESS_DENIED`) and `Alt+Enter` did not leave borderless mode during the later live run, so a new East Rocky Mountain I foreground frame remains unavailable; do not substitute a resized or mocked image for that exact map.

WGC geometry is now mode-aware: if the captured source texture is exactly the client surface, the translation is `(0,0)`; if it is the DWM frame, the measured client-in-frame offset is used. The verified 1366×768 frame reports source/client `1368×800`/`1366×768`, chosen origin `(1,31)`, client origin `(1164,127)`, frame `[1163,96,2531,896]` and DPI 96. This demonstrates that the latest failure was not caused by an uncorrected origin; the old scale-1 template was the mismatch.

After switching the real client, capture a reproducible windowed fixture with:

```powershell
.\mapleocr.exe capture-dataset --title MapleStory --count 3 --interval-ms 1000 `
  --out E:\Maplespeak\external\mpl-ocr\fixtures\local\live-1366-YYYYMMDD `
  --label "real-game windowed 1366x768; expanded or compact; MasterPaint / Assassin" `
  --roi minimap_header=0,0,320,140 --roi status_bar=240,700,700,68
```

The helper will notice the client-size change, calibrate against `anchors/scale-1.000`, and expose `anchor_template_scale` in `/v1/status`; the sidecar must report `[1366, 768]` before the result is considered a resolution test.

The upstream CLI still prints its default expanded `map_name` rectangle during standalone `calibrate`; the long-lived server applies the compact rectangle after it detects the `WORLD` anchor. If that anchor artwork changes, the local templates must be re-learned.

The compact fixture can be replayed independently with `external/mpl-ocr/fixtures/local/compact-20261211/layout.yaml`; offline recognition of `0001_full.png` returned `Victoria Road : Thicket Around the Beach I` → `Thicket Around the Beach I` and `MasterPaint`.

The previously failing lossless frame is also replayable without the game: `live-failure-20261211/0001_full.png` now returns `Victoria Road / Excavation Site III` and `MasterPaint` after the anchor fallback. This validates the exact frame that produced the old `0.437` false candidate, not a mocked OCR result.

The browser acceptance path now treats the native `0.50` map confidence as unchecked metadata rather than OCR accuracy. It prefers a structured native map value plus Maple dictionary validation; exact matches confirm promptly, while fuzzy matches and well-formed uncatalogued variant names (such as `Remains I`) require three distinct native observations. Obvious placeholder/incomplete labels remain rejected. Repeated cache snapshots are ignored for map stability, old captured timestamps cannot overwrite newer readings, and hidden minimap events clear the current location until recovery.

Some high-resolution expanded titles contain a small suffix that Windows OCR drops after the crop is already correct. The real Kerning Subway capture demonstrated this with `Line 1 <Area 3>` → `Line 1 <Area`. The native pipeline now makes one raw-pixel recovery probe only for a visibly truncated `<Area`/angle-bracket suffix; it produced `Line 1 <Area 33>` on the saved frame, which the existing dictionary safely canonicalizes to Area 3. It does not accept the still-ambiguous truncated form and does not lower the 0.75 dictionary threshold.

Free Market room labels use numeric angle-bracket suffixes. The browser normalizer now preserves multi-digit values such as `<11>` instead of converting the trailing `11` to Roman `II`; the saved native Free Market crop and dictionary path now accept the numbered room labels without weakening validation. If compact OCR clips the suffix entirely, a structured region+name reading can show the validated base `Free Market` without inventing a room number; explicit suffix noise such as `e-7>` still canonicalizes to `<7>`.

The real `live-current-20261212-b` Free Market frame also caught an invalid NCC score (`2.193`) from the old uncentered correlation formula. The release helper now centers both template and candidate windows, keeping scores in the documented `-1..1` range; the exact frame matches the top-left caption at `0.99999994` and recovers the map normally.

Latency diagnostics now separate native OCR, capture→publish, WebSocket receipt and frontend confirmation. A live sample measured 3.21 ms native map OCR, 12.68 ms capture→publish and 6–7 ms WebSocket delivery; cache-backed fresh map probes arrived about every 153 ms. The previous single-thread full-client recovery measured 1.63–2.7 s; focused compact recovery now uses parallel stride-2 NCC with exact refinement and measured 338.1 ms on the live 2560×1440 window (1,759,178 diagnostic positions). It remains off the capture hot path, and cached ROI recognition continues while recovery is in flight. Same-value map readings are emitted only for advancing native frame IDs, allowing fuzzy matches to gather three independent observations in about 320 ms without treating duplicate snapshots as evidence. No real foreground A→B→A transition was executed in this run, so median/P95/max confirmation latency and missed/incorrect transition rates remain unmeasured.

The developer panel and `/v1/status` now expose every named anchor candidate, measured panel bounds, matched anchor rectangle/score, verified/lost state, last search tick, search duration, scanned candidate count, rejection reasons and recalculated map ROI. The verified anchor is reused between scouts; full-client recovery is only entered after local anchor loss or a hidden retry. The exact previously failing live frame proved that the stored caption template was pixel-identical to the real `(11,13,86,21)` crop; the failure was the coarse pyramid selecting a false `(899,838)` candidate at `0.422`. The release helper now uses exact NCC only when a minimap anchor's coarse result is below `0.750`, preserving the threshold and avoiding repeated scans during normal verification. Parallel focused recovery measured `338.1 ms` over `1,759,178` stride-2/refinement positions on the current live compact window; this is a recovery measurement, not an OCR-confidence result. Compact relocation still needs a timed manual move event.

The optional native overlay is a separate Windows process, not a second browser UI. Its release build and startup smoke test passed, including a responsive regular GDI topmost/non-activating window and the loopback browser bridge on `127.0.0.1:8770`. It remains visible in ordinary desktop screenshots by default; `MAPLE_OCR_OVERLAY_EXCLUDE_FROM_CAPTURE=1` enables `WDA_EXCLUDEFROMCAPTURE` for full-monitor capture setups. The launcher reuses an existing process to avoid duplicate windows. The minimized Maple Voice bar is the default user view and derives map, room and participant state from native OCR plus the existing browser/LiveKit state; OCR/recognition/transition diagnostics are opt-in with `MAPLE_OCR_OVERLAY_DIAGNOSTICS=1`. All controls are mouse-only: the top strip drags, the plus/minus button restores/minimizes, the close button closes the window to the Windows notification area (click the leaf icon to restore), and the Map/Friends/Party/Guild controls send explicit browser commands. No global keyboard hooks are registered. A complete foreground gameplay matrix (exclusive fullscreen, borderless, all minimap corners, real participant audio, notification-area restoration and helper restart) remains a target-machine validation item; the overlay does not bypass protected-game or Windows Graphics Capture restrictions.

- The supplied Supabase URL and publishable key are sufficient to initialize the browser auth client, but not the server-backed profile/Friends/Party/Guild API. A private `DATABASE_URL` and `npm run db:migrate` are still required for those features. Google OAuth remains unverified until the Google provider is enabled in the Supabase dashboard and a real sign-in completes; no service-role key or Google secret is accepted by the frontend.
- Scope is the simplified social system. MapleStory screen capture and Map Voice are implemented as an opt-in local proposal signal; no OCR-detected name mutates Friends, Party or Guild membership. Guild import remains a type-only future boundary.
- OCR is intentionally split into measurable failure classes: `capture` (no usable shared frame), `region` (no Maple orange minimap/HUD anchor or invalid relative ROI), `ocr` (worker/recognizer failure), `validation` (text does not pass the map dictionary or character format), and `stability` (a valid changed reading has not reached the required consecutive-frame count). The panel shows all five classes and the exact rejection reason.
- The detector preserves the last confirmed map/character as `stale` for 15 seconds after a short capture/recognition failure, then reports `unavailable`. A changed map needs three consistent readings; a changed character needs two. Uncertain/stale readings never switch a voice room.
- The committed fixture set contains the real Minerva crops plus one lossless 2560×1440 full-window gameplay capture. The native `mpl-ocr` helper reads `Victoria Road / Lith Harbor` repeatedly, and Maple Voice accepts the map. The corrected native character crop contains the complete bottom-HUD name and the website confirms `MasterPaint` after two consistent readings. A real close/reopen and relocation was exercised live; a complete four-corner drag matrix, real A→B→A transition and minimized/hidden-window matrix remain unmeasured. The current MapleStory client is borderless fullscreen, so the resize regression could not be completed through normal Windows resize controls.
- Character localization uses the measured local override `%LOCALAPPDATA%\mapleocr\layout.yaml` (`character_name.rect: [54.4, 9.5, 68.8, 11]`) because the upstream default began 27 native pixels too far right. The override is intentionally local and is not an upstream source modification.
- Character localization remains anchored to the matched `status_lv` HUD geometry at every scale. The `job` and `character_name` ROIs are distinct; `Assassin` is the job line and must never be accepted as the account character. The real 1366×768 fixture uses the measured `(362,751,101,11)` name ROI and returns `MasterPaint`; the 2560×1440 fixture still returns `MasterPaint` through WinOCR.
- A first WGC frame can contain a partially rendered bottom HUD even when the subsequent native pixels are stable. The helper therefore performs a forced, uncached `character_name` probe every 500 ms; this corrected a live cached `sterPain` reading to `MasterPaint` (frame 2690) without changing map thresholds or the separate job ROI. The exact 2560×1440 live capture used for diagnosis is retained under `external/mpl-ocr/external/mpl-ocr/fixtures/local/live-character-failure-20261212/`.
- A compact Free Market header is a one-line `Hidden Street : Free Market <7>` strip rather than the expanded `MINI MAP` panel. The real live fixture `external/mpl-ocr/fixtures/local/live-free-market-20261212/0001_full.png` now matches `WORLD` at `1.000`, derives panel `524×40` and map ROI `(15,4,421,32)`, and returns `Free Market` plus `MasterPaint`. Runtime now supplements partial scale profiles with same-scale legacy WORLD templates; a fresh helper status reached `compact` and the website WebSocket received the structured map. Other protected/exclusive-fullscreen visual matrices remain target-machine checks.
- The fixture directory `live-1366-20261211-windowed-failure` retains the original metadata label `East Rocky Mountain I`, but the pixels visibly show `Victoria Road / Rocky Road III`. See its `OBSERVED.md` and `minimap-template-comparison.png`; no East Rocky Mountain I result is claimed until that exact frame is recaptured.
- On that verified 1366×768 frame, localization is exact and the map-specific 2× crop preprocessing returns `Victoria Road / Rocky Road Ill`; semantic normalization converts the terminal OCR glyph variant to the structured `Rocky Road III` result. An incomplete `Rocky Road` reading is still rejected rather than guessed. A native map pack is not installed in `%LOCALAPPDATA%\mapleocr\packs\maps.json`, so dictionary validation remains exact for the normalized result. The similarly named `live-1366-20261211-ellinia-2` directory is explicitly documented as the real `Victoria Road / Henesys` capture; an actual Ellinia frame remains unrecorded.
- The browser integrates the helper through `MplOcrProvider` over loopback WebSocket. The helper is required for automatic native map/character recognition in this integration: when unavailable, the UI shows an actionable connection error and manual controls, and does not silently confirm browser OCR. A stale/hidden minimap keeps the last map visible for diagnostics but blocks automatic room switching until a new confirmed reading arrives. The packaged Windows helper must include the calibrated layout; end users should not install Rust, Visual Studio or the Windows SDK.
- Text-only shop headers are supported as a third native layout. A real 1366×768 Perion Department Store capture is detected at client `(0,0)` with a `310x20` header and a dynamically derived `(3,1,239,16)` title ROI; native replay returns `Victoria Road / Perion Department Store` and `MasterPaint`. The capture was collected in the foreground game. A genuine closed-minimap gameplay frame and a timed live shop-entry/exit transition remain unmeasured because the protected client returned to its login screen during the capture session.
- Removed members lose database access/new voice grants immediately. Existing audio sessions are reconciled every 10 seconds. Initial voice tokens last 60 seconds. Self-hosted LiveKit may accept an old token while valid; later unauthorized joins are removed by reconciliation. If the API/LiveKit control connection is unavailable, existing voice cannot be forcibly terminated until it recovers. No instantaneous revocation guarantee.
- Blocking is local hearing protection in shared guild/party rooms. It prevents requests, direct calls/invitations and discovery between the blocked pair, but does not expel someone from a third party's community.
- One active voice session per account. A crashed tab can hold its lease for up to 90 seconds; actual participants keep it alive via server reconciliation. Voice room membership remains available after leaving audio.
- Presence/room UI refreshes every 15 seconds; it is not realtime messaging. Last-seen presence expires after 90 seconds.
- Removed members cannot return through general invitation links. There is no restore-member or owner-transfer UI. Owners can close their communities; owners cannot leave an orphaned guild.
- Temporary rooms expire after 24 hours without activity. Guild memberships do not expire. Invitations last seven days (direct calls: one hour). Active voice refreshes room activity; merely leaving a guild page open does not keep a party alive.
- Deliberate MVP limits: 20 owned rooms, 200 community members, 30 active invitations per room, five optional aliases, 20 search results. These are resource caps, not verified voice capacity.
- Single API instance: a shared transaction lock and in-memory rate limiting favor correctness/simplicity over scale. Measure before scaling; use distributed rate limiting and carefully scoped locks if needed.
- Browser audio output selection is feature-detected. LiveKit reconnect behavior is integrated, but WAN/TURN, device failure and sleep/wake matrices remain unverified.
- Map-room auto-join and the 300 ms map-audio fade are implemented locally. The one-computer development bot can exercise a specific map/channel room; physical-device loudness and WAN/TURN behavior remain target-machine checks.
- Docker and Linux VPS deployment examples have not been run on this Windows machine (Docker is unavailable). No monthly cost or concurrent-participant capacity claim.
- Vite reports a size warning for the approximately 570 KB LiveKit SDK chunk (150 KB gzip). It is lazy-loaded only when joining voice, not with the initial interface.
