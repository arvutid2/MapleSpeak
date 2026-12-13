// Explicit local diagnostic: decode an actual saved frame at original size,
// export the exact source/preprocessed crops, and compare the existing engines.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const path = resolve(process.argv[2]).replaceAll('\\', '/');
const out = resolve(process.argv[3] ?? '.local/browser-frame');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5173');
  const result = await page.evaluate(async (path) => {
    const { WasmDetector } = await import('/src/detection/wasmDetector.ts');
    const { BrowserRecognition, createBrowserOcr } =
      await import('/src/detection/browserRecognition.ts');
    const img = new Image();
    img.src = '/@fs/' + path;
    await img.decode();
    const canvas = new OffscreenCanvas(img.width, img.height),
      ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height);
    const core = await WasmDetector.create(),
      detected = core.detect(pixels);
    const ocr = await createBrowserOcr(),
      images = {},
      comparisons = {};
    const png = async (c) => {
      const b = await c.convertToBlob({ type: 'image/png' });
      return new Promise((ok) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.readAsDataURL(b);
      });
    };
    for (const [kind, field] of Object.entries(detected.readings)) {
      if (!field.roi) continue;
      const rect = field.roi,
        c = new OffscreenCanvas(rect.w, rect.h);
      c.getContext('2d').drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      images[kind + '-source'] = await png(c);
      if (!field.prepared) continue;
      const p = field.prepared,
        prepared = new OffscreenCanvas(p.width, p.height);
      prepared
        .getContext('2d')
        .putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height), 0, 0);
      images[kind + '-prepared'] = await png(prepared);
      const reads = [];
      for (const psm of kind === 'map_name' ? ['6', '7', '13'] : ['7', '13']) {
        await ocr.setParameters({
          tessedit_pageseg_mode: psm,
          tessedit_char_whitelist:
            kind === 'map_name'
              ? "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&'()<>-:"
              : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-',
          preserve_interword_spaces: '1',
          user_defined_dpi: '150',
        });
        const r = await ocr.recognize(await prepared.convertToBlob({ type: 'image/png' }));
        reads.push({ psm, text: r.data.text.trim(), confidence: r.data.confidence / 100 });
      }
      comparisons[kind] = reads;
      if (kind === 'map_name') {
        let start = -1;
        const lines = [];
        for (let y = 0; y <= p.height; y++) {
          let n = 0;
          if (y < p.height)
            for (let x = 0; x < p.width; x++) if (p.rgba[(y * p.width + x) * 4] < 128) n++;
          if (n >= 2 && start < 0) start = y;
          if (n < 2 && start >= 0) {
            if (y - start >= 3) lines.push([start, y]);
            start = -1;
          }
        }
        reads.push({ lineRows: lines });
        for (const [top, bottom] of lines) {
          let left = p.width,
            right = 0;
          for (let y = top; y < bottom; y++)
            for (let x = 0; x < p.width; x++)
              if (p.rgba[(y * p.width + x) * 4] < 128) {
                left = Math.min(left, x);
                right = Math.max(right, x + 1);
              }
          const w = Math.round(((right - left) * 24) / (bottom - top)),
            line = new OffscreenCanvas(w + 32, 56),
            lc = line.getContext('2d');
          lc.fillStyle = 'white';
          lc.fillRect(0, 0, line.width, line.height);
          lc.drawImage(prepared, left, top, right - left, bottom - top, 16, 16, w, 24);
          await ocr.setParameters({ tessedit_pageseg_mode: '7' });
          const r = await ocr.recognize(await line.convertToBlob({ type: 'image/png' }));
          reads.push({
            top,
            bottom,
            text: r.data.text.trim(),
            confidence: r.data.confidence / 100,
          });
        }
      }
      for (const variant of ['alternate', 'nativeGrid']) {
        const q = field[variant];
        if (!q) continue;
        const source = new OffscreenCanvas(q.width, q.height);
        source
          .getContext('2d')
          .putImageData(new ImageData(new Uint8ClampedArray(q.rgba), q.width, q.height), 0, 0);
        const scale = variant === 'nativeGrid' ? 3 : 1;
        const output = new OffscreenCanvas(q.width * scale, q.height * scale),
          oc = output.getContext('2d');
        oc.imageSmoothingEnabled = false;
        oc.drawImage(source, 0, 0, output.width, output.height);
        images[kind + '-' + variant] = await png(output);
        for (const psm of ['7', '13']) {
          await ocr.setParameters({ tessedit_pageseg_mode: psm });
          const r = await ocr.recognize(await output.convertToBlob({ type: 'image/png' }));
          reads.push({
            variant,
            psm,
            text: r.data.text.trim(),
            confidence: r.data.confidence / 100,
          });
        }
        delete field[variant];
      }
      delete field.prepared;
    }
    await ocr.terminate();
    const recognition = await BrowserRecognition.create();
    const accepted = await recognition.recognize(pixels);
    await recognition.stop();
    return { path, width: img.width, height: img.height, detected, comparisons, accepted, images };
  }, path);
  for (const [name, url] of Object.entries(result.images))
    writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  delete result.images;
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify(
      {
        detected: result.detected,
        comparisons: result.comparisons,
        accepted: {
          map: result.accepted.map,
          rawMap: result.accepted.rawMap,
          character: result.accepted.character,
          reason: result.accepted.mapReason,
        },
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
