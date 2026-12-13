import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const root = resolve(import.meta.dirname, '..'),
  dir = join(root, '.local/browser-poc');
mkdirSync(dir, { recursive: true });
const fixtures = JSON.parse(
  readFileSync(join(root, 'tests/fixtures/browser-detector/manifest.json'), 'utf8'),
).fixtures.filter(
  (f) => f.split === (process.argv.includes('--holdout') ? 'heldout' : 'development'),
);
// Never silently reduce the test corpus when a local capture is absent/changed.
for (const fixture of fixtures) {
  const hash = createHash('sha256')
    .update(readFileSync(join(root, fixture.path)))
    .digest('hex');
  if (hash !== fixture.sha256) throw Error(`Fixture changed: ${fixture.id}`);
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
const system = await browser.newBrowserCDPSession();
const cpuBefore = await system.send('SystemInfo.getProcessInfo');
const started = performance.now();
await page.goto('http://127.0.0.1:5173/');
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');
const results = [];
try {
  for (const { path: file, id } of fixtures) {
    const path = join(root, file).replaceAll('\\', '/');
    const row = await page.evaluate(
      async ({ path, id }) => {
        const { BrowserRecognition } = await import('/src/detection/browserRecognition.ts');
        const image = new Image();
        image.src = '/@fs/' + path;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height),
          ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height);
        const d = await BrowserRecognition.create('hybrid');
        const first = await d.recognize(pixels);
        const repeat = [];
        for (let i = 0; i < 5; i++) repeat.push(await d.recognize(pixels));
        await d.stop();
        const crop = (rect) => {
          const c = new OffscreenCanvas(rect.w, rect.h);
          c.getContext('2d').drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
          return c.convertToBlob({ type: 'image/png' }).then(
            (b) =>
              new Promise((resolve) => {
                const r = new FileReader();
                r.onload = () => resolve(r.result);
                r.readAsDataURL(b);
              }),
          );
        };
        return {
          id,
          path,
          width: image.width,
          height: image.height,
          first,
          repeat: repeat.map((r) => ({
            map: r.map,
            character: r.character,
            rawMap: r.rawMap,
            rawCharacter: r.rawCharacter,
            ms: r.totalMs,
            tracked: r.localization.tracked,
          })),
          header: await crop({ x: 0, y: 0, w: Math.min(image.width, 820), h: 140 }),
          characterCrop: await crop(first.localization.calibration.rois.character_name),
        };
      },
      { path, id },
    );
    for (const key of ['header', 'characterCrop']) {
      writeFileSync(
        join(dir, id + '-' + key + '.png'),
        Buffer.from(row[key].split(',')[1], 'base64'),
      );
      delete row[key];
    }
    const profile = row.height <= 800 ? 'scale-1.000-windowed' : null;
    try {
      const args = ['recognize', path, '--roi', 'map_name', '--roi', 'character_name', '--json'];
      if (profile)
        args.push('--anchors', join(process.env.LOCALAPPDATA, 'mapleocr/anchors', profile));
      row.native = JSON.parse(
        execFileSync(join(root, 'external/mpl-ocr/target/release/mapleocr.exe'), args, {
          cwd: root,
          encoding: 'utf8',
          timeout: 30000,
        }),
      );
    } catch (e) {
      row.nativeError = e.message;
    }
    results.push(row);
    writeFileSync(
      join(dir, process.argv.includes('--holdout') ? 'holdout-comparison.json' : 'comparison.json'),
      JSON.stringify(
        {
          source:
            'Real, lossless pre-existing MapleStory captures; not mocked OCR. No recognition templates trained on this benchmark.',
          results,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        id,
        browserMap: row.first.map,
        browserCharacter: row.first.character,
        rawMap: row.first.rawMap,
        layout: row.first.localization.layout,
        firstMs: Math.round(row.first.totalMs),
        warmMs: row.repeat.map((r) => Math.round(r.ms)),
        native: row.native?.readings?.map((r) => ({ roi: r.roi, value: r.value, ms: r.ms })),
      }),
    );
  }
  const metrics = await cdp.send('Performance.getMetrics');
  const cpuAfter = await system.send('SystemInfo.getProcessInfo');
  const cpuBase = new Map(cpuBefore.processInfo.map((p) => [p.id, p.cpuTime]));
  const cpuSeconds = cpuAfter.processInfo.reduce(
    (sum, p) => sum + Math.max(0, p.cpuTime - (cpuBase.get(p.id) ?? 0)),
    0,
  );
  const wallSeconds = (performance.now() - started) / 1000;
  writeFileSync(
    join(
      dir,
      process.argv.includes('--holdout')
        ? 'holdout-browser-process-metrics.json'
        : 'browser-process-metrics.json',
    ),
    JSON.stringify(
      {
        metrics,
        cpuSeconds,
        wallSeconds,
        oneCoreEquivalentPercent: (cpuSeconds / wallSeconds) * 100,
        scope:
          'Whole isolated Chromium process tree during fixture benchmark, including browser fixture image decoding, Worker startup and time waiting for native CLI comparison. Not an idle-gameplay CPU measurement.',
      },
      null,
      2,
    ),
  );
  await page.setContent(
    '<body style="background:#eef1f4;font:14px Arial;display:grid;grid-template-columns:1fr 1fr;gap:12px"></body>',
  );
  for (const row of results) {
    await page.evaluate(
      async (row) => {
        const card = document.createElement('section');
        card.style.background = 'white';
        const title = document.createElement('strong');
        title.textContent = row.id + ' ' + row.width + '×' + row.height;
        card.append(title);
        for (const key of ['header', 'characterCrop']) {
          const img = new Image();
          img.src = '/@fs/' + row.dir + '/' + row.id + '-' + key + '.png';
          img.style.maxWidth = '100%';
          img.style.display = 'block';
          card.append(img);
          await img.decode();
        }
        document.body.append(card);
      },
      { ...row, dir: dir.replaceAll('\\', '/') },
    );
  }
  await page.screenshot({ path: join(dir, 'contact-sheet.png'), fullPage: true });
} finally {
  await browser.close();
}
