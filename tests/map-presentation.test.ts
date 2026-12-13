import { describe, it, expect } from 'vitest';
import { presentMap } from '../apps/web/src/detection/mapPresentation';
import { confirmedMapScope } from '../apps/web/src/voiceSession';
import type { MapLocation } from '@maple-voice/shared';

const location: MapLocation = {
  mapName: 'Excavation Site II', characterName: null, confidence: 0.6, status: 'confirmed',
  observedAt: 100, source: 'ocr', mapState: 'current', captureConnection: 'connected',
};
describe('one map presentation for website and overlays', () => {
  it('holds a confirmed title through pending/hidden frames and expires without changing voice evidence', () => {
    const last = { name: 'Excavation Site II', region: 'Victoria Road', at: 100 };
    const hidden: MapLocation = { ...location, mapName: null, mapState: 'unavailable', status: 'uncertain' };
    expect(presentMap(hidden, last, 200)).toMatchObject({ name: last.name, region: last.region, state: 'current' });
    expect(confirmedMapScope(hidden, 'Windia', '5')).toBeNull();
    expect(presentMap(hidden, last, 15101)).toMatchObject({ name: null, unavailable: true });
    expect(presentMap({ ...location, mapName: 'Excavation Site III' }, last, 300).name).toBe('Excavation Site III');
    expect(presentMap({ ...hidden, status: 'stopped', captureConnection: 'disconnected' }, last, 300).name).toBeNull();
  });
  it('keeps the existing title during an actual capture pause, without claiming fresh map evidence', () => {
    const last = { name: 'Excavation Site II', region: 'Victoria Road', at: 100 };
    const paused: MapLocation = { ...location, capturePaused: true, mapState: 'stale', status: 'uncertain' };
    expect(presentMap(paused, last, 60000)).toMatchObject({ name: last.name, unavailable: false });
    expect(confirmedMapScope(paused, 'Windia', '5')).toBeNull();
    expect(presentMap({ ...paused, capturePaused: false }, last, 60000).name).toBeNull();
  });
});
