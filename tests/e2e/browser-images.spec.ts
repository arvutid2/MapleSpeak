import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

test('real game WINDOW captures: complete HUD name and caption-offset map header', async ({
  page,
}) => {
  test.skip(
    process.env.TEST_BROWSER_IMAGES !== '1',
    'Requires the pinned actual game-window captures.',
  );
  const manifest = JSON.parse(
    readFileSync('tests/fixtures/browser-detector/live-window-regression.json', 'utf8'),
  );
  await page.goto('/');
  for (const fixture of manifest.fixtures) {
    expect(createHash('sha256').update(readFileSync(fixture.path)).digest('hex')).toBe(
      fixture.sha256,
    );
    const r = await page.evaluate(
      async (path) => {
        // @ts-expect-error Vite serves the real production browser module.
        const { BrowserRecognition } = await import('/src/detection/browserRecognition.ts');
        const image = new Image();
        image.src = '/@fs/' + path;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height),
          ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const recognizer = await BrowserRecognition.create();
        try {
          return await recognizer.recognize(ctx.getImageData(0, 0, image.width, image.height));
        } finally {
          await recognizer.stop();
        }
      },
      resolve(fixture.path).replaceAll('\\', '/'),
    );
    expect(r.map, fixture.path).toBe(fixture.expected.map);
    expect(r.localization.layout).toBe(fixture.expected.layout);
    if (fixture.expected.character) {
      expect(r.character).toBe(fixture.expected.character);
      expect(r.characterConfidence).toBeGreaterThanOrEqual(0.85);
    } else expect([null, fixture.expected.actualCharacter]).toContain(r.character);
  }
});

test('real Kerning City failure: full HUD cells, OCR, distinct-frame confirmation and bounded title', async ({
  page,
}) => {
  test.skip(process.env.TEST_BROWSER_IMAGES !== '1', 'Requires explicitly saved real game frames.');
  const manifest = JSON.parse(
    readFileSync('tests/fixtures/browser-detector/kerning-regression.json', 'utf8'),
  );
  await page.goto('/');
  for (const fixture of manifest.fixtures) {
    expect(createHash('sha256').update(readFileSync(fixture.path)).digest('hex')).toBe(
      fixture.sha256,
    );
    const r = await page.evaluate(
      async (path) => {
        // @ts-expect-error Production browser module served by Vite.
        const { BrowserRecognition } = await import('/src/detection/browserRecognition.ts');
        // @ts-expect-error Production confirmation module, no substituted readings.
        const { BrowserDetectionState } = await import('/src/detection/browserState.ts');
        const i = new Image();
        i.src = '/@fs/' + path;
        await i.decode();
        const c = new OffscreenCanvas(i.width, i.height),
          ctx = c.getContext('2d')!;
        ctx.drawImage(i, 0, 0);
        const pixels = ctx.getImageData(0, 0, i.width, i.height),
          d = await BrowserRecognition.create(),
          state = new BrowserDetectionState();
        try {
          const reads = [];
          for (let n = 1; n <= 3; n++) {
            const value = await d.recognize(pixels);
            state.accept(value, n, n * 200, n * 200);
            reads.push({
              map: value.map,
              region: value.region,
              character: value.character,
              tracked: value.localization.tracked,
            });
          }
          const core = state.current;
          return {
            reads,
            state: {
              map: core.mapName,
              mapState: core.mapState,
              character: core.characterName,
              characterState: core.characterState,
            },
            rois: core.diagnostics,
          };
        } finally {
          await d.stop();
        }
      },
      resolve(fixture.path).replaceAll('\\', '/'),
    );
    for (const reading of r.reads)
      expect(reading).toMatchObject({
        map: fixture.expected.map,
        region: fixture.expected.region,
        character: fixture.expected.character,
      });
    expect(r.reads.slice(1).every((r: { tracked: boolean }) => r.tracked)).toBe(true);
    expect(r.state).toEqual({
      map: fixture.expected.map,
      mapState: 'current',
      character: fixture.expected.character,
      characterState: 'current',
    });
    // The full name cell has margin on both sides; no over-wide scenery ROI.
    expect(r.rois.characterCrop.width).toBeGreaterThan(240);
    if(fixture.expected.layout==='expanded')expect(r.rois.minimapMapRoi.width).toBeLessThan(400);
  }
});

test('real native capture corpus: local WASM/OCR, deterministic repeats and no incorrect accepted labels', async ({
  page,
}) => {
  test.skip(
    process.env.TEST_BROWSER_IMAGES !== '1',
    'Requires the pinned local real capture corpus.',
  );
  test.setTimeout(90000);
  const manifest = JSON.parse(
    readFileSync('tests/fixtures/browser-detector/manifest.json', 'utf8'),
  );
  await page.goto('/');
  let maps = 0,
    characters = 0;
  for (const fixture of manifest.fixtures) {
    expect(createHash('sha256').update(readFileSync(fixture.path)).digest('hex'), fixture.id).toBe(
      fixture.sha256,
    );
    const readings = await page.evaluate(
      async (path) => {
        // @ts-expect-error Vite serves this actual browser module in the test.
        const { BrowserRecognition } = await import('/src/detection/browserRecognition.ts');
        const image = new Image();
        image.src = '/@fs/' + path;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height),
          ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height);
        const detector = await BrowserRecognition.create();
        try {
          const values = [];
          for (let i = 0; i < 3; i++) {
            const r = await detector.recognize(pixels);
            values.push({
              map: r.map,
              character: r.character,
              localized: r.localization.localized,
              layout: r.localization.layout,
            });
          }
          return values;
        } finally {
          await detector.stop();
        }
      },
      resolve(fixture.path).replaceAll('\\', '/'),
    );
    expect(readings[1], fixture.id + ' repeat 2').toEqual(readings[0]);
    expect(readings[2], fixture.id + ' repeat 3').toEqual(readings[0]);
    const r = readings[0];
    expect(r.localized, fixture.id).toBe(fixture.expected.map !== null);
    expect(r.layout, fixture.id).toBe(fixture.expected.layout);
    if (r.map) {
      expect(r.map, fixture.id).toBe(fixture.expected.map);
      maps++;
    }
    if (r.character) {
      expect(r.character, fixture.id).toBe(fixture.expected.character);
      characters++;
    }
  }
  const positives = manifest.fixtures.filter(
    (f: { expected: { map: string | null } }) => f.expected.map !== null,
  ).length;
  expect(maps).toBe(positives);
  expect(characters).toBe(positives);
});
