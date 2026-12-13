import type { MapLocation } from '@maple-voice/shared';
import { normalizeOcrText } from '../gameDetection';
import type { BrowserObservation } from './browserRecognition';
type State = 'current' | 'pending' | 'stale' | 'unavailable';
/** Same candidate/current/pending algorithm as GameCaptureDetector.updateStable.
 * Browser gating remains separate: no synthetic winocr provenance or change to
 * native thresholds. Distinct video frames are required, not result callbacks. */
class Field {
  value: string | null = null;
  pending: string | null = null;
  count = 0;
  last = 0;
  update(candidate: string | null, now: number, required: number): State {
    if (candidate) {
      if (candidate === this.value) {
        this.pending = null;
        this.count = required;
        this.last = now;
        return 'current';
      }
      this.count = this.pending === candidate ? this.count + 1 : 1;
      this.pending = candidate;
      if (this.count >= required) {
        this.value = candidate;
        this.pending = null;
        this.last = now;
        return 'current';
      }
      return 'pending';
    }
    this.pending = null;
    this.count = 0;
    return this.value && now - this.last < 15000 ? 'stale' : 'unavailable';
  }
}
export class BrowserDetectionState {
  private map = new Field();
  private character = new Field();
  private lastFrame = -1;
  private region = '';
  current: MapLocation = {
    mapName: null,
    characterName: null,
    confidence: null,
    status: 'idle',
    observedAt: null,
    source: null,
    mapState: 'unavailable',
    characterState: 'unavailable',
    ocrProvider: 'browser',
    detectionProvider: 'browser',
    captureConnection: 'disconnected',
  };
  accept(r: BrowserObservation, frame: number, capturedAt: number, now = Date.now()) {
    if (frame <= this.lastFrame) return this.current;
    this.lastFrame = frame;
    // Recognition already validates localization, structured text, dictionary
    // and OCR quality. Stabilize its semantic output across distinct captures,
    // not the pixel hash of a translucent header over animated game scenery.
    // The hash is still used by the recognition cache, never as a UI debounce.
    const map = r.localization.localized && r.region.trim() ? r.map : null;
    const exactMap = Boolean(map && r.mapReason.toLowerCase().includes('exact dictionary match'));
    const mapState = this.map.update(map, now, exactMap ? 2 : 3);
    const characterState = this.character.update(r.character, now, 2);
    if (map && mapState === 'current') this.region = r.region;
    const box = (r: { x: number; y: number; w: number; h: number } | undefined) =>
      r ? { x: r.x, y: r.y, width: r.w, height: r.h } : undefined;
    const failure = !r.localization.localized
      ? 'region'
      : !r.map
        ? 'validation'
        : mapState === 'pending'
          ? 'stability'
          : 'none';
    this.current = {
      ...this.current,
      mapName: this.map.value,
      characterName: this.character.value,
      characterSource: 'ocr',
      characterFrameId: frame,
      characterCapturedAt: capturedAt,
      mapState,
      characterState,
      status: mapState === 'current' ? 'confirmed' : 'uncertain',
      source: 'ocr',
      confidence: r.mapConfidence,
      observedAt: now,
      frameWidth: r.localization.calibration.client_size?.[0],
      frameHeight: r.localization.calibration.client_size?.[1],
      captureScale: r.localization.scale,
      ocrProvider: 'browser',
      captureConnection: 'connected',
      nativeConnection: 'disconnected',
      pendingMapName: this.map.pending,
      pendingCharacterName: this.character.pending,
      stabilityCount: this.map.count,
      lastConfirmedAt: this.map.last,
      failureClass: failure,
      diagnostics: {
        capturedAt: now,
        frameWidth: r.localization.calibration.client_size[0],
        frameHeight: r.localization.calibration.client_size[1],
        scale: r.localization.scale,
        rawMapText: r.rawMap,
        normalizedMapText: normalizeOcrText(r.rawMap),
        rawCharacterText: r.rawCharacter,
        normalizedCharacterText: normalizeOcrText(r.rawCharacter),
        mapConfidence: r.mapConfidence,
        characterConfidence: r.characterConfidence,
        minimapLayout: r.localization.layout,
        minimapAnchor: box(r.localization.anchor),
        minimapAnchorVerified: r.localization.localized,
        minimapAnchorScore: r.localization.anchor
          ? r.localization.calibration.anchors[
              r.localization.layout === 'expanded' ? 'minimap_caption' : 'minimap_world'
            ]?.score
          : null,
        minimapMapRoi: box(r.localization.calibration.rois.map_name),
        characterCrop: box(r.localization.calibration.rois.character_name),
        nativeMapValue: JSON.stringify({
          type: 'map',
          region: mapState === 'current' ? this.region : r.region,
          name: mapState === 'current' ? this.map.value : r.map,
        }),
        mapValidation: r.mapReason,
        stability: `map=${mapState}; character=${characterState}; consistent=${this.map.count}`,
        reasons: [
          `Browser local ${r.engine}; source frame ${frame}.`,
          r.mapReason,
          r.characterReason,
          `${r.totalMs.toFixed(1)} ms processing; ${(r.memoryBytes / 1048576).toFixed(1)} MiB WASM memory.`,
          r.localization.tracked
            ? 'Verified anchor fast path.'
            : 'Native-derived localization recovery.',
        ],
        failureClass: failure,
      },
    };
    return this.current;
  }
  rescanCharacter() {
    this.character = new Field();
    this.current = {
      ...this.current,
      characterName: null,
      characterState: 'pending',
      characterFrameId: null,
      characterCapturedAt: null,
    };
    return this.current;
  }
}
