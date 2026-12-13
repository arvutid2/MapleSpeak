import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const b = await chromium.launch(),
  p = await b.newPage();
await p.goto('http://127.0.0.1:5173');
try {
  const results = await p.evaluate(async () => {
    const { createBrowserOcr } = await import('/src/detection/browserRecognition.ts');
    const worker = await createBrowserOcr();
    await worker.setParameters({
      tessedit_pageseg_mode: '7',
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-',
    });
    const rows = [];
    for (const id of ['1440-proudgay', 'reference-1440-expanded', 'windowed-768-henesys']) {
      const image = new Image();
      image.src = '/@fs/E:/Maplespeak/.local/browser-poc/' + id + '-characterCrop.png';
      await image.decode();
      for (const size of [1, 2, 3, 4])
        for (const smoothing of [false, true]) {
          const canvas = new OffscreenCanvas(image.width * size + 32, image.height * size + 32),
            ctx = canvas.getContext('2d');
          ctx.fillStyle = '#30393c';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingEnabled = smoothing;
          ctx.drawImage(image, 16, 16, image.width * size, image.height * size);
          const r = await worker.recognize(await canvas.convertToBlob({ type: 'image/png' }));
          rows.push({
            id,
            size,
            smoothing,
            text: r.data.text.trim(),
            confidence: r.data.confidence,
          });
        }
    }
    await worker.terminate();
    return rows;
  });
  console.log(JSON.stringify(results, null, 2));
  writeFileSync('.local/browser-poc/text-variants.json', JSON.stringify(results, null, 2));
} finally {
  await b.close();
}
