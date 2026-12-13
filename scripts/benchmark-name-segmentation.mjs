import { chromium } from 'playwright';
import { resolve } from 'node:path';
const b = await chromium.launch();
try {
  const p = await b.newPage();
  await p.goto('http://127.0.0.1:5173');
  console.log(
    JSON.stringify(
      await p.evaluate(
        async ({ path, kind }) => {
          const { WasmDetector } = await import('/src/detection/wasmDetector.ts');
          const { createBrowserOcr } = await import('/src/detection/browserRecognition.ts');
          const i = new Image();
          i.src = '/@fs/' + path;
          await i.decode();
          const c = new OffscreenCanvas(i.width, i.height),
            ctx = c.getContext('2d');
          ctx.drawImage(i, 0, 0);
          const f = (await WasmDetector.create()).detect(ctx.getImageData(0, 0, i.width, i.height))
            .readings[kind];
          const o = await createBrowserOcr(),
            rows = [];
          for (const name of kind === 'character_name'
            ? ['prepared', 'nativeGrid']
            : ['prepared', 'alternate']) {
            const q = f[name];
            if (!q) continue;
            const source = new OffscreenCanvas(q.width, q.height),
              sc = source.getContext('2d');
            sc.putImageData(new ImageData(new Uint8ClampedArray(q.rgba), q.width, q.height), 0, 0);
            let x0 = q.width,
              y0 = q.height,
              x1 = 0,
              y1 = 0;
            for (let y = kind === 'map_name' ? Math.floor(q.height / 2) : 0; y < q.height; y++)
              for (let x = 0; x < q.width; x++)
                if (q.rgba[(y * q.width + x) * 4] < 128) {
                  x0 = Math.min(x, x0);
                  x1 = Math.max(x + 1, x1);
                  y0 = Math.min(y, y0);
                  y1 = Math.max(y + 1, y1);
                }
            for (const height of [24, 32, 40])
              for (const smoothing of [false, true]) {
                const w = Math.round(((x1 - x0) * height) / (y1 - y0)),
                  out = new OffscreenCanvas(w + 32, height + 32),
                  oc = out.getContext('2d');
                oc.fillStyle = 'white';
                oc.fillRect(0, 0, out.width, out.height);
                oc.imageSmoothingEnabled = smoothing;
                oc.drawImage(source, x0, y0, x1 - x0, y1 - y0, 16, 16, w, height);
                for (const psm of ['7', '13']) {
                  await o.setParameters({
                    tessedit_pageseg_mode: psm,
                    tessedit_char_whitelist:
                      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&'()<>-:",
                    user_defined_dpi: '150',
                  });
                  const r = await o.recognize(await out.convertToBlob({ type: 'image/png' }));
                  rows.push({
                    name,
                    height,
                    smoothing,
                    psm,
                    text: r.data.text.trim(),
                    confidence: r.data.confidence,
                  });
                }
              }
          }
          await o.terminate();
          return rows;
        },
        {
          path: resolve(process.argv[2]).replaceAll('\\', '/'),
          kind: process.argv[3] ?? 'character_name',
        },
      ),
      null,
      2,
    ),
  );
} finally {
  await b.close();
}
