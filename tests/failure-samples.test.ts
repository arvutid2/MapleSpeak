import { describe, expect, it } from 'vitest';
import {
  FailureCaptureGate,
  retainedFailureSamples,
  FAILURE_SAMPLE_LIMITS,
  type FailureSample,
} from '../apps/web/src/detection/failureSamples';
import type { BrowserObservation } from '../apps/web/src/detection/browserRecognition';
import { literalStructuredMap } from '../apps/web/src/detection/browserRecognition';
import { matchMapName } from '../apps/web/src/mapDictionary';
const reading = (raw = 'unknown', map: string | null = null) =>
  ({
    map,
    rawMap: raw,
    mapReason: 'unreadable',
    localization: { layout: 'compact' },
  }) as BrowserObservation;
const row = (id: string, at: number, bytes: number) =>
  ({ id, capturedAt: at, bytes }) as FailureSample;
describe('bounded local failure samples', () => {
  it('keeps literal numeric areas distinct from Roman map suffixes before native normalization', () => {
    const parsed = literalStructuredMap('Kerning City Subway :Line 1 <Area 1');
    expect(parsed?.region).toBe('Kerning City Subway');
    expect(matchMapName(parsed!.name)).toMatchObject({ name: 'Line 1 <Area 1>', similarity: 1 });
    expect(matchMapName('Line 1 <Area')).toMatchObject({ name: null });
    expect(literalStructuredMap('Kerning City Subway Line 1 <Area 1>')).toEqual({
      region: 'Kerning City Subway',
      name: 'Line 1 <Area 1>',
    });
  });
  it('recovers a compact title when OCR drops only the separator glyph', () => {
    expect(literalStructuredMap('Kerning City Subway Transfer Area')).toEqual({
      region: 'Kerning City Subway',
      name: 'Transfer Area',
    });
    expect(literalStructuredMap('Victoria Road Rocky Road II')).toEqual({
      region: 'Victoria Road',
      name: 'Rocky Road II',
    });
    expect(literalStructuredMap('Victoria Road Construction Site Moth of Kerning City')).toEqual({
      region: 'Victoria Road',
      name: 'Construction Site Moth of Kerning City',
    });
    expect(literalStructuredMap('Victoria Road The Field Lip Marth of Ellinia')).toEqual({
      region: 'Victoria Road',
      name: 'The Field Lip Marth of Ellinia',
    });
    expect(literalStructuredMap('ordinary scenery text')).toBeNull();
  });
  it('accepts the measured Happyville event map from the saved real frame', () => {
    expect(matchMapName('Happyville')).toMatchObject({ name: 'Happyville', similarity: 1 });
    expect(matchMapName('Hapmywille')).toMatchObject({ name: 'Happyville' });
  });
  it('accepts the measured Guild Headquarters registry map from the saved real frame', () => {
    expect(
      matchMapName('Guild Headquarters <Harbor Registry Offices'),
    ).toMatchObject({ name: 'Guild Headquarters <Harbor Registry Offices>', similarity: 1 });
    expect(
      literalStructuredMap('Victoria Road Guild Headquarters <Harbor Registry Offices'),
    ).toEqual({
      region: 'Victoria Road',
      name: 'Guild Headquarters <Harbor Registry Offices',
    });
  });
  it('keeps adjacent Beach Roman variants distinct after sparse OCR', () => {
    expect(matchMapName('Thicket Around the Beach Il')).toMatchObject({
      name: 'Thicket Around the Beach II',
      similarity: 1,
    });
    expect(matchMapName('Thicket Around the Beach I')).toMatchObject({
      name: 'Thicket Around the Beach I',
      similarity: 1,
    });
  });
  it('ignores brief transitions, saves persistent failures once and enforces cooldown', () => {
    const gate = new FailureCaptureGate();
    expect(gate.consider(reading(), 0)).toBe(false);
    expect(gate.consider(reading(), 4999)).toBe(false);
    expect(gate.consider(reading(), 5000)).toBe(true);
    expect(gate.consider(reading(), 70000)).toBe(false);
    expect(gate.consider(reading('different'), 64999)).toBe(false);
    expect(gate.consider(reading('different'), 65000)).toBe(true);
    gate.consider(reading('', 'Henesys'), 70000);
    expect(gate.consider(reading('new failure'), 120000)).toBe(false);
    expect(gate.consider(reading('new failure'), 125000)).toBe(true);
  });
  it('retains the newest five, caps byte usage and expires old frames', () => {
    const now = 1000000000;
    const samples = Array.from({ length: 10 }, (_, i) => row(String(i), now - i * 1000, 1024));
    expect(retainedFailureSamples(samples, now).map((s) => s.id)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
    ]);
    expect(
      retainedFailureSamples(
        samples.map((s) => ({ ...s, bytes: 8 * 1024 * 1024 })),
        now,
      ),
    ).toHaveLength(2);
    expect(
      retainedFailureSamples([row('large', now, FAILURE_SAMPLE_LIMITS.bytes + 1)], now),
    ).toEqual([]);
    expect(
      retainedFailureSamples([row('expired', now - FAILURE_SAMPLE_LIMITS.ageMs - 1, 1024)], now),
    ).toEqual([]);
  });
});
