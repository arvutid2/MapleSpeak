import { describe, expect, it } from 'vitest';
import { displayMapChannel, normalizeMapChannel, selectedMapChannel, selectedMapWorld, MAPLE_WORLDS, MAPLE_CHANNELS } from '../apps/web/src/mapVoice';

describe('map voice channel keys', () => {
  it('limits the selectable game context to Windia/Zenith and channels 1 through 40', () => {
    expect(MAPLE_WORLDS).toEqual(['Windia', 'Zenith']);
    expect(MAPLE_CHANNELS).toHaveLength(40);
    expect(selectedMapWorld('windia')).toBe('Windia');
    expect(selectedMapWorld('Zenith')).toBe('Zenith');
    expect(selectedMapWorld('Other')).toBe('');
    expect(selectedMapChannel('CH 1')).toBe('1');
    expect(selectedMapChannel('40')).toBe('40');
    expect(selectedMapChannel('0')).toBe('');
    expect(selectedMapChannel('41')).toBe('');
    expect(selectedMapChannel('any')).toBe('');
  });
  it('uses one canonical key for common channel formats', () => {
    expect(normalizeMapChannel('5')).toBe('5');
    expect(normalizeMapChannel('CH 5')).toBe('5');
    expect(normalizeMapChannel('Channel 5')).toBe('5');
    expect(normalizeMapChannel('# 5')).toBe('5');
  });

  it('keeps an empty channel as the explicit shared fallback', () => {
    expect(normalizeMapChannel('')).toBe('any');
    expect(displayMapChannel('')).toBe('');
    expect(displayMapChannel('channel 5')).toBe('CH 5');
  });
});
