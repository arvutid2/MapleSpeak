import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { matchMapName } from '../apps/web/src/mapDictionary';

type Fixture = { file: string; kind: 'map' | 'character' | 'full-window'; label: string; layout: string; nativePixels: boolean };
const root = resolve(process.cwd(), 'tests/fixtures/maple-ocr');
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as { fixtures: Fixture[] };

describe('real Maple OCR fixture manifest', () => {
  it('contains native crops for map layouts and character scales', () => {
    expect(manifest.fixtures.length).toBeGreaterThanOrEqual(11);
    for (const fixture of manifest.fixtures) {
      expect(fixture.nativePixels).toBe(true);
      expect(readFileSync(resolve(root, fixture.file)).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    }
  });

  it('maps the real fixture labels deterministically without claiming OCR success', () => {
    const mapFixtures = manifest.fixtures.filter((fixture) => fixture.kind === 'map');
    const first = mapFixtures.map((fixture) => matchMapName(fixture.label));
    const second = mapFixtures.map((fixture) => matchMapName(fixture.label));
    expect(first).toEqual(second);
    expect(first.every((result) => result.name !== null && result.similarity === 1)).toBe(true);
  });
});
