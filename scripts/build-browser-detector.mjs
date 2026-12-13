import { execFileSync } from 'node:child_process';
import { mkdirSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const dest = join(root, 'apps/web/public/browser-detector');
mkdirSync(dest, { recursive: true });
execFileSync(process.execPath, ['scripts/prepare-browser-native.mjs'], {
  cwd: root,
  stdio: 'inherit',
});
execFileSync(
  'cargo',
  [
    'build',
    '--release',
    '--locked',
    '--target',
    'wasm32-unknown-unknown',
    '--lib',
    '--manifest-path',
    'packages/browser-detector/rust/Cargo.toml',
  ],
  { cwd: root, stdio: 'inherit' },
);
copyFileSync(
  join(
    root,
    'packages/browser-detector/rust/target/wasm32-unknown-unknown/release/maple_browser_detector.wasm',
  ),
  join(dest, 'detector.wasm'),
);
// Browser calibration is independent of %LOCALAPPDATA%/mapleocr. The real 1x
// capture proved the old exported WORLD template was scenery; use the measured
// button fixture, without rewriting the native user's profiles.
const browserAssetsPath = join(dest, 'assets.json');
const browserAssets = JSON.parse(readFileSync(browserAssetsPath, 'utf8'));
// Calibration exports may contain the native user's historical name-sized
// override. Browser names use detected HUD cell boundaries; retain only a
// generic seed here, with no particular player's measurements or spelling.
browserAssets.layout = browserAssets.layout.replace(
  /(  character_name:[^\n]*\n)[\s\S]*?(    recognizer:)/,
  '$1    anchor: status_lv\n    # Seed only; browser_geometry derives the complete identity cell.\n    rect: [69, 9.5, 101, 14]\n$2',
);
const override = JSON.parse(
  readFileSync(join(root, 'packages/browser-detector/calibration-overrides.json'), 'utf8'),
);
const profile = browserAssets.profiles.find((p) => Math.abs(p.scale - override.scale) < 0.001);
if (!profile) throw Error('Missing browser calibration profile for the verified override.');
Object.assign(profile.images, override.images);
for (const name of override.remove) delete profile.images[name];
writeFileSync(browserAssetsPath, JSON.stringify(browserAssets));
copyFileSync(join(root, 'external/mpl-ocr/LICENSE'), join(dest, 'NATIVE-LICENSE.txt'));
copyFileSync(
  join(root, 'node_modules/tesseract.js/dist/worker.min.js'),
  join(dest, 'worker.min.js'),
);
copyFileSync(
  join(root, 'node_modules/tesseract.js/LICENSE.md'),
  join(dest, 'TESSERACT-JS-LICENSE.txt'),
);
copyFileSync(
  join(root, 'node_modules/tesseract.js-core/LICENSE'),
  join(dest, 'TESSERACT-CORE-LICENSE.txt'),
);
for (const name of readdirSync(join(root, 'node_modules/tesseract.js-core'))) {
  if (name.endsWith('.wasm') || name.endsWith('.wasm.js'))
    copyFileSync(join(root, 'node_modules/tesseract.js-core', name), join(dest, name));
}
copyFileSync(join(root, 'eng.traineddata'), join(dest, 'eng.traineddata'));
writeFileSync(
  join(dest, 'OCR-NOTICE.txt'),
  'Tesseract.js / Tesseract WASM / English traineddata: Apache-2.0. mpl-ocr reusable algorithms: MIT; NATIVE-LICENSE.txt included. Calibration templates and GDI font atlases are developer-generated local proof-of-concept assets.\n',
);
console.log('Browser bundle ready; no native executable is shipped to the browser.');
