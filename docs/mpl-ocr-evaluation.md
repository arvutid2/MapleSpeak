# mpl-ocr independent evaluation

Date: 2026-12-11  
Repository: `https://github.com/Shonitbar/mpl-ocr`  
Revision tested: `954487e3f2bbae7e9591e03f29f7408f7faa1391`  
Checkout: `E:\Maplespeak\external\mpl-ocr`

## Scope

This was evaluated before changing Maple Voice. The repository is MIT licensed. Its README, `docs/design.md`, `docs/protocol.md`, `examples/web/client.ts`, and `crates/mapleocr-layout/src/default_layout.yaml` were read from the pinned checkout.

The engine is a native Windows Rust application, not a browser library. It uses Windows Graphics Capture/DXGI, anchor-relative ROIs, native UI units (`client height / 768`), dirty hashing and `settle_frames`. The default layout anchors the minimap `MINI MAP` caption and the bottom `LV.` status bar; `map_name` reads a two-line panel ROI and `character_name` is a separate status-bar ROI. Its server is loopback-only and exposes REST plus `ws://127.0.0.1:8765/v1/stream`, with explicit `--allow-origin` handling.

## Build attempt

Commands run:

```powershell
git clone --depth 1 https://github.com/Shonitbar/mpl-ocr.git E:\Maplespeak\external\mpl-ocr
winget install --id Rustlang.Rustup -e --accept-source-agreements --accept-package-agreements
$env:RUSTUP_HOME='E:\Maplespeak\external\rustup'
$env:CARGO_HOME='E:\Maplespeak\external\cargo'
& "$env:USERPROFILE\.cargo\bin\rustup.exe" toolchain install stable-x86_64-pc-windows-msvc --profile minimal
```

The stable toolchain installed successfully as Rust 1.100.1. The first build attempt failed because `link.exe` was not on PATH. Running the Visual Studio 2026 `vcvars64.bat` environment found `link.exe`, but the build then failed with:

```text
LINK : fatal error LNK1181: cannot open input file 'kernel32.lib'
```

At that point this machine had the MSVC compiler/linker binaries but no Windows SDK library installation (`kernel32.lib` was not present). `cargo check` also invokes build-script linking and failed for the same missing SDK library.

The official Visual Studio Installer was then used to add **Windows 11 SDK 10.0.26100.8249** to the existing Visual Studio Community 2026 installation. No unofficial libraries or alternate Rust target were used. The SDK now provides:

```text
C:\Program Files (x86)\Windows Kits\10\Lib\10.0.26100.0\um\x64\kernel32.Lib
```

The retry used the MSVC developer environment and explicitly put the installed Rust toolchain on `PATH` so build scripts could invoke `rustc`:

```powershell
$env:RUSTUP_HOME='E:\Maplespeak\external\rustup'
$env:CARGO_HOME='E:\Maplespeak\external\cargo'
$toolchain='E:\Maplespeak\external\rustup\toolchains\stable-x86_64-pc-windows-msvc\bin'
$env:Path="$toolchain;$env:Path"
$cargo=Join-Path $toolchain 'cargo.exe'
$bat='C:\Program Files\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat'
cmd.exe /d /s /c "call `"$bat`" && `"$cargo`" build --release --locked"
```

Result: `Finished release profile [optimized + debuginfo] target(s) in 40.20s`; binary is `external/mpl-ocr/target/release/mapleocr.exe`.

## Live verification status

The official commands were then run against the live `MapleStory.exe` window (2560x1440 client) without modifying Maple Voice:

```powershell
mapleocr targets
mapleocr select --title MapleStory
mapleocr calibrate
mapleocr read map_name
mapleocr watch map_name
mapleocr serve --allow-origin http://127.0.0.1:5173
```

`mapleocr select --title MapleStory` succeeded and saved the target. `mapleocr calibrate --title MapleStory` succeeded through WGC at client `2560x1440`, UI scale `x1.8750`; both `minimap_caption` and `status_lv` anchors matched at score `1.000`. It wrote native crops under `external/mpl-ocr/fixtures/local/calibrate/`.

The first calibration exposed a character ROI localization error. The `status_lv` anchor itself was correct at `(548,1390)` with score `1.000`, but the default `character_name.rect: [69, 9.5, 101, 11]` produced a native crop starting at `x=677`, cutting off the left side of `MasterPaint`. Pixel inspection of the saved full frame located the visible name at `x=650..777`, `y=1408..1425`. The local, user-owned layout override is:

```text
C:\Users\BlueWaffle\AppData\Local\mapleocr\layout.yaml
character_name.rect: [54.4, 9.5, 68.8, 11]
character_name.recognizer: ocr
```

That override recalibrates to native crop `x=650, y=1408, w=129, h=21`; the saved crop visibly contains the complete `MasterPaint`. No upstream source was changed. The existing glyph matcher was benchmarked across its available Arial/Tahoma/MS Sans Serif font and phase variants; it continued to split the Maple font incorrectly. Existing `winocr` on the corrected crop returned the exact string, so the fix is localization plus the engine's existing OCR tier, not a generic threshold change.

Five independent one-shot captures after the override produced the same map value. Character output is retained as raw evidence only until the ROI and glyph result are independently accepted for the website:

| ROI | Engine | Result | Confidence | Stability |
|---|---|---|---:|---|
| `map_name` | `winocr` | region `Victoria Road`, name `Lith Harbor` | 0.5 | unchanged in 5/5 reads and 10-second `watch` |
| `character_name` | `winocr`/`cache` | `MasterPaint` | 0.5 | confirmed after 2 consistent readings |

The saved `character_name.png` crop is a real native-resolution HUD crop, not a mock. The original crop showed the left side of the name truncated/misaligned; the corrected crop contains the complete bottom `LV. 46 / Assassin / MasterPaint` HUD. The full calibrated screen crop also contains the top-left `Victoria Road / Lith Harbor` minimap caption.

The map result is independently successful for the current live map. After the local ROI correction, the native character crop visibly contains the complete `MasterPaint` HUD name. Maple Voice now accepts only `winocr`/settled `cache` readings from that calibrated ROI, requires two consistent readings, and confirmed `MasterPaint` in the live browser. When the minimap was closed, the helper published an empty map value and the website marked the last map stale without switching voice; reopening it at a different position matched `minimap_caption` at `(1403,431)`, recalculated the map ROI at `x=1482`, and recovered the map without restarting the server. A full four-corner drag matrix and A→B→A transition were not claimed: the borderless client did not reliably accept synthetic drag input in this session. The game window is borderless fullscreen; `Alt+Enter`, `Win+Left` and the system-menu resize attempt did not produce a resizable window, so a real resize regression remains unverified rather than being reported as passing.

## Maple Voice integration

After the map reading succeeded, Maple Voice now has a dedicated `MplOcrProvider` adapter at `apps/web/src/mplOcrProvider.ts`. It connects only to the documented loopback `ws://127.0.0.1:8765/v1/stream`, subscribes to `map_name` and `character_name`, requests periodic snapshots, and passes native readings into the existing current/pending/stale/unavailable stabilization contract. Character confirmation is restricted to the calibrated bottom-HUD ROI, the native WinOCR/settled-cache source, valid name characters and two consistent frames; manual correction remains available. The old browser OCR path is not started when the native helper is unavailable; the UI shows an actionable connection error and manual controls instead. A disconnected helper preserves the last confirmed map and reports `capture`; it does not disconnect or mutate Voice, Friends, Party or Guild state. Channel detection remains manual.

The actual helper was run with:

```powershell
mapleocr.exe serve map_name character_name --title MapleStory --allow-origin http://127.0.0.1:5173
```

`GET /v1/status` reported WGC, `2560x1440`, UI scale `1.875`, no last error, and `/v1/readings` reported the native map reading plus `MasterPaint`. A direct WebSocket client received both typed snapshot messages. In the actual Maple Voice browser, the diagnostics panel showed `Active OCR provider: Native`, `Native helper: Connected`, the accepted map and `Accepted character: MasterPaint`. Stopping the helper showed `Native helper: Unavailable` with an actionable start command; restarting it returned to `Native helper: Connected`. Maple Voice `npm run typecheck`, `npm test` (27/27) and `npm run build` all pass.

The release helper should be packaged as a Windows executable. End users should not need Rust, Visual Studio or the Windows SDK; those were build-time prerequisites only.
