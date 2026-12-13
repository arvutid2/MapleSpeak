# Browser detection proof of concept — 2026-12-13

Latest follow-up: the real expanded Kerning City failure came from oversized
OCR preprocessing, with correct anchoring. Browser now bounds complete title
and HUD cells and uses source-scale/native-grid preprocessing. The existing
real corpus now passes 13/13 positive maps and 13/13 positive character labels
(plus one correctly rejected negative); the new live Kerning sample was 35/35.
These finite regressions supersede the earlier corpus figures below, not the
limitations for unseen UI scales or arbitrary names. See the first section of
[`CURRENT_STATE.md`](CURRENT_STATE.md) for measurements and reproduction.

The subsequent [actual game-window check](browser-live-window-check.md) found
and fixed browser capture sizing/caption handling and a blank 1× WORLD template.
It verified 1366×768 MasterPaint / Excavation Site II live. The browser
character path now also has an explicit dual-engine agreement pass for the
high-resolution crop; it accepts a Tesseract single-line result only when every
known bitmap glyph agrees. Measurements below record both the earlier blocker
and the current follow-up result.

The latest live 2560×1440 Browser check (8 seconds against the real MapleStory
window) received 39 readings and kept `Excavation Site II` as the map. The
native-size character crop was complete; bitmap matching plus the independent
PSM-13 Tesseract pass agreed on `MasterPaint`, which was accepted after the
normal two-frame gate. The raw PSM-7 result (`mMasterFaint`) remains visible in
diagnostics but is never accepted on its own.

Browser Detection is implemented as an **explicit experimental option**. It is
not ready to become the public default: high-resolution character OCR and
capture-to-confirmation latency fail the acceptance target. Native Detection
remains the default and has not been replaced or rebuilt.

## Preservation

Before implementation, the complete working application was checkpointed in
Git at `61e4c34`, and the separately versioned native project at `0c7c80a`.
Release executables and the complete local calibration directory were copied
to `.local/checkpoints/before-browser-20261212/`. No push/deployment was made.

The original `gameDetection.ts`, `mplOcrProvider.ts`, native `crates/`, native
Cargo files, voice engine and API voice implementation remain byte-equivalent
to those checkpoints. Both release executable hashes still match the backups.
All 44 recognition/calibration files match their backup; the running overlay's
separate `overlay.toml` changed only `minimized = true` to `false` during runtime
testing. This normal window preference was not overwritten. The original helper
and overlay remain independently runnable from `external/mpl-ocr/target/release/`.
Executable hashes and calibration comparison are recorded in
[`native-preservation.json`](evidence/native-preservation.json).

## Audit and reuse

The former browser path contains generic scenery/HUD localization and Tesseract
code inside `GameCaptureDetector`. Its current public start path connects to
`MplOcrProvider` and deliberately does not silently fall back to that browser
code. That native behavior is preserved. The new implementation does not revive
the old approximate region detector.

| Existing native module | Browser reuse |
| --- | --- |
| `mapleocr-imgproc` | BGRA/gray images, NCC, phase-aware native-grid sampling, pixel hashing |
| `mapleocr-layout` | Original layout, anchor calibration, `.750` threshold, relative ROI calculations, character-cell refinement |
| Pure minimap functions in core `runtime.rs` | Expanded/compact/text-only geometry, panel/control boundaries and cached-anchor verification, extracted byte-for-byte |
| `mapleocr-recog` | Existing bitmap atlas matcher and preprocessing/color keys/cropping |
| `mapleocr-semantic` | Structured region/name parsing and Roman numeral normalization |
| Application dictionary/state contracts | Existing `matchMapName`, normalization, `MapLocation`, independent current/pending/stale/unavailable gates |
| WGC capture and Windows OCR | Replaced only in Browser Mode by Screen Capture API and local Tesseract WASM fallback |

The browser Rust workspace is separate under `packages/browser-detector/rust`.
`scripts/prepare-browser-native.mjs` regenerates the reusable sources and records
original SHA-256 values in `provenance.json`. The NCC implementation's scoped OS
threads run serially inside the browser Worker; its scoring arithmetic and
threshold are unchanged. This avoids a SharedArrayBuffer/cross-origin-isolation
requirement. Core Runtime itself also owns Windows capture/OCR, threads and
timers, so the complete native daemon is not compiled into the browser.

Windows OCR uses Windows platform APIs; it cannot be called by ordinary browser
WASM. The native bitmap matcher ports successfully. At high resolution, the
browser now runs a second sparse single-line Tesseract pass only when the
primary pass is weak; it must agree with the known bitmap glyph positions
before it becomes a character candidate. Native Mode still retains Windows OCR
as its primary 1.875-scale fallback.

Tesseract.js was already installed and provides a local WASM worker. Its
single-line character and block map modes are used on native-derived keyed ROI
images, with restricted characters and caching. Weak high-resolution passes
such as `mMasterFaint` are retained as raw diagnostics; they cannot be
accepted without bitmap agreement. No character name is hardcoded.
[Tesseract documentation](https://github.com/naptha/tesseract.js/blob/master/docs/faq.md)
describes the WASM worker and segmentation options. WebGPU/ONNX was investigated:
it provides an execution backend, not an already validated Maple font model.
No additional model or inference framework was installed just to change the
backend. See [ONNX browser backends](https://onnxruntime.ai/docs/get-started/with-javascript/web.html)
and [WebGPU execution](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html).

## Provider and application boundaries

`DetectionProvider` exposes compatible subscription/start/stop/manual/rescan
operations. `NativeDetectionProvider` wraps the unchanged native implementation;
`BrowserDetectionProvider` owns one MediaStream and one local recognition Worker.
`DetectionSession` stops the previous provider before creating the next, fences
late events and pending starts, and never starts a fallback automatically.
The adapter normalizes evidence timestamps from native QPC ticks versus browser
clocks for the shared account observation API, while preserving original native
metadata in diagnostics. Duplicate frame evidence retains its original receipt
timestamp and cannot become fresh merely by switching providers.
Stopping browser capture releases tracks, frame callbacks, timers and Workers.
Fresh sessions start fresh stabilization; duplicated/out-of-order observations
cannot count toward confirmation.

Browser observations use actually presented video frames, original
`videoWidth/videoHeight`, verified geometry, ROI hashes and distinct-frame gates.
The current capture request disables browser resizing and does not request an
oversized ideal resolution. A test exposed 1366×768 being returned as
2732×1536 under display scaling; this raster no longer matches the exported
1.000/1.875 profiles. Arbitrary display scaling is still an explicit limitation.

No screen images/audio are uploaded for OCR. Local code fetches only static
recognition assets; authenticated semantic character observations and map-room
requests use the existing API. The Screen Capture API explicitly requests no
audio. Frames exist only in memory. Only explicit developer benchmark/debug
commands save fixture crops; ordinary detection has no image logging.

The same Supabase session, account-owned character association, single LiveKit
session controller and Friends/Party/Guild systems are reused. An OCR name is
still a proposal followed by the existing account association confirmation; it
does not establish ownership or grant permissions. Browser Mode does not use the
helper for capture or OCR, but when the Windows companion overlay is running it
publishes the same state through the existing `8770` bridge. The native overlay
is therefore shared by both providers; Document PiP remains an optional
zero-install fallback.
World and Channel remain manual. The existing first Map Voice join remains
explicit; only an already active Map session follows confirmed map changes.

While Browser capture remains connected, a short character-OCR miss no longer
overwrites the server's last associated identity immediately. Exact dictionary
map readings confirm after two distinct frames; fuzzy readings retain the
three-frame gate. High-resolution character fallback OCR is capped at one
attempt per 750 ms so it cannot serialize every capture frame.

## Exact real-image comparison

Full machine-readable results, geometry, raw readings, rejection reasons and
timings are in [`evidence/browser-detector-comparison.json`](evidence/browser-detector-comparison.json).
The pinned [fixture manifest](../tests/fixtures/browser-detector/manifest.json)
references existing lossless captures and SHA-256 values without duplicating
game assets. The optional test fails if any referenced image is missing/changed.
Fixtures are local, not bundled into the website or automatically downloaded.

Directory names were checked against actual image pixels. The directory called
`ellinia-2` contains Henesys; the purported 1366 shop fixture is a login menu,
and the purported relocation frame 0004 is still an expanded minimap in its
original position. These were not counted as shop/relocation successes. The
three challenge frames were selected after the recognition implementation was
frozen, but are a small sample, not a population accuracy estimate.

| Measure | Browser development | Browser held out | Native identical-image CLI |
| --- | --- | --- | --- |
| Visible frames | 10 | 3 | 13 total |
| Correct localization/layout | 10/10 | 3/3 | Not claimed from CLI OCR timing |
| Exact accepted map, correct region | 9/10 | 2/3 | 12/13 after existing validation |
| Exact accepted character | 3/10 | 0/3 | 13/13 |
| Incorrect accepted browser labels | 0 | 0 | Compact Free Market loses room 7 in CLI |

Browser character accuracy is 3/3 on the positive 1366×768 frames and 10/10 on
the saved 2560×1440 frames after dual-engine agreement. The missed maps are Sleepywood on the ProudGay frame
(`Sleepywwood`, fuzzy and low quality) and Primeval Forest I (visible `I`
dropped). They remain unavailable, not guessed. The negative login frame remains
hidden with no identity/map accepted. A genuinely hidden minimap during gameplay
still requires a separately labelled capture.

All 14 images produced deterministic label results across the initial reading
and five repeats. This is pixel determinism, not five independent gameplay
confirmations. It does not prove a zero false-switch rate in continuous play.
The original native CLI was executed on each identical full frame with its
appropriate calibration profile. Its map/character ROI OCR totals are not a
measurement of native capture, localization, stabilization or WebSocket latency.

Latest combined browser first-processing median: **277 ms**; P95/max:
**1761 ms**, including recovery/OCR initialization. Cached-processing median:
**4.1 ms**, P95 **4.8 ms**. WASM linear memory is approximately 35.3 MiB at 768p
and 119.3 MiB at 1440p; Tesseract, browser and capture memory are additional.
The isolated whole-Chromium fixture run used 7.66 CPU seconds over 9.12 wall
seconds (83.9% of one core). It includes decoding and startup, not steady
gameplay. No comparable live native/browser CPU benchmark was possible.
The short Screen Capture/PiP replay's whole-Chromium private committed memory
was 499 MiB before recognition, 657 MiB active and 546 MiB after stopping;
its 3.72 CPU seconds over 8.78 wall seconds is 42.3% of one core. These samples
include two browser pages, capture and initialization; they are not per-frame
costs or proof of a long-running memory plateau. Raw samples are in
[`browser-capture-replay.json`](evidence/browser-capture-replay.json).

## Screen capture, voice and overlay verification

The real Chrome Screen Capture API was exercised against a browser tab replaying
these exact real screenshots. Pixels passed through the production video,
Worker, WASM/Tesseract, dictionary, stabilizer and UI path; OCR was not mocked.
The latest live window run against the actual 2560×1440 MapleStory process
received 39 readings in 8 seconds. The first complete Browser result took
**452 ms** (subsequent cached readings were a few milliseconds), returned
`Excavation Site II` and `MasterPaint`, and required no 20-second recognition
wait. A long first wait is therefore outside the recognition path (typically
the screen-share picker, a stale development tab, or a full recovery search)
and should not be treated as normal OCR latency.
The latest fully-confirmed replay was Henesys → Excavation Site III → Henesys:
**839 ms initial, 2359 ms, 3344 ms**. Earlier measurements that observed the
pending title are not treated as confirmation latency. This fails a consistent
sub-second Browser Mode target and must be improved before public promotion.

A separate authenticated browser test passed the real capture of Henesys and
MasterPaint, explicit account association, real local LiveKit audio to a second
browser, and actual Map Voice A → B → A room separation/rejoining using replayed
pixels. Stopping capture while Party Voice was active left Party connected.
Only the remote peer's native protocol readings and auth were fixtures; the
local OCR and media connection were real. No new Google OAuth sign-in or two
human players are claimed. Evidence: `artifacts/browser-capture-map-voice.png`,
`artifacts/browser-capture-livekit.png`.

The replay exposed another capture-specific miss at native 1366 resolution:
Sleepywood became `Sleepywoaod` at 75% OCR confidence and was correctly rejected,
while MasterPaint was current at 100%. The original lossless file reads
correctly. This difference remains a Screen Capture/raster-recognition issue;
changing a test to Henesys for integration did not fix or conceal that failure.

Chrome Document Picture-in-Picture opened successfully and displayed the current
map with controls backed by the same application state/audio engine. It remains
an optional capability detected at runtime. Unsupported browsers retain the
normal website. No exclusive-fullscreen game behavior was tested or promised.
See [Chrome's API guide](https://developer.chrome.com/docs/web-platform/document-picture-in-picture)
and [availability](https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API).

**Broader live gameplay remains blocked:** the initial fixture evaluation had no
MapleStory process running. A later 2560×1440 Browser smoke check did run
against the actual MapleStory window, but it did not perform a map transition.
The native helper was running but that is not a live game test. Foreground vs
background gameplay, both resolutions, real movement/resize, genuinely hidden
minimap recovery, exclusive fullscreen and sustained false-switch/CPU/latency
measurements remain manual acceptance. Saved replay results are separate.

## Running and reproducing

For the browser-only local stack, run `npm run dev:browser`. In the website open
Detection settings → Detection mode → Browser Detection, then Start Game
Detection and choose the game window. No helper, Rust, Visual Studio or SDK is
required by the browser user. The prebuilt WASM/model assets are served locally
with the website and loaded on demand. The directory contains several Tesseract
CPU variants (about 52 MB on disk); the worker loads the applicable variant.

Native remains available through the usual `npm run dev` / `npm run dev:all`
and Native Detection selection, or the independently runnable `mapleocr.exe`
CLI/server. Do not select Browser as a public default yet.

Developer reproduction (Vite on 5173 for benchmark scripts):

```powershell
npm run build:browser-detector
node scripts/benchmark-browser-detector.mjs
node scripts/benchmark-browser-detector.mjs --holdout
npx tsx scripts/report-browser-detector.ts
node scripts/verify-browser-capture.mjs
$env:TEST_BROWSER_IMAGES='1'
npx playwright test tests/e2e/browser-images.spec.ts
# Also requires the existing local LiveKit test server on 7880:
$env:TEST_LIVEKIT='1'; $env:TEST_BROWSER_CAPTURE='1'
npx playwright test tests/e2e/browser-capture-voice.spec.ts
```

The browser artifact build is a developer action requiring Rust's official
`wasm32-unknown-unknown` target, the vendored source and the local English model.
An optional developer-only Windows atlas/template exporter is in
`packages/browser-detector/rust/src/bin/export-assets.rs`; its output
`apps/web/public/browser-detector/assets.json` is already supplied. Regenerating
assets is separate from changing/recalibrating native profiles. MIT and Apache
license texts accompany the generated assets.

Current checks: 89/89 unit/API tests; build/typecheck pass; original native 43
library tests and 11 overlay tests pass; original four-mode real local LiveKit
test passes; optional 14-real-frame image regression passes its documented PoC
floor; real Screen Capture → identity → LiveKit → A/B/A → Party test passes.
Known missed OCR labels remain failures of public recognition acceptance, even
though regression tests prevent them from being incorrectly accepted. Existing
accessibility/bundle advisories are unchanged.
