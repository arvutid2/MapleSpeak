import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { locateOcrRegions, verifyNativeCharacterReading, verifyNativeMapReading } from '../apps/web/src/gameDetection';

const root = resolve(process.cwd(), 'tests/fixtures/maple-ocr');
const expected = JSON.parse(readFileSync(resolve(root, 'florina-live.expected.json'), 'utf8')) as {
  frame: { width: number; height: number };
  map: { region: string; name: string; anchor: { x: number; y: number; width: number; height: number }; titleCrop: { x: number; y: number; width: number; height: number } };
  character: { name: string; hud: { x: number; y: number; width: number; height: number }; nameCrop: { x: number; y: number; width: number; height: number } };
};
const nativeLayouts = JSON.parse(readFileSync(resolve(root, 'native-minimap-layouts.json'), 'utf8')) as {
  frame: { width: number; height: number };
  expanded: { capture: string; mapCrop: string; characterCrop: string; layout: string; mapRaw: string; characterRaw: string };
  compact: { capture: string; headerCrop: string; mapCrop: string; characterCrop: string; worldAnchor: string; layout: string; mapRaw: string; characterRaw: string };
};
const panelFixtures = JSON.parse(readFileSync(resolve(root, 'minimap-panel-dimensions.json'), 'utf8')) as {
  frame: { width: number; height: number };
  captures: Array<{ file: string; mode: string; map: string; worldAnchor: { x: number; y: number; width: number; height: number }; panel: { x: number; y: number; width: number; height: number }; mapRoi: { x: number; y: number; width: number; height: number }; oldFixedRoi: { x: number; y: number; width: number; height: number } }>;
};

function pngSize(path: string) {
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function inside(box: { x: number; y: number; width: number; height: number }, frame: { width: number; height: number }) {
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= frame.width && box.y + box.height <= frame.height;
}

describe('Florina localization regression', () => {
  it('keeps native frame and localization boxes in the same coordinate system', () => {
    expect(expected.frame).toEqual({ width: 2560, height: 1440 });
    expect(inside(expected.map.anchor, expected.frame)).toBe(true);
    expect(inside(expected.map.titleCrop, expected.frame)).toBe(true);
    expect(inside(expected.character.hud, expected.frame)).toBe(true);
    expect(inside(expected.character.nameCrop, expected.frame)).toBe(true);
  });

  it('localizes a movable minimap anchor and bottom HUD independently of OCR', () => {
    const width = 2560;
    const height = 1440;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < data.length; index += 4) { data[index] = 220; data[index + 1] = 220; data[index + 2] = 220; data[index + 3] = 255; }
    const image = { width, height, data } as ImageData;
    const paint = (x: number, y: number, w: number, h: number, rgb: [number, number, number]) => {
      for (let py = y; py < y + h; py += 1) for (let px = x; px < x + w; px += 1) {
        const index = (py * width + px) * 4;
        data[index] = rgb[0]; data[index + 1] = rgb[1]; data[index + 2] = rgb[2]; data[index + 3] = 255;
      }
    };
    // Maple's orange WORLD button is the movable minimap anchor.
    paint(338, 14, 68, 20, [235, 170, 20]);
    // The bottom status bar is a dark, wide LV/job/HP/MP/EXP HUD band.
    paint(483, 1364, 1130, 76, [32, 38, 45]);
    paint(572, 1392, 44, 26, [235, 170, 20]);
    const regions = locateOcrRegions(image);
    expect(regions.mapAnchor).toEqual({ x: 338, y: 14, width: 68, height: 20 });
    expect(regions.mapFrame?.x).toBe(0);
    expect(regions.mapFrame?.y).toBe(0);
    expect(regions.mapFrame?.width).toBeGreaterThan(400);
    expect(regions.hudBox?.x).toBeGreaterThanOrEqual(480);
    expect(regions.hudBox?.x).toBeLessThanOrEqual(486);
    expect(regions.hudBox?.y).toBe(1364);
    expect(regions.characterCrop?.x).toBeGreaterThanOrEqual(645);
    expect(regions.characterCrop?.x).toBeLessThanOrEqual(650);
    expect(regions.characterCrop?.y).toBeGreaterThanOrEqual(1405);
    expect(regions.characterCrop?.y).toBeLessThanOrEqual(1408);
    expect(regions.characterCrop?.width).toBe(339);
  });

  it('relocalizes the minimap frame when the anchor moves across the client', () => {
    const width = 2560;
    const height = 1440;
    const positions = [[36, 36], [2070, 36], [2070, 720], [36, 720], [1180, 560]] as const;
    for (const [x, y] of positions) {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let index = 0; index < data.length; index += 4) { data[index] = 220; data[index + 1] = 220; data[index + 2] = 220; data[index + 3] = 255; }
      for (let py = y; py < y + 20; py += 1) for (let px = x; px < x + 68; px += 1) {
        const index = (py * width + px) * 4;
        data[index] = 235; data[index + 1] = 170; data[index + 2] = 20; data[index + 3] = 255;
      }
      const regions = locateOcrRegions({ width, height, data } as ImageData);
      expect(regions.mapAnchor?.x).toBe(x);
      expect(regions.mapAnchor?.y).toBe(y);
      expect(regions.mapFrame?.x).toBeLessThanOrEqual(x);
      expect(regions.mapFrame?.y).toBeLessThanOrEqual(y);
      expect((regions.mapFrame?.x ?? 0) + (regions.mapFrame?.width ?? 0)).toBeGreaterThanOrEqual(x + 68);
      expect((regions.mapFrame?.y ?? 0) + (regions.mapFrame?.height ?? 0)).toBeGreaterThanOrEqual(y + 20);
    }
  });

  it('accepts only the calibrated native character source and preserves full-name text', () => {
    expect(verifyNativeCharacterReading({ engine: 'winocr', confidence: 0.5, value: { type: 'text', text: 'MasterPaint' } })).toEqual({ candidate: 'MasterPaint', reason: 'character format accepted' });
    expect(verifyNativeCharacterReading({ engine: 'glyph', confidence: 1, value: { type: 'text', text: 'MasterPaint' } })).toEqual({ candidate: 'MasterPaint', reason: 'character format accepted' });
    expect(verifyNativeCharacterReading({ engine: 'cache', confidence: 1, value: { type: 'text', text: 'MasterPaint' } }).candidate).toBe('MasterPaint');
    expect(verifyNativeCharacterReading({ engine: 'winocr', confidence: 0.49, value: { type: 'text', text: 'MasterPaint' } }).candidate).toBeNull();
    expect(verifyNativeCharacterReading({ engine: 'winocr', confidence: 0.9, value: { type: 'text', text: 'st?rPai?t' } }).candidate).toBeNull();
  });

  it('accepts a structured native map at unchecked confidence only after dictionary validation', () => {
    const reading = { engine: 'winocr', confidence: 0.5, value: { type: 'map' as const, region: 'Victoria Road', name: 'Excavation Site III' } };
    const accepted = verifyNativeMapReading(reading);
    expect(accepted.candidate).toBe('Excavation Site III');
    expect(accepted.similarity).toBe(1);
    expect(accepted.reason).toContain('unchecked metadata');
    expect(verifyNativeMapReading({ ...reading, confidence: 0.1 }).candidate).toBe('Excavation Site III');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Not A Maple Map' } }).candidate).toBeNull();
    expect(verifyNativeMapReading({ ...reading, engine: 'tesseract' }).candidate).toBeNull();
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Ellinia' } }).candidate).toBe('Ellinia');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Excavation Site II' } }).candidate).toBe('Excavation Site II');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Excavation Site II' } }).similarity).toBe(1);
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Excavation Site <Camp>' } }).candidate).toBe('Excavation Site <Camp>');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Excavation Site <Camp>' } }).similarity).toBe(1);
    const uncatalogued = verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Remains I' } });
    expect(uncatalogued.candidate).toBe('Remains I');
    expect(uncatalogued.similarity).toBe(0.5);
    expect(uncatalogued.reason).toContain('three distinct observations');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Rocky Road Ill' } }).candidate).toBe('Rocky Road III');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Rocky Road II CIC' } }).candidate).toBe('Rocky Road II');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Rockf Road III DE' } }).candidate).toBe('Rocky Road III');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Rocky Road' } }).candidate).toBeNull();
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Victoria Road', name: 'Henesys I' } }).candidate).toBeNull();
    // Real Kerning City Subway capture: Windows OCR preserves the suffix as
    // "33" in its raw-pixel recovery pass. The dictionary canonicalizes that
    // measured glyph noise to the only matching Area 3 label, while the truly
    // truncated "Area" reading remains rejected as ambiguous.
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Kerning City Subway', name: 'Line 1 <Area 33>' } }).candidate).toBe('Line 1 <Area 3>');
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Kerning City Subway', name: 'Line 1 <Area' } }).candidate).toBeNull();
    expect(verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Hidden Street', name: 'Free Market <11>' } }).candidate).toBe('Free Market <11>');
    for (let room = 1; room <= 20; room += 1) {
      const result = verifyNativeMapReading({
        ...reading,
        value: { type: 'map' as const, region: 'Hidden Street', name: `Free Market <${room}>` },
      });
      expect(result.candidate, `Free Market room ${room}`).toBe(`Free Market <${room}>`);
      expect(result.similarity, `Free Market room ${room}`).toBe(1);
    }
    for (const room of [1, 4, 10, 12, 20]) {
      const result = verifyNativeMapReading({
        ...reading,
        value: { type: 'map' as const, region: 'Hidden Street', name: room === 4 ? 'Free Market e - 4>' : `Free Market e-${room}>` },
      });
      expect(result.candidate, `noisy Free Market room ${room}`).toBe(`Free Market <${room}>`);
    }
    const noisyFreeMarket = verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Hidden Street', name: 'Free Market e-7>' } });
    expect(noisyFreeMarket.candidate).toBe('Free Market <7>');
    expect(noisyFreeMarket.similarity).toBe(1);
    expect(noisyFreeMarket.reason).toContain('explicit numeric variant suffix');
    const clippedFreeMarket = verifyNativeMapReading({ ...reading, value: { type: 'map' as const, region: 'Hidden Street', name: 'Free Market' } });
    expect(clippedFreeMarket.candidate).toBe('Free Market');
    expect(clippedFreeMarket.similarity).toBe(0.99);
    expect(clippedFreeMarket.reason).toContain('room suffix is unavailable');
  });

  it('keeps region and map-name labels separate', () => {
    expect(expected.map.region).toBe('Florina Road');
    expect(expected.map.name).toBe('Lorang and Clang');
    expect(expected.map.region).not.toBe(expected.map.name);
    expect(expected.character.name).toBe('MasterPaint');
  });

  it('keeps real expanded and compact native crops as deterministic fixtures', () => {
    expect(nativeLayouts.frame).toEqual({ width: 2560, height: 1440 });
    expect(nativeLayouts.expanded.layout).toBe('expanded');
    expect(nativeLayouts.compact.layout).toBe('compact');

    const expandedFrame = pngSize(resolve(root, nativeLayouts.expanded.capture));
    const compactFrame = pngSize(resolve(root, nativeLayouts.compact.capture));
    expect(expandedFrame).toEqual(nativeLayouts.frame);
    expect(compactFrame).toEqual(nativeLayouts.frame);

    // These are lossless crops emitted from the native capture/calibration
    // commands, not mocked OCR output. Their side-by-side text is the input
    // contract for the layout-specific parser and ROI tests.
    expect(pngSize(resolve(root, nativeLayouts.expanded.mapCrop)).width).toBeGreaterThan(200);
    expect(pngSize(resolve(root, nativeLayouts.expanded.characterCrop)).width).toBeGreaterThan(80);
    expect(pngSize(resolve(root, nativeLayouts.compact.headerCrop)).width).toBeGreaterThan(500);
    expect(pngSize(resolve(root, nativeLayouts.compact.mapCrop)).width).toBeGreaterThan(400);
    expect(pngSize(resolve(root, nativeLayouts.compact.characterCrop)).width).toBeGreaterThan(80);
    expect(pngSize(resolve(root, nativeLayouts.compact.worldAnchor)).width).toBeGreaterThan(20);
    expect(nativeLayouts.expanded.mapRaw).toContain('Right Around Lith Harbor');
    expect(nativeLayouts.compact.mapRaw).toContain('Victoria Road : Thicket Around the Beach I');
    expect(nativeLayouts.expanded.characterRaw).toBe('MasterPaint');
    expect(nativeLayouts.compact.characterRaw).toBe('MasterPaint');
  });

  it('records real compact panel-width variation and keeps dynamic ROIs inside the panel', () => {
    expect(panelFixtures.frame).toEqual({ width: 2560, height: 1440 });
    const [shortTitle, longTitle] = panelFixtures.captures;
    expect(shortTitle.mode).toBe('compact');
    expect(longTitle.mode).toBe('compact');
    expect(shortTitle.panel.width).toBe(624);
    expect(longTitle.panel.width).toBe(646);
    expect(shortTitle.panel.width).not.toBe(longTitle.panel.width);
    for (const fixture of panelFixtures.captures) {
      expect(inside(fixture.panel, panelFixtures.frame)).toBe(true);
      expect(inside(fixture.mapRoi, fixture.panel)).toBe(true);
      expect(fixture.oldFixedRoi.x).toBeLessThanOrEqual(fixture.mapRoi.x);
    }
    expect(shortTitle.oldFixedRoi.x).toBe(-7);
  });
});
