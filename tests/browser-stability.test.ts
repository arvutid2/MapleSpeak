import { describe, it, expect } from 'vitest';
import { BrowserDetectionState } from '../apps/web/src/detection/browserState';
import { characterShapeAgrees } from '../apps/web/src/detection/browserRecognition';
import type { BrowserObservation } from '../apps/web/src/detection/browserRecognition';
// Controlled inputs test state transitions only; OCR accuracy is measured by
// scripts/benchmark-browser-detector.mjs on actual lossless frames.
const observation = (map: string | null, layout = 'expanded'): BrowserObservation => ({
  map,
  region: 'Victoria Road',
  character: 'NameFromHud',
  job: 'Assassin',
  rawMap: map ?? '',
  rawCharacter: 'NameFromHud',
  mapConfidence: 0.7,
  characterConfidence: 1,
  mapReason: 'exact dictionary match',
  characterReason: 'verified',
  localization: {
    layout: layout as 'expanded',
    localized: map !== null,
    hudVerified: true,
    scale: 1,
    tracked: true,
    frameId: 1,
    calibration: { client_size: [1366, 768], anchors: {}, rois: {} },
  },
  ocrMs: 1,
  totalMs: 1,
  memoryBytes: 1,
  mapHash: map ?? '',
  characterHash: 'name',
  settleFrames: 2,
  engine: 'tesseract-wasm',
});
const exactObservation = (map: string): BrowserObservation => ({ ...observation(map), mapConfidence: 1 });
describe('browser confirmation independently tracks real frame evidence', () => {
  it('does not count duplicate callbacks, follows A→B→A, and never promotes unavailable text', () => {
    const state = new BrowserDetectionState();
    let frame = 0;
    const send = (name: string | null, layout?: string) =>
      state.accept(observation(name, layout), ++frame, frame, frame * 150);
    send('Rocky Road II');
    state.accept(observation('Rocky Road II'), frame, frame);
    expect(state.current.mapState).not.toBe('current');
    for (let i = 0; i < 3; i++) send('Rocky Road II');
    expect(state.current.mapName).toBe('Rocky Road II');
    expect(state.current.mapState).toBe('current');
    send('Rocky Road III');
    expect(state.current.mapName).toBe('Rocky Road II');
    expect(state.current.mapState).not.toBe('current');
    for (let i = 0; i < 3; i++) send('Rocky Road III');
    expect(state.current.mapName).toBe('Rocky Road III');
    for (let i = 0; i < 4; i++) send('Rocky Road II');
    expect(state.current.mapName).toBe('Rocky Road II');
    send(null, 'hidden');
    expect(state.current.mapState).toBe('stale');
    expect(state.current.characterState).toBe('current');
  });
  it('a layout change with the same title does not invent a new map', () => {
    const state = new BrowserDetectionState();
    for (let i = 1; i <= 4; i++) state.accept(observation('Henesys'), i, i, 150 * i);
    const current = state.current.mapName;
    state.accept(observation('Henesys', 'compact'), 5, 5, 750);
    expect(state.current.mapName).toBe(current);
    expect(state.current.mapState).toBe('current');
  });
  it('confirms an exact dictionary map after two distinct frames', () => {
    const state = new BrowserDetectionState();
    state.accept(exactObservation('Henesys'), 1, 1, 150);
    expect(state.current.mapState).toBe('pending');
    state.accept(exactObservation('Henesys'), 2, 2, 300);
    expect(state.current.mapState).toBe('current');
  });
  it('does not wait for identical background pixels when validated text is stable', () => {
    const state = new BrowserDetectionState();
    // Measured live header: raw "Excavation Site ll", exact dictionary result,
    // confidence .60, different hashes as scenery behind the strip animates.
    const reading = (name: string, hash: string): BrowserObservation => ({
      ...observation(name, 'compact'), mapConfidence: 0.6, mapHash: hash,
    });
    state.accept(reading('Excavation Site II', 'a'), 1, 100, 100);
    state.accept(reading('Excavation Site II', 'b'), 2, 200, 200);
    expect(state.current).toMatchObject({ mapName: 'Excavation Site II', mapState: 'current' });
    state.accept(reading('Excavation Site III', 'c'), 3, 300, 300);
    expect(state.current).toMatchObject({ mapName: 'Excavation Site II', mapState: 'pending' });
    state.accept(reading('Excavation Site III', 'd'), 4, 400, 400);
    expect(state.current).toMatchObject({ mapName: 'Excavation Site III', mapState: 'current' });
    state.accept(reading('Excavation Site II', 'e'), 5, 500, 500);
    state.accept(reading('Excavation Site II', 'f'), 6, 600, 600);
    expect(state.current).toMatchObject({ mapName: 'Excavation Site II', mapState: 'current' });
  });
  it('requires bitmap agreement before accepting weak high-resolution OCR', () => {
    expect(characterShapeAgrees('M?st?rPai?t', 'MasterPaint')).toBe(true);
    expect(characterShapeAgrees('M?st?rPai?t', 'MasterFaint')).toBe(false);
    expect(characterShapeAgrees('???????????', 'MasterPaint')).toBe(false);
  });
});
