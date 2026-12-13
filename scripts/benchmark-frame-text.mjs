import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5173');
  const rows = await page.evaluate(
    async (path) => {
      const { WasmDetector } = await import('/src/detection/wasmDetector.ts');
      const { createBrowserOcr } = await import('/src/detection/browserRecognition.ts');
      const img = new Image();
      img.src = '/@fs/' + path;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height),
        ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const r = (await WasmDetector.create()).detect(ctx.getImageData(0, 0, img.width, img.height));
      const ocr = await createBrowserOcr(),
        rows = [];
      for (const kind of ['map_name', 'character_name']) {
        const f = r.readings[kind],
          rect = f.roi;
        const w = f.crop.w,
          h = f.crop.h;
        const raw = new OffscreenCanvas(w, h),
          rc = raw.getContext('2d');
        rc.drawImage(img, rect.x, rect.y, w, h, 0, 0, w, h);
        for (const variant of ['raw', 'key', 'binary', 'native']) {
          const data = rc.getImageData(0, 0, w, h),
            ink = new OffscreenCanvas(w, h);
          for (let i = 0; i < data.data.length; i += 4) {
            const px = data.data.subarray(i, i + 3),
              lo = Math.min(...px),
              hi = Math.max(...px);
            const v = hi - lo >= 60 ? 0 : Math.min(255, Math.max(0, (lo - 150) * 2.5));
            if (variant !== 'raw')
              data.data.fill(variant === 'binary' ? (v >= 128 ? 0 : 255) : 255 - v, i, i + 3);
          }
          ink.getContext('2d').putImageData(data, 0, 0);
          for (const scale of [1.5, 3]) {
            let source = ink;
            if (variant === 'native') {
              source = new OffscreenCanvas(Math.round(w / r.scale), Math.round(h / r.scale));
              source.getContext('2d').drawImage(ink, 0, 0, source.width, source.height);
            }
            const output = new OffscreenCanvas(
                Math.round(source.width * scale) + 32,
                Math.round(source.height * scale) + 32,
              ),
              oc = output.getContext('2d');
            oc.fillStyle = variant === 'raw' ? '#99bac9' : 'white';
            oc.fillRect(0, 0, output.width, output.height);
            oc.imageSmoothingEnabled = false;
            oc.drawImage(source, 16, 16, output.width - 32, output.height - 32);
            await ocr.setParameters({
              tessedit_pageseg_mode: kind === 'map_name' ? '6' : '7',
              tessedit_char_whitelist:
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&'()<>-:",
              preserve_interword_spaces: '1',
            });
            const t = performance.now(),
              read = await ocr.recognize(await output.convertToBlob({ type: 'image/png' }));
            rows.push({
              kind,
              variant,
              scale,
              text: read.data.text.trim(),
              confidence: read.data.confidence,
              ms: performance.now() - t,
            });
          }
        }
      }
      await ocr.terminate();
      return rows;
    },
    resolve(process.argv[2]).replaceAll('\\', '/'),
  );
  console.log(JSON.stringify(rows, null, 2));
  writeFileSync('.local/kerning-analysis/text-benchmark.json', JSON.stringify(rows, null, 2));
} finally {
  await browser.close();
}
