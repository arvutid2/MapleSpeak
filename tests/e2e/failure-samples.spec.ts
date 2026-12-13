import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
test.beforeEach(async ({ page }) => {
  // These storage/worker tests use the browser-only path. Project writes have
  // separate server tests and must not clear a developer's real diagnostics.
  await page.addInitScript(() => localStorage.setItem('maple-project-failure-mirror', 'false'));
});

test('local samples persist, stay bounded, export complete images and can be deleted without uploads', async ({
  page,
}) => {
  const uploads: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST') uploads.push(r.url());
  });
  await page.goto('/');
  const result = await page.evaluate(async () => {
    // @ts-expect-error Actual production browser storage module.
    const samples = await import('/src/detection/failureSamples.ts');
    await samples.clearFailureSamples();
    const c = new OffscreenCanvas(2, 2);
    c.getContext('2d')!.fillRect(0, 0, 2, 2);
    const png = await c.convertToBlob({ type: 'image/png' });
    const now = Date.now();
    // Only storage is under test here. No fabricated OCR is used as recognition evidence.
    for (let i = 0; i < 8; i++)
      await samples.saveFailureSample({
        id: String(i),
        capturedAt: now + i,
        frameId: i,
        reason: 'manual',
        images: { frame: png, map: png },
        bytes: 0,
        observation: { rawMap: 'Controlled storage fixture' },
      });
    const rows = await samples.listFailureSamples();
    const exported = JSON.parse(await (await samples.exportFailureSamples(rows)).text());
    return {
      ids: rows.map((r: { id: string }) => r.id),
      bytes: rows.map((r: { bytes: number }) => r.bytes),
      pngSize: png.size,
      exported,
    };
  });
  expect(result.ids).toEqual(['7', '6', '5', '4', '3']);
  expect(
    result.bytes.every((n: number) => n > result.pngSize * 2 && n < result.pngSize * 2 + 2048),
  ).toBe(true);
  expect(result.exported.schema).toBe('maple-local-detection/1');
  expect(result.exported.samples[0].images.frame).toMatch(/^data:image\/png;base64,/);
  await page.reload();
  expect(
    await page.evaluate(async () => {
      // @ts-expect-error Actual production browser storage module.
      return (await (await import('/src/detection/failureSamples.ts')).listFailureSamples()).length;
    }),
  ).toBe(5);
  expect(uploads).toEqual([]);
  await page.evaluate(async () => {
    // @ts-expect-error Actual production browser storage module.
    await (await import('/src/detection/failureSamples.ts')).clearFailureSamples();
  });
  await page.reload();
  expect(
    await page.evaluate(async () => {
      // @ts-expect-error Actual production browser storage module.
      return (await (await import('/src/detection/failureSamples.ts')).listFailureSamples()).length;
    }),
  ).toBe(0);
});

test('real negative frame: worker captures only opted-in persistent failures, with exact crops', async ({
  page,
}) => {
  test.skip(
    process.env.TEST_BROWSER_IMAGES !== '1',
    'Requires the existing saved real capture corpus.',
  );
  const manifest = JSON.parse(
    readFileSync('tests/fixtures/browser-detector/manifest.json', 'utf8'),
  );
  const negative = manifest.fixtures.find(
    (r: { expected: { map: string | null } }) => r.expected.map === null,
  );
  await page.goto('/');
  const result = await page.evaluate(
    async (path) => {
      localStorage.setItem('maple-project-failure-mirror', 'true');
      // @ts-expect-error Production browser module served by Vite.
      const storage = await import('/src/detection/failureSamples.ts');
      await storage.clearFailureSamples();
      const img = new Image();
      img.src = '/@fs/' + path;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height),
        ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height);
      const worker = new Worker('/src/detection/browser.worker.ts', { type: 'module' });
      const saved: Promise<void>[] = [],
        captures: any[] = [];
      worker.addEventListener('message', ({ data }) => {
        if (data.type === 'failure_sample') {
          captures.push(data.sample);
          saved.push(storage.saveFailureSample(data.sample));
        }
      });
      const send = (data: unknown, wanted: string) =>
        new Promise<any>((ok, fail) => {
          const listen = ({ data: event }: MessageEvent) => {
            if (event.type === 'error') {
              worker.removeEventListener('message', listen);
              fail(Error(event.message));
            }
            if (event.type === wanted) {
              worker.removeEventListener('message', listen);
              ok(event);
            }
          };
          worker.addEventListener('message', listen);
          worker.postMessage(data);
        });
      let frameId = 0;
      const frame = () =>
        send(
          {
            type: 'frame',
            pixels: pixels.data.buffer.slice(0),
            width: img.width,
            height: img.height,
            frameId: ++frameId,
            capturedAt: Date.now(),
          },
          'reading',
        );
      try {
        await send({ type: 'init', collectFailures: false }, 'ready');
        const disabled = await frame();
        const before = (await storage.listFailureSamples()).length;
        worker.postMessage({ type: 'failure_capture_settings', enabled: true });
        for (let i = 0; i < 6; i++) {
          const r = await frame();
          if (r.result.map !== null) throw Error('Negative fixture unexpectedly accepted a map.');
          await new Promise((ok) => setTimeout(ok, 1100));
        }
        await Promise.all(saved);
        const rows = await storage.listFailureSamples(),
          sample = rows[0];
        const bitmap = sample ? await createImageBitmap(sample.images.frame) : null;
        const answer = {
          before,
          disabledMap: disabled.result.map,
          captures: captures.length,
          stored: rows.length,
          width: bitmap?.width,
          height: bitmap?.height,
          sourceWidth: img.width,
          sourceHeight: img.height,
          reason: sample?.reason,
          raw: sample?.observation.rawMap,
        };
        bitmap?.close();
        return answer;
      } finally {
        worker.terminate();
      }
    },
    resolve(negative.path).replaceAll('\\', '/'),
  );
  expect(result.before).toBe(0);
  expect(result.disabledMap).toBeNull();
  expect(result.captures).toBe(1);
  expect(result.stored).toBe(1);
  expect(result.width).toBe(result.sourceWidth);
  expect(result.height).toBe(result.sourceHeight);
  expect(result.reason).toBe('map-failure');
  const projectFiles = await page.evaluate(
    async () => await (await fetch('/__dev/ocr-samples')).json(),
  );
  expect(projectFiles.count).toBe(1);
  expect(projectFiles.directory.replaceAll('\\', '/')).toContain('/.local/ocr-failures-e2e');
  const { readdir } = await import('node:fs/promises');
  const files = await readdir(projectFiles.directory);
  const frame = readFileSync(
    resolve(
      projectFiles.directory,
      files.find((f) => f.endsWith('.frame.png'))!,
    ),
  );
  expect(frame.readUInt32BE(16)).toBe(result.sourceWidth);
  expect(frame.readUInt32BE(20)).toBe(result.sourceHeight);
  await page.evaluate(async () => {
    // @ts-expect-error Production browser module served by Vite.
    await (await import('/src/detection/failureSamples.ts')).clearFailureSamples();
  });
});
