// Reproducible browser-only portability layer. Never writes to external/mpl-ocr.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
const root = resolve(import.meta.dirname, '..');
const native = join(root, 'external/mpl-ocr'),
  out = join(root, 'packages/browser-detector/rust');
const hash = (data) => createHash('sha256').update(data).digest('hex');
const provenance = {
  nativeCheckpoint: '0c7c80a',
  files: {},
  adaptations: [
    'imgproc/search.rs: OS scoped threads execute serially inside the browser Worker; NCC arithmetic and thresholds unchanged',
    'runtime.rs: only platform-independent minimap geometry functions extracted, byte-for-byte',
    'runtime.rs text_only_control_left: browser-only control-edge detection avoids clipping long text-only titles; native runtime is unchanged',
  ],
};
for (const name of ['imgproc', 'layout', 'recog', 'semantic']) {
  const src = join(native, 'crates/mapleocr-' + name),
    dest = join(out, 'vendor/mapleocr-' + name);
  mkdirSync(join(dest, 'src'), { recursive: true });
  const manifest = readFileSync(join(src, 'Cargo.toml'), 'utf8');
  writeFileSync(join(dest, 'Cargo.toml'), manifest);
  for (const file of readdirSync(join(src, 'src'))) {
    const data = readFileSync(join(src, 'src', file));
    provenance.files['crates/mapleocr-' + name + '/src/' + file] = hash(data);
    let text = data.toString();
    if (name === 'imgproc' && file === 'search.rs') {
      text = text.replaceAll('\r\n', '\n');
      text = text.replace(
        /let workers = std::thread::available_parallelism\(\)[\s\S]*?\.min\(rows.max\(1\)\);/,
        'let workers = 1usize;',
      );
      text = text.replace('let results = std::thread::scope(|scope| {', 'let results = {');
      text = text.replace('handles.push(scope.spawn(move || {', 'handles.push((move || {');
      text = text.replace(
        '                local_best\n            }));',
        '                local_best\n            })());',
      );
      text = text.replace(
        'handles.into_iter().filter_map(|handle| handle.join().ok()).collect::<Vec<_>>()\n    });',
        'handles\n    };',
      );
      if (
        text.includes('scope.spawn') ||
        text.includes('std::thread::') ||
        text.includes('handle.join')
      )
        throw Error('Native parallel-search source changed; review portability adaptation.');
    }
    writeFileSync(join(dest, 'src', file), text);
  }
}
const runtime = readFileSync(join(native, 'crates/mapleocr-core/src/runtime.rs'), 'utf8');
provenance.files['crates/mapleocr-core/src/runtime.rs'] = hash(runtime);
function item(start) {
  let i = runtime.indexOf(start);
  if (i < 0) throw Error('Missing native item: ' + start);
  const begin = i;
  i = runtime.indexOf('{', i);
  let depth = 1;
  for (i++; i < runtime.length && depth; i++) {
    if (runtime[i] === '{') depth++;
    else if (runtime[i] === '}') depth--;
  }
  return runtime.slice(begin, i);
}
const names = [
  'anchor_matched',
  'detect_minimap_layout',
  'layout_from_calibration',
  'is_text_only_panel',
  'panel_fill',
  'detect_text_only_header',
  'text_only_control_left',
  'text_only_roi',
  'configure_minimap_layout',
  'gray_border',
  'gray_fill',
  'expanded_body_present',
  'detect_compact_panel',
  'compact_geometry_valid',
  'verify_cached_minimap_anchor',
  'minimap_anchor_rect',
  'apply_compact_map_roi',
];
const geometry =
  '// Generated from native runtime.rs; see provenance.json. MIT.\nuse mapleocr_layout::{Calibration,AnchorTemplates,FixSource,MATCH_THRESHOLD};\nuse mapleocr_imgproc::{BgraView,Gray,Rect,ncc_search_stats};\n#[derive(Clone,Copy,Debug,Default,PartialEq,Eq)]\n' +
  item('enum MinimapLayout') +
  '\n' +
  item('impl MinimapLayout') +
  '\n' +
  names.map((n) => item('fn ' + n + '(')).join('\n\n');

// Browser captures need one small geometry adaptation.  In a text-only
// header the title is dark text on a light strip, while the WORLD control is
// the coloured block at the right.  The native helper's dark-pixel fallback
// can mistake a long title glyph for that boundary and clip the ROI.  Keep
// the native runtime untouched and replace only the browser-generated copy.
const browserControlStart = geometry.indexOf('fn text_only_control_left(');
const browserControlEnd = geometry.indexOf('fn text_only_roi(', browserControlStart);
if (browserControlStart < 0 || browserControlEnd < 0)
  throw Error('Could not locate text-only browser geometry function.');
const browserControl = `fn text_only_control_left(panel: Rect, frame: BgraView<'_>) -> Option<u32> {
    let start = panel.w.saturating_sub((panel.w as f32 * 0.35) as u32);
    // The minimize/expand controls have horizontal dark borders. A title
    // glyph never forms a long run on one row, so this detects gray themes as
    // well as the coloured WORLD button without using title text as geometry.
    let y0 = (panel.h / 3).max(1);
    let y1 = (panel.h * 5 / 6).max(y0 + 1).min(panel.h);
    let min_run = (panel.h / 3).max(8);
    for y in y0..y1 {
        let mut run = 0u32;
        for x in start..panel.w {
            let px = frame.pixel((panel.x + x as i32) as u32, (panel.y + y as i32) as u32);
            let max = px[0].max(px[1]).max(px[2]);
            if max < 120 {
                run += 1;
                // A real control border is wider than a single anti-aliased
                // glyph run (the long Guild Headquarters title has a six-
                // pixel dark run before the actual buttons).
                if run >= min_run { return Some(x + 1 - run); }
            } else {
                run = 0;
            }
        }
    }

    // Fallback for themes with antialiased button borders: use the coloured
    // WORLD block, requiring a contiguous run of columns.
    let threshold = (panel.h / 3).max(4);
    let mut run = 0u32;
    for x in start..panel.w {
        let coloured = (0..panel.h).filter(|&y| {
            let px = frame.pixel((panel.x + x as i32) as u32, (panel.y + y as i32) as u32);
            let max = px[0].max(px[1]).max(px[2]);
            let min = px[0].min(px[1]).min(px[2]);
            max.saturating_sub(min) >= 30
        }).count() as u32;
        if coloured >= threshold {
            run += 1;
            if run >= 3 { return Some(x + 1 - run); }
        } else {
            run = 0;
        }
    }
    None
}

`;
const browserGeometry =
  geometry.slice(0, browserControlStart) + browserControl + geometry.slice(browserControlEnd);
mkdirSync(join(out, 'src'), { recursive: true });
writeFileSync(join(out, 'src/native_geometry.rs'), browserGeometry);
copyFileSync(join(native, 'LICENSE'), join(out, 'NATIVE-LICENSE'));
writeFileSync(join(out, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
console.log('Prepared unchanged native algorithms plus isolated Worker portability adaptation.');
