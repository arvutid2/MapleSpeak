# Actual game-window verification — 2026-12-13

This follow-up supersedes the earlier "game not running" limitation for the
specific unchanged-map checks below. It does not claim live map transitions,
two human voice participants or full browser recognition acceptance.

## Findings and changes

1. The native WGC frame was **2560×1440**, but Chrome initially delivered
   **1440×810** for the same selected MapleStory window. The full bottom HUD was
   present; the rescaled raster caused a failed HUD anchor and an incorrect
   fallback name ROI `(399,793,101,14)`, which contained only the name's tail.
   This was a real capture/coordinate failure, not evidence that a truncated
   name should be trusted.
2. Before the selected source's first video frame, Chrome exposed provisional
   capabilities matching the receiving browser viewport (1440×1000). After
   `video.play()`, its capabilities correctly reported 2560×1440. Browser Mode
   now requests that selected surface's maximum dimensions at that point,
   retaining `resizeMode: none`. No reference resolution or CSS coordinates are
   used. This uses the documented
   [capability/constraint API](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/getCapabilities).
3. Full-size capture restored the correct 2560 name ROI
   `(650,1408,216,26)`. It visibly contains **MasterPaint** in full. The native
   Windows engine reads it correctly. Browser PSM 7 can still produce
   `MasterFaint`, so the production path runs a second sparse PSM 13 pass and
   accepts it only when the bitmap's known glyphs agree.
4. The user changed the actual game to **1366×768 windowed**. Chrome captures
   the complete window, **1368×800**, including its OS caption/borders. Native
   WGC strips them (measured client origin `(1,31)`). Browser HUD anchoring found
   the correct source-space name ROI `(363,782,101,14)` with score approximately
   1.000 and read **MasterPaint** at 100%.
5. That window's text-only map header lies below the OS caption. Browser-only
   adaptation now reuses the native title-strip geometry at candidate origins
   in the top caption area, rather than assuming client origin `(0,0)` or a
   fixed 31-pixel title-bar offset. Exact native NCC runs inside the detected
   panel so coarse refinement cannot accept scenery outside it. Existing
   origin-zero minimap recognition retains its previous path and layout labels.
6. Pixel inspection proved the exported 1× WORLD template was **blank gray
   scenery**, not the WORLD button. The high-resolution gray button template
   also did not reliably match this orange 1× variant. A browser-only calibration
   override now uses the actual measured button `(228,2,39,16)` from a native
   WGC frame. Its source hash and pixels are in
   [`calibration-overrides.json`](../packages/browser-detector/calibration-overrides.json).
   All native user calibration files and native source remain untouched. No
   anchor or identity acceptance threshold was lowered.

## Measured live results

The follow-up 2560×1440 live run received 39 readings in 8 seconds. Its first
complete Browser result took **452 ms**, returned `Excavation Site II` and
`MasterPaint`, and subsequent cached readings took only a few milliseconds.

The final ten-second browser capture of the real 1366 client retained its last
40 production Worker observations:

| Field | Result |
| --- | --- |
| Map | Excavation Site II — 40/40 identical accepted observations |
| Region | Victoria Road |
| Character | MasterPaint — 40/40 identical accepted observations, 100% confidence |
| Job | Assassin |
| Layout | TEXT_ONLY |
| WORLD anchor | `(229,33,39,16)`, score **0.999405**, threshold **0.750** |
| Website state | Map current; character current |
| Browser errors / screen uploads | 0 / 0 |

These are actual game-window pixels, not a PNG displayed in a browser tab.
The retained observations are consecutive capture readings; cached text is
expected for an unchanged title. This is a short stability check, not a
population accuracy estimate or 40 independently OCR-processed titles.
Full metrics and frontend text:
[`browser-live-window-20261213.json`](evidence/browser-live-window-20261213.json).

The original native executable was also started without rebuilding it. Its
live `/v1/read/map_name` and `/v1/read/character_name` returned
`Victoria Road / Excavation Site II` and `MasterPaint` respectively.

## What remains unresolved

The 2560×1440 browser name ROI is correct. The existing glyph matcher, a
bold-atlas diagnostic, source-margin diagnostic, and Tesseract single-line/raw-
line modes were compared on the saved real frame. Raw-line mode produces the
correct text at low standalone confidence, so it is never accepted alone; the
new dual-engine agreement is the additional guard. Names are not hardcoded.

This follow-up does not establish full-screen foreground composition, a
continuous resolution switch in one already active browser capture session,
map A/B/A gameplay transitions or relocation to every corner. The previous
zero-install PoC/public-default restrictions still apply.

## Regression checks

95 unit/API tests pass. Both image suites pass: the original corpus retains its
measured PoC floor/layout classifications, and actual browser window captures
verify the 1366 and 2560 correct-name/header results. Build and typecheck pass.

The local real images remain under the existing ignored native fixture directory
and are SHA-256 pinned by
[`live-window-regression.json`](../tests/fixtures/browser-detector/live-window-regression.json).
Only explicit debug invocations saved these few frames/crops; normal detection
does not write screenshots.
