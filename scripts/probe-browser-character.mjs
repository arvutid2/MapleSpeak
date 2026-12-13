// Explicit offline diagnostic over a saved REAL native frame. No game inputs,
// expected-name substitution, native configuration writes or threshold changes.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5173');
  const results = await page.evaluate(async () => {
    const { WasmDetector } = await import('/src/detection/wasmDetector.ts');
    const { createBrowserOcr } = await import('/src/detection/browserRecognition.ts');
    const ocr = await createBrowserOcr();
    const image = new Image();
    image.src = '/@fs/E:/Maplespeak/.local/browser-poc/live-20261213-native/0001_full.png';
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height),
      ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height);
    const source = await (await fetch('/browser-detector/assets.json')).json();
    const rows = [];
    // Compare the captured 1x WORLD calibration against the independently working
    // high-resolution native template reduced to the measured 1x UI raster.
    const live = new Image();
    live.src =
      '/@fs/E:/Maplespeak/.local/browser-poc/live-20261213-browser-1366-panel-verified/frame.png';
    await live.decode();
    const lc = new OffscreenCanvas(live.width, live.height);
    lc.getContext('2d').drawImage(live, 0, 0);
    const la = structuredClone(source);
    for (const name of ['minimap_world', 'minimap_world_gray']) {
      const g = la.profiles[1].images[name],
        src = new OffscreenCanvas(g.width, g.height),
        rgba = new Uint8ClampedArray(g.width * g.height * 4);
      g.data.forEach((v, i) => {
        rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
      });
      src.getContext('2d').putImageData(new ImageData(rgba, g.width, g.height), 0, 0);
      const w = Math.round(g.width / 1.875),
        h = Math.round(g.height / 1.875),
        dst = new OffscreenCanvas(w, h),
        dc = dst.getContext('2d');
      dc.drawImage(src, 0, 0, w, h);
      const data = dc.getImageData(0, 0, w, h).data;
      la.profiles[0].images[name] = {
        width: w,
        height: h,
        data: Array.from({ length: w * h }, (_, i) => data[i * 4]),
      };
    }
    const lcore = await WasmDetector.create(),
      lb = new TextEncoder().encode(JSON.stringify(la));
    lcore.input(lb, (p) => lcore.wasm.init(p, lb.length));
    const lr = lcore.detect(lc.getContext('2d').getImageData(0, 0, live.width, live.height));
    rows.push({
      variant: 'validated-world-source',
      layout: lr.layout,
      anchor: lr.calibration.anchors.minimap_world,
      roi: lr.calibration.rois.map_name,
      character: lr.readings.character_name.text,
      map: lr.readings.map_name.text,
    });
    for (const variant of ['current', 'bold-atlas', 'source-margin']) {
      const core = await WasmDetector.create();
      const assets = structuredClone(source);
      if (variant === 'bold-atlas') assets.fonts[0] = assets.fonts[1];
      // The measured name touches the top/left of the old source ROI. Padding
      // AFTER extraction cannot recover antialiasing just outside that boundary.
      if (variant === 'source-margin')
        assets.layout = assets.layout.replace(
          /(  character_name:[\s\S]*?rect: )\[[^\]]+\]/,
          '$1[52.4, 7.5, 72.8, 15]',
        );
      const bytes = new TextEncoder().encode(JSON.stringify(assets));
      core.input(bytes, (p) => core.wasm.init(p, bytes.length));
      const r = core.detect(pixels);
      const name = r.readings.character_name;
      const ocrReadings = [];
      for (const psm of ['7', '13']) {
        await ocr.setParameters({
          tessedit_pageseg_mode: psm,
          tessedit_char_whitelist:
            'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-',
        });
        const p = name.prepared,
          c = new OffscreenCanvas(p.width, p.height);
        c.getContext('2d').putImageData(
          new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height),
          0,
          0,
        );
        const r = await ocr.recognize(await c.convertToBlob({ type: 'image/png' }));
        ocrReadings.push({ psm, text: r.data.text.trim(), confidence: r.data.confidence });
      }
      rows.push({
        variant,
        text: name.text,
        confidence: name.confidence,
        roi: name.roi,
        ocrReadings,
        prepared: name.prepared,
      });
    }
    await ocr.terminate();
    return rows;
  });
  for (const r of results) {
    writeFileSync(`.local/browser-poc/character-probe-${r.variant}.json`, JSON.stringify(r));
    console.log(
      JSON.stringify({
        ...r,
        prepared: r.prepared ? { width: r.prepared.width, height: r.prepared.height } : null,
      }),
    );
  }
} finally {
  await browser.close();
}
