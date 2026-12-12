import type { MapLocation, OcrBox, OcrDiagnostics } from '@maple-voice/shared';
import { matchMapName } from './mapDictionary';
import { MplOcrProvider, type MplOcrReading, type MplOcrStatus } from './mplOcrProvider';

type Listener = (location: MapLocation) => void;

const EMPTY: MapLocation = { mapName: null, characterName: null, confidence: null, status: 'idle', observedAt: null, source: null, mapState: 'unavailable', characterState: 'unavailable', pendingMapName: null, pendingCharacterName: null, stabilityCount: 0, lastConfirmedAt: null, failureClass: 'none', ocrProvider: 'none', nativeConnection: 'disconnected' };
const COMMON_LABELS = new Set(['hp', 'mp', 'exp', 'world', 'channel', 'maple story', 'maplestory', 'map voice', 'quest', 'mini map']);
const MAP_CONFIRM_FRAMES = 3;
const CHARACTER_CONFIRM_FRAMES = 2;
// The native layout has been visually verified against the bottom LV/HP/MP HUD.
// WinOCR reports 0.50 for this calibrated crop, so require that floor plus
// repeated identical readings before treating a character as confirmed.
const NATIVE_CHARACTER_MIN_CONFIDENCE = 0.5;
const STALE_AFTER_MS = 15_000;

export function normalizeOcrText(value: string) {
  return value.replace(/[|{}[\]<>]/g, ' ').replace(/[^\p{L}\p{N} _.'()&:-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function chooseOcrCandidate(text: string, kind: 'map' | 'character') {
  const max = kind === 'map' ? 96 : 24;
  return text.split(/\r?\n/).map(normalizeOcrText).map((line) => line.replace(/^[-–—•·]+\s*/, '').trim()).filter((line) => line.length >= (kind === 'map' ? 3 : 2) && line.length <= max).filter((line) => !COMMON_LABELS.has(line.toLowerCase())).filter((line) => /[\p{L}\p{N}]/u.test(line)).find((line) => !/^\d+$/.test(line)) ?? null;
}

function uniqueLines(text: string) { return [...new Set(text.split(/\r?\n/).map(normalizeOcrText).filter((line) => line.length >= 3))]; }

function readMap(text: string) {
  const lines = uniqueLines(text);
  const fragments = lines.flatMap((line) => {
    const parts = line.split(':').map((part) => part.trim()).filter(Boolean);
    const words = line.split(/\s+/).filter(Boolean);
    const windows = words.flatMap((_, index) => [words.slice(index, index + 10).join(' '), words.slice(index, index + 8).join(' ')]);
    return [line, ...parts, ...windows];
  });
  const candidates = [...fragments, ...fragments.flatMap((line, index) => fragments.slice(index + 1).map((next) => `${line} : ${next}`))];
  let best: ReturnType<typeof matchMapName> | null = null;
  for (const candidate of candidates) { const result = matchMapName(candidate); if (!best || result.similarity > best.similarity) best = result; }
  return { candidate: best?.name ?? null, similarity: best?.similarity ?? 0, reason: best?.reason ?? 'no map text candidate' };
}

/**
 * Native mpl-ocr already separates the minimap's region and map-name lines.
 * The browser dictionary is intentionally only a validation/canonicalization
 * layer; it can lag behind a Classic map pack.  Permit a well-formed native
 * label to enter the normal three-frame stabilizer when it is not catalogued,
 * while rejecting obvious OCR/status placeholders.
 */
function plausibleNativeMapLabel(region: string, name: string) {
  const cleanRegion = normalizeOcrText(region);
  const cleanName = normalizeOcrText(name);
  if (cleanRegion.length < 3 || cleanRegion.length > 64 || cleanName.length < 3 || cleanName.length > 96) return false;
  const label = /^[\p{L}\p{N}][\p{L}\p{N} .,&'()<>-]*$/u;
  if (!label.test(cleanRegion) || !label.test(cleanName)) return false;
  // These are status/error strings, not map titles. Keep this list narrow so
  // legitimate new map names remain eligible for repeated native validation.
  if (/\b(?:not a|unknown|empty|no map|map name)\b/i.test(cleanName)) return false;
  // An uncatalogued fallback must still carry a Maple-style variant marker.
  // This protects against accepting an incomplete line such as `Rocky Road`
  // while allowing new numbered rooms such as `Remains I` through the normal
  // three-frame gate.
  if (!/\s+(?:[IVX]+|<[^<>]{2,32}>)$/i.test(cleanName)) return false;
  return true;
}

export function verifyNativeMapReading(reading: Pick<MplOcrReading, 'engine' | 'confidence' | 'value'>) {
  if (reading.engine !== 'winocr' && reading.engine !== 'cache') return { candidate: null, similarity: 0, reason: `unverified engine ${reading.engine}` };
  if (reading.value.type !== 'map' || typeof reading.value.name !== 'string') return { candidate: null, similarity: 0, reason: 'native value is not a structured map' };
  const name = normalizeOcrText(reading.value.name);
  if (!name) return { candidate: null, similarity: 0, reason: 'native map name is empty' };
  const region = typeof reading.value.region === 'string' ? reading.value.region : '';
  // Compact/text-only headers can clip an angle-bracket room suffix.  Only a
  // structured native reading with a non-empty region may use the explicit
  // variant-family fallback; it still enters the normal three-frame gate and
  // never guesses which numbered room is active.
  const match = matchMapName(name, { allowVariantBase: Boolean(normalizeOcrText(region)) });
  if (!match.name) {
    if (match.reason.includes('drops an OCR Roman suffix')) {
      return { candidate: null, similarity: match.similarity, reason: `map dictionary rejected ${JSON.stringify(name)}: ${match.reason}` };
    }
    if (plausibleNativeMapLabel(region, name)) {
      return {
        candidate: name,
        similarity: 0.5,
        reason: `native structured map ${JSON.stringify(name)} is not catalogued; accepted only after three distinct observations (${match.reason})`,
      };
    }
    return { candidate: null, similarity: match.similarity, reason: `map dictionary rejected ${JSON.stringify(name)}: ${match.reason}` };
  }
  const variantFamily = match.reason.includes('unsuffixed variant family');
  return {
    candidate: match.name,
    similarity: match.similarity,
    reason: `map dictionary accepted ${match.name}: ${match.reason}; native confidence ${reading.confidence.toFixed(2)} is unchecked metadata${variantFamily ? '; three distinct observations required because the room suffix is unavailable' : ''}`,
  };
}

function readCharacter(text: string) {
  const candidate = chooseOcrCandidate(text, 'character');
  if (!candidate) return { candidate: null, reason: 'no character text candidate' };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{1,23}$/u.test(candidate)) return { candidate: null, reason: 'character contains unsupported symbols' };
  return { candidate, reason: 'character format accepted' };
}

/**
 * Validate a native character reading before it can enter the stabilizer.
 * The native layout is calibrated to the bottom HUD. At UI scale 1.0 the
 * helper deliberately uses its native-grid glyph matcher (`glyph`); at the
 * verified 1.875 path it uses Windows OCR (`winocr`). Both are trusted only
 * after the calibrated ROI and repeated-frame gate have passed.
 */
export function verifyNativeCharacterReading(reading: Pick<MplOcrReading, 'engine' | 'confidence' | 'value'>) {
  // `cache` is emitted by mpl-ocr for a settled, unchanged ROI. It is still
  // native evidence; the calibrated layout and repeated-frame gate remain in
  // force, so cached text is not accepted as a one-off identity claim.
  if (reading.engine !== 'winocr' && reading.engine !== 'glyph' && reading.engine !== 'cache') return { candidate: null, reason: `unverified engine ${reading.engine}` };
  if (reading.value.type !== 'text' || typeof reading.value.text !== 'string') return { candidate: null, reason: 'native value is not text' };
  const raw = reading.value.text.trim();
  if (!raw || !/^[\p{L}\p{N} _-]+$/u.test(raw)) return { candidate: null, reason: 'character contains unsupported symbols' };
  const parsed = readCharacter(reading.value.text);
  if (!parsed.candidate) return parsed;
  if (reading.confidence < NATIVE_CHARACTER_MIN_CONFIDENCE) return { candidate: null, reason: `confidence below ${NATIVE_CHARACTER_MIN_CONFIDENCE}` };
  return parsed;
}

function clampBox(box: OcrBox, width: number, height: number): OcrBox | null {
  const x = Math.max(0, Math.min(width - 1, Math.round(box.x))); const y = Math.max(0, Math.min(height - 1, Math.round(box.y)));
  const right = Math.max(x + 1, Math.min(width, Math.round(box.x + box.width))); const bottom = Math.max(y + 1, Math.min(height, Math.round(box.y + box.height)));
  return right - x < 4 || bottom - y < 4 ? null : { x, y, width: right - x, height: bottom - y };
}

function isOrange(data: Uint8ClampedArray, index: number) { const r = data[index]; const g = data[index + 1]; const b = data[index + 2]; return r > 185 && g > 95 && g < 215 && b < 90 && r > g * 1.15; }

function findOrangeComponents(image: ImageData) {
  const step = 2; const gridWidth = Math.ceil(image.width / step); const gridHeight = Math.ceil(image.height / step); const visited = new Uint8Array(gridWidth * gridHeight); const components: OcrBox[] = [];
  const at = (gx: number, gy: number) => gy * gridWidth + gx;
  for (let gy = 0; gy < gridHeight; gy += 1) for (let gx = 0; gx < gridWidth; gx += 1) {
    const index = at(gx, gy); if (visited[index]) continue; visited[index] = 1;
    const px = Math.min(image.width - 1, gx * step); const py = Math.min(image.height - 1, gy * step);
    if (!isOrange(image.data, (py * image.width + px) * 4)) continue;
    const queue: Array<[number, number]> = [[gx, gy]]; let head = 0; let minX = gx; let maxX = gx; let minY = gy; let maxY = gy; let count = 0;
    while (head < queue.length) { const [cx, cy] = queue[head++]; count += 1; minX = Math.min(minX, cx); maxX = Math.max(maxX, cx); minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
      for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]] as const) { if (nx < 0 || ny < 0 || nx >= gridWidth || ny >= gridHeight) continue; const ni = at(nx, ny); if (visited[ni]) continue; visited[ni] = 1; const sx = Math.min(image.width - 1, nx * step); const sy = Math.min(image.height - 1, ny * step); if (isOrange(image.data, (sy * image.width + sx) * 4)) queue.push([nx, ny]); }
    }
    const box = { x: minX * step, y: minY * step, width: (maxX - minX + 1) * step, height: (maxY - minY + 1) * step }; if (count >= 8) components.push(box);
  }
  return components;
}

function findHudBand(image: ImageData): OcrBox | undefined {
  const startY = Math.floor(image.height * 0.86);
  const minX = Math.floor(image.width * 0.05);
  const maxX = Math.floor(image.width * 0.86);
  const isHudPixel = (index: number) => {
    const r = image.data[index];
    const g = image.data[index + 1];
    const b = image.data[index + 2];
    return r < 100 && g < 110 && b < 125 && Math.max(r, g, b) - Math.min(r, g, b) < 70;
  };
  const rowScore: number[] = [];
  for (let y = startY; y < image.height; y += 2) {
    let dark = 0;
    for (let x = minX; x < maxX; x += 4) if (isHudPixel((y * image.width + x) * 4)) dark += 1;
    rowScore.push(dark / Math.max(1, Math.ceil((maxX - minX) / 4)));
  }
  const bands: Array<{ y: number; height: number; score: number }> = [];
  let bandStart = -1;
  for (let index = 0; index <= rowScore.length; index += 1) {
    const inBand = index < rowScore.length && rowScore[index] > 0.42;
    if (inBand && bandStart < 0) bandStart = index;
    if ((!inBand || index === rowScore.length) && bandStart >= 0) {
      const height = (index - bandStart) * 2;
      if (height >= 28) bands.push({ y: startY + bandStart * 2, height, score: rowScore.slice(bandStart, index).reduce((sum, value) => sum + value, 0) / Math.max(1, index - bandStart) });
      bandStart = -1;
    }
  }
  const band = bands.sort((a, b) => (b.y + b.height) - (a.y + a.height))[0];
  if (!band) return undefined;
  const y0 = Math.max(startY, band.y + Math.floor(band.height * 0.15));
  const y1 = Math.min(image.height, band.y + band.height);
  const columnScore: number[] = [];
  for (let x = minX; x < maxX; x += 2) {
    let dark = 0;
    for (let y = y0; y < y1; y += 3) if (isHudPixel((y * image.width + x) * 4)) dark += 1;
    columnScore.push(dark / Math.max(1, Math.ceil((y1 - y0) / 3)));
  }
  let bestStart = -1;
  let bestEnd = -1;
  let currentStart = -1;
  for (let index = 0; index <= columnScore.length; index += 1) {
    const inRun = index < columnScore.length && columnScore[index] > 0.55;
    if (inRun && currentStart < 0) currentStart = index;
    if ((!inRun || index === columnScore.length) && currentStart >= 0) {
      if (bestStart < 0 || index - currentStart > bestEnd - bestStart) { bestStart = currentStart; bestEnd = index; }
      currentStart = -1;
    }
  }
  if (bestStart < 0 || bestEnd - bestStart < 120) return undefined;
  return { x: minX + bestStart * 2, y: band.y, width: (bestEnd - bestStart) * 2, height: band.height };
}

function hasOpenMapTitlePanel(image: ImageData, frame: OcrBox, scale: number) {
  const x0 = Math.max(0, Math.round(frame.x + 8 * scale));
  const y0 = Math.max(0, Math.round(frame.y + 28 * scale));
  const x1 = Math.min(image.width, Math.round(frame.x + frame.width - 8 * scale));
  const y1 = Math.min(image.height, Math.round(frame.y + 118 * scale));
  let matching = 0;
  let samples = 0;
  for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) {
    const index = (y * image.width + x) * 4;
    const r = image.data[index];
    const g = image.data[index + 1];
    const b = image.data[index + 2];
    samples += 1;
    if (r >= 90 && r <= 190 && g >= 125 && g <= 215 && b >= 145 && b <= 225 && b >= g * 0.9) matching += 1;
  }
  return matching / Math.max(1, samples) > 0.18;
}

function findAnchors(image: ImageData) {
  const components = findOrangeComponents(image);
  const mapAnchor = components.filter((box) => box.y < image.height * 0.62 && box.width >= 28 && box.height >= 6 && box.width / box.height >= 1.8).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const mapScale = mapAnchor ? Math.max(0.55, Math.min(3.2, mapAnchor.width / 52)) : null;
  // The WORLD button sits near the minimap's right edge. Keep this relation
  // scale-relative so a moved/resized minimap follows the same anchor.
  const mapFrame = mapAnchor && mapScale ? clampBox({ x: mapAnchor.x - mapAnchor.width * 5, y: mapAnchor.y - mapAnchor.height * 0.7, width: mapAnchor.width * 6.15, height: mapAnchor.width * 5.25 }, image.width, image.height) : undefined;
  const hudBox = findHudBand(image);
  const characterBadge = hudBox ? components.filter((box) => box.x >= hudBox.x && box.x < hudBox.x + hudBox.width * 0.34 && box.y >= hudBox.y && box.y + box.height <= hudBox.y + hudBox.height && box.width >= 8 && box.width <= 90 && box.height >= 8 && box.height <= 48).sort((a, b) => b.width * b.height - a.width * a.height)[0] : undefined;
  // A dark strip alone can be chat or another panel. Require the orange LV
  // badge inside the same strip before treating it as the character HUD.
  const characterAnchor = hudBox && characterBadge ? hudBox : undefined;
  const scale = mapScale ?? (hudBox ? Math.max(0.55, Math.min(3.2, hudBox.height / 56)) : null);
  return { mapAnchor, mapFrame, hudBox, characterBadge, characterAnchor, scale, openMapTitle: !!(mapFrame && mapScale && hasOpenMapTitlePanel(image, mapFrame, mapScale)) };
}

/**
 * Localize Maple UI in the source frame's native pixel coordinate system.
 * This is intentionally separate from OCR so a bad crop can be diagnosed
 * without changing recognition thresholds or trusting OCR output.
 */
export function locateOcrRegions(image: ImageData) {
  const anchors = findAnchors(image);
  const mapBoxes = anchors.mapAnchor && anchors.mapFrame
    ? mapCropCandidates(anchors.mapFrame, anchors.mapAnchor, anchors.scale ?? 1, image.width, image.height, anchors.openMapTitle)
    : [];
  const characterCrop = anchors.characterAnchor
    ? cropBoxFor('character', anchors.characterAnchor, anchors.scale ?? 1, image.width, image.height)
    : null;
  return { ...anchors, mapCrop: mapBoxes[0] ?? null, characterCrop };
}

function cropBoxFor(kind: 'map' | 'character', anchor: OcrBox, scale: number, width: number, height: number) {
  return kind === 'map' ? clampBox({ x: anchor.x + 8 * scale, y: anchor.y + 30 * scale, width: Math.max(24, anchor.width - 16 * scale), height: 82 * scale }, width, height) : clampBox({ x: anchor.x + anchor.width * 0.145, y: anchor.y + anchor.height * 0.56, width: anchor.width * 0.30, height: anchor.height * 0.44 }, width, height);
}

function mapCropCandidates(frame: OcrBox, anchor: OcrBox, scale: number, width: number, height: number, open: boolean) {
  const openBox = clampBox({ x: frame.x + 8 * scale, y: frame.y + 30 * scale, width: frame.width - 16 * scale, height: 82 * scale }, width, height);
  const collapsed = clampBox({ x: frame.x + 6 * scale, y: anchor.y - 4 * scale, width: frame.width - 12 * scale, height: 32 * scale }, width, height);
  const candidates = open ? [openBox, collapsed] : [collapsed, openBox];
  return candidates.filter((box): box is OcrBox => !!box);
}

function drawNativeCrop(source: HTMLVideoElement, canvas: HTMLCanvasElement, box: OcrBox) {
  canvas.width = box.width; canvas.height = box.height; const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) return false; context.filter = 'none'; context.imageSmoothingEnabled = false; context.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height); return true;
}

function makeOcrCanvas(source: HTMLCanvasElement, target: HTMLCanvasElement, threshold: boolean) {
  const scale = 2; target.width = source.width * scale; target.height = source.height * scale; const context = target.getContext('2d', { willReadFrequently: true }); if (!context) return false; context.imageSmoothingEnabled = false; context.filter = threshold ? 'grayscale(1) contrast(1.7)' : 'grayscale(1) contrast(1.35)'; context.drawImage(source, 0, 0, target.width, target.height); context.filter = 'none';
  if (threshold) { const pixels = context.getImageData(0, 0, target.width, target.height); for (let i = 0; i < pixels.data.length; i += 4) { const value = pixels.data[i] > 145 ? 255 : 0; pixels.data[i] = value; pixels.data[i + 1] = value; pixels.data[i + 2] = value; pixels.data[i + 3] = 255; } context.putImageData(pixels, 0, 0); }
  return true;
}

function hashCanvas(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return '';
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let hash = 2166136261;
  for (let index = 0; index < pixels.length; index += 16) {
    hash ^= pixels[index];
    hash = Math.imul(hash, 16777619);
  }
  return `${canvas.width}x${canvas.height}:${hash >>> 0}`;
}

type Pending = { value: string; count: number } | null;

export class GameCaptureDetector {
  private stream: MediaStream | null = null; private video: HTMLVideoElement | null = null; private frameCanvas: HTMLCanvasElement | null = null; private cropCanvas: HTMLCanvasElement | null = null; private ocrCanvas: HTMLCanvasElement | null = null; private worker: import('tesseract.js').Worker | null = null; private timer: number | null = null; private busy = false; private listeners = new Set<Listener>(); private current: MapLocation = { ...EMPTY }; private pendingMap: Pending = null; private pendingCharacter: Pending = null; private lastMapConfirmedAt: number | null = null; private lastCharacterConfirmedAt: number | null = null; private mapCache: { hash: string; result: { text: string; confidence: number } } | null = null; private characterCache: { hash: string; result: { text: string; confidence: number } } | null = null; private nativeProvider: MplOcrProvider | null = null; private nativeStatus: MplOcrStatus = {}; private nativeMapText = ''; private nativeCharacterText = ''; private nativeMapConfidence = 0; private nativeCharacterConfidence = 0;
  private nativeMapObservation: { key: string | null; frameId: number | null; capturedAt: number | null } = { key: null, frameId: null, capturedAt: null };
  private nativeCharacterObservation: { key: string | null; frameId: number | null; capturedAt: number | null } = { key: null, frameId: null, capturedAt: null };
  private nativeMapPendingStartedAt: number | null = null;
  private nativeMapConfirmationLatencyMs: number | null = null;
  private nativeMapObservationCount = 0;
  rescanCharacter() {
    this.pendingCharacter = null;
    this.nativeCharacterObservation = { key: null, frameId: null, capturedAt: null };
    this.emit({ characterName: null, characterSource: 'ocr', characterState: 'pending', pendingCharacterName: null, characterFrameId: null, characterCapturedAt: null });
    if (!this.nativeProvider) void this.start();
  }

  subscribe(listener: Listener) { this.listeners.add(listener); listener(this.current); return () => this.listeners.delete(listener); }
  private emit(next: Partial<MapLocation>) { this.current = { ...this.current, ...next, observedAt: Date.now() }; for (const listener of this.listeners) listener(this.current); }

  async start() {
    if (this.stream || this.nativeProvider) return;
    this.emit({ status: 'capturing', source: 'ocr', ocrProvider: 'native', nativeConnection: 'connecting', nativeError: undefined, error: undefined, failureClass: 'none' });
    const native = new MplOcrProvider();
    const connected = await native.connect({
      onReading: (reading, snapshot) => this.handleNativeReading(reading, snapshot),
      onStatus: (status) => { this.nativeStatus = status; },
      onDisconnect: (message) => this.handleNativeDisconnect(message),
    });
    if (connected) {
      this.nativeProvider = native;
      this.emit({ status: 'capturing', source: 'ocr', ocrProvider: 'native', nativeConnection: 'connected', nativeError: undefined, error: undefined, failureClass: 'none', diagnostics: undefined });
      return;
    }
    native.stop();
    const message = 'Native mpl-ocr helper is unavailable. Start mapleocr.exe serve on 127.0.0.1:8765, or enter the map and character manually.';
    this.emit({ status: 'unavailable', source: null, ocrProvider: 'none', nativeConnection: 'unavailable', nativeError: message, failureClass: 'capture', error: message });
  }

  setManual(mapName: string) {
    const map = normalizeOcrText(mapName);
    if (!map) throw new Error('Enter a map name first.');
    this.nativeProvider?.stop(); this.nativeProvider = null;
    this.pendingMap = null; this.pendingCharacter = null;
    this.lastMapConfirmedAt = Date.now(); this.lastCharacterConfirmedAt = null;
    this.emit({ mapName: map, characterName: null, characterSource: null, characterFrameId: null, characterCapturedAt: null, confidence: 1, status: 'confirmed', source: 'manual', ocrProvider: 'none', nativeConnection: 'disconnected', nativeError: undefined, error: undefined, mapState: 'current', characterState: 'unavailable', pendingMapName: null, pendingCharacterName: null, stabilityCount: 3, lastConfirmedAt: this.lastMapConfirmedAt, failureClass: 'none' });
  }

  stop() { if (this.timer !== null) window.clearTimeout(this.timer); this.timer = null; this.nativeProvider?.stop(); this.nativeProvider = null; this.stream?.getTracks().forEach((track) => track.stop()); this.stream = null; this.video?.pause(); this.video = null; this.frameCanvas = null; this.cropCanvas = null; this.ocrCanvas = null; this.mapCache = null; this.characterCache = null; this.nativeMapText = ''; this.nativeCharacterText = ''; this.nativeMapConfidence = 0; this.nativeCharacterConfidence = 0; this.nativeMapObservation = { key: null, frameId: null, capturedAt: null }; this.nativeCharacterObservation = { key: null, frameId: null, capturedAt: null }; this.nativeMapPendingStartedAt = null; this.nativeMapConfirmationLatencyMs = null; this.nativeMapObservationCount = 0; void this.worker?.terminate(); this.worker = null; this.busy = false; this.emit({ status: 'stopped', ocrProvider: 'none', nativeConnection: 'disconnected', nativeError: undefined }); }
  private schedule(delay: number) { if (!this.stream) return; if (this.timer !== null) window.clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.scan(), delay); }

  private async getWorker() { if (this.worker) return this.worker; const { createWorker } = await import('tesseract.js'); this.worker = await createWorker('eng', 1, { workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js', corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0', langPath: 'https://tessdata.projectnaptha.com/4.0.0', workerBlobURL: true, logger: (message) => this.emit({ status: 'analyzing', progress: message.progress }) }); await this.worker.setParameters({ tessedit_pageseg_mode: '7' as unknown as import('tesseract.js').PSM, preserve_interword_spaces: '1', user_defined_dpi: '150' }); return this.worker; }

  private updateStable(kind: 'map' | 'character', candidate: string | null, now: number, requiredOverride?: number) {
    const current = kind === 'map' ? this.current.mapName : this.current.characterName;
    const last = kind === 'map' ? this.lastMapConfirmedAt : this.lastCharacterConfirmedAt;
    const required = requiredOverride ?? (kind === 'map' ? MAP_CONFIRM_FRAMES : CHARACTER_CONFIRM_FRAMES);
    const pending = kind === 'map' ? this.pendingMap : this.pendingCharacter;
    if (candidate) {
      if (current === candidate) {
        if (kind === 'map') { this.pendingMap = null; this.lastMapConfirmedAt = now; }
        else { this.pendingCharacter = null; this.lastCharacterConfirmedAt = now; }
        return { state: 'current' as const, pending: null, accepted: true, count: required };
      }
      const next = pending?.value === candidate ? { value: candidate, count: pending.count + 1 } : { value: candidate, count: 1 };
      if (kind === 'map') this.pendingMap = next; else this.pendingCharacter = next;
      if (next.count >= required) {
        if (kind === 'map') { this.lastMapConfirmedAt = now; this.pendingMap = null; }
        else { this.lastCharacterConfirmedAt = now; this.pendingCharacter = null; }
        return { state: 'current' as const, pending: null, accepted: true, count: next.count };
      }
      return { state: 'pending' as const, pending: next.value, accepted: false, count: next.count };
    }
    const stale = !!current && !!last && now - last < STALE_AFTER_MS; return { state: stale ? 'stale' as const : 'unavailable' as const, pending: null, accepted: false, count: 0 };
  }

  private stableView(kind: 'map' | 'character') {
    const current = kind === 'map' ? this.current.mapName : this.current.characterName;
    const state = kind === 'map' ? (this.current.mapState ?? (current ? 'current' : 'unavailable')) : (this.current.characterState ?? (current ? 'current' : 'unavailable'));
    const pending = kind === 'map' ? this.pendingMap : this.pendingCharacter;
    const required = kind === 'map' ? MAP_CONFIRM_FRAMES : CHARACTER_CONFIRM_FRAMES;
    return { state, pending: pending?.value ?? null, accepted: state === 'current', count: pending?.count ?? (state === 'current' ? required : 0) };
  }

  private observeNative(kind: 'map' | 'character', reading: MplOcrReading) {
    const state = kind === 'map' ? this.nativeMapObservation : this.nativeCharacterObservation;
    const frameId = typeof reading.frame_id === 'number' ? reading.frame_id : null;
    const capturedAt = typeof reading.captured_at === 'number' ? reading.captured_at : null;
    if (capturedAt !== null && state.capturedAt !== null && capturedAt < state.capturedAt) {
      return { distinct: false, accepted: false, reason: `ignored out-of-order observation (captured_at ${capturedAt} < ${state.capturedAt})` };
    }
    if (capturedAt === null && frameId !== null && state.frameId !== null && frameId < state.frameId) {
      return { distinct: false, accepted: false, reason: `ignored out-of-order observation (frame_id ${frameId} < ${state.frameId})` };
    }
    const key = frameId === null && capturedAt === null ? null : `${frameId ?? ''}:${capturedAt ?? ''}`;
    if (key !== null && key === state.key) return { distinct: false, accepted: false, reason: `ignored duplicate observation (${key})` };
    state.key = key;
    state.frameId = frameId;
    state.capturedAt = capturedAt;
    return { distinct: true, accepted: true, reason: 'distinct native observation' };
  }

  private nativeDimensions() {
    const [frameWidth, frameHeight] = this.nativeStatus.client_size ?? [this.current.frameWidth ?? 0, this.current.frameHeight ?? 0];
    return { frameWidth, frameHeight, scale: this.nativeStatus.ui_scale ?? this.current.captureScale ?? null };
  }

  private nativeMinimapDiagnostics(): Pick<OcrDiagnostics, 'minimapAnchor' | 'minimapAnchorScore' | 'minimapAnchorVerified' | 'minimapLastSearchAt' | 'minimapSearchMs' | 'minimapSearchCandidates' | 'minimapRejections' | 'minimapMapRoi' | 'minimapPanel' | 'minimapCandidates' | 'nativeCaptureDispatchMsTotal' | 'nativeRecognitionMs'> {
    const box = (rect: MplOcrStatus['minimap_anchor'] | MplOcrStatus['minimap_map_roi']) => rect ? { x: rect.x, y: rect.y, width: rect.w, height: rect.h } : undefined;
    return {
      minimapAnchor: box(this.nativeStatus.minimap_anchor),
      minimapAnchorScore: this.nativeStatus.minimap_anchor_score ?? null,
      minimapAnchorVerified: this.nativeStatus.minimap_anchor_verified,
      minimapLastSearchAt: this.nativeStatus.minimap_last_search_at ?? null,
      minimapSearchMs: this.nativeStatus.minimap_search_ms,
      minimapSearchCandidates: this.nativeStatus.minimap_search_candidates,
      minimapRejections: this.nativeStatus.minimap_rejections ?? [],
      minimapMapRoi: box(this.nativeStatus.minimap_map_roi),
      minimapPanel: box(this.nativeStatus.minimap_panel),
      minimapCandidates: (this.nativeStatus.minimap_candidates ?? []).map((candidate) => ({
        name: candidate.name,
        box: box(candidate.rect)!,
        score: candidate.score ?? null,
        accepted: candidate.accepted,
        rejection: candidate.rejection ?? null,
      })),
      nativeCaptureDispatchMsTotal: this.nativeStatus.capture_dispatch_ms_total,
      nativeRecognitionMs: (this.nativeStatus.recognition_ms ?? []).map((entry) => ({ roi: entry.roi, totalMs: entry.total_ms, jobs: entry.jobs })),
    };
  }

  private handleNativeDisconnect(message: string) {
    const dimensions = this.nativeDimensions();
    const diagnostics: OcrDiagnostics = {
      capturedAt: Date.now(), frameWidth: dimensions.frameWidth, frameHeight: dimensions.frameHeight, scale: dimensions.scale,
      minimapLayout: this.nativeStatus.minimap_layout,
      ...this.nativeMinimapDiagnostics(),
      rawMapText: this.nativeMapText, normalizedMapText: normalizeOcrText(this.nativeMapText), rawCharacterText: this.nativeCharacterText,
      normalizedCharacterText: normalizeOcrText(this.nativeCharacterText), mapConfidence: this.nativeMapConfidence, characterConfidence: this.nativeCharacterConfidence,
      stability: 'Native helper disconnected; last confirmed values preserved.', reasons: [`mpl-ocr WebSocket unavailable: ${message}`, 'No voice-room state is changed by OCR disconnects.'], failureClass: 'capture',
    };
    this.nativeProvider = null;
    this.emit({ status: this.current.mapName || this.current.characterName ? 'uncertain' : 'unavailable', source: this.current.mapName ? 'ocr' : null, ocrProvider: 'none', nativeConnection: 'disconnected', nativeError: message, error: message, failureClass: 'capture', mapState: this.current.mapName ? 'stale' : 'unavailable', characterState: this.current.characterName ? 'stale' : 'unavailable', pendingMapName: null, pendingCharacterName: null, diagnostics, frameWidth: dimensions.frameWidth, frameHeight: dimensions.frameHeight, captureScale: dimensions.scale });
  }

  private handleNativeReading(reading: MplOcrReading, snapshot: boolean) {
    const now = Date.now();
    const isMap = reading.roi === 'map_name';
    const value = reading.value;
    const text = value.type === 'map'
      ? [typeof value.region === 'string' ? value.region : '', typeof value.name === 'string' ? value.name : ''].filter(Boolean).join('\n')
      : value.type === 'text' && typeof value.text === 'string' ? value.text : '';
    const observation = this.observeNative(isMap ? 'map' : 'character', reading);
    // Keep the existing two-reading gate. A replayed snapshot of the same
    // frame cannot serve as a second independent character observation.
    const processCharacterObservation = !isMap && observation.accepted;
    const mapValidation = isMap ? verifyNativeMapReading(reading) : null;
    if (isMap && observation.accepted) { this.nativeMapText = text; this.nativeMapConfidence = reading.confidence; }
    else if (processCharacterObservation) { this.nativeCharacterText = text; this.nativeCharacterConfidence = reading.confidence; }

    // An unsuffixed angle-bracket family (for example `Free Market`) is a
    // deterministic base-map result, even though no particular numbered room
    // can be inferred.  Do not wait for three new frames here: mpl-ocr quite
    // correctly emits repeated cache snapshots with the same frame id, and
    // counting them would leave a valid initial map stuck in `unavailable`.
    const exactNativeMap = !!mapValidation?.candidate
      && (mapValidation.similarity === 1 || mapValidation.reason.includes('unsuffixed variant family'))
      && (reading.engine === 'winocr' || reading.engine === 'cache');
    const mapRequired = exactNativeMap ? 1 : MAP_CONFIRM_FRAMES;
    const priorPendingMap = this.pendingMap?.value ?? null;
    if (isMap && observation.accepted && mapValidation?.candidate && mapValidation.candidate !== this.current.mapName && priorPendingMap !== mapValidation.candidate) {
      this.nativeMapPendingStartedAt = now;
      this.nativeMapConfirmationLatencyMs = null;
      this.nativeMapObservationCount = 0;
    }
    const mapStable = isMap && observation.accepted
      ? this.updateStable('map', mapValidation?.candidate ?? null, now, mapRequired)
      : this.stableView('map');
    if (isMap && observation.accepted && mapValidation?.candidate && mapValidation.candidate !== this.current.mapName) {
      this.nativeMapObservationCount = mapStable.count;
      if (mapStable.accepted && this.nativeMapPendingStartedAt !== null) {
        this.nativeMapConfirmationLatencyMs = Math.max(0, now - this.nativeMapPendingStartedAt);
        this.nativeMapPendingStartedAt = null;
      }
    }
    const verifiedCharacter = !isMap ? verifyNativeCharacterReading(reading) : { candidate: null, reason: 'map reading' };
    const nativeCharacterCandidate = verifiedCharacter.candidate;
    const characterStable = !isMap && processCharacterObservation
      ? this.updateStable('character', nativeCharacterCandidate, now)
      : this.stableView('character');
    const dimensions = this.nativeDimensions();
    const mapValue = isMap ? JSON.stringify(value) : this.current.diagnostics?.nativeMapValue;
    const mapValidationText = isMap ? mapValidation?.reason : this.current.diagnostics?.mapValidation;
    const diagnostics: OcrDiagnostics = {
      capturedAt: now, frameWidth: dimensions.frameWidth, frameHeight: dimensions.frameHeight, scale: dimensions.scale,
      minimapLayout: this.nativeStatus.minimap_layout,
      ...this.nativeMinimapDiagnostics(),
      rawMapText: this.nativeMapText, normalizedMapText: normalizeOcrText(this.nativeMapText), rawCharacterText: this.nativeCharacterText,
      normalizedCharacterText: normalizeOcrText(this.nativeCharacterText), mapConfidence: this.nativeMapConfidence, characterConfidence: this.nativeCharacterConfidence,
      stability: `map=${mapStable.state}${mapStable.pending ? ` (${mapStable.count}/${mapRequired}: ${mapStable.pending})` : ''}; character=${characterStable.state}${characterStable.pending ? ` (${characterStable.count}/${CHARACTER_CONFIRM_FRAMES}: ${characterStable.pending})` : ''}`,
      nativeMapValue: mapValue, nativeMapEngine: isMap ? reading.engine : this.current.diagnostics?.nativeMapEngine,
      nativeMapFrameId: isMap ? reading.frame_id ?? null : this.current.diagnostics?.nativeMapFrameId,
      nativeMapCapturedAt: isMap ? reading.captured_at ?? null : this.current.diagnostics?.nativeMapCapturedAt,
      nativeMapPublishedAt: isMap ? reading.published_at ?? null : this.current.diagnostics?.nativeMapPublishedAt,
      nativeMapSnapshot: isMap ? snapshot : this.current.diagnostics?.nativeMapSnapshot,
      nativeReadingMs: isMap ? reading.ms : this.current.diagnostics?.nativeReadingMs,
      nativeCaptureToPublishMs: isMap && reading.captured_at != null && reading.published_at != null ? Math.max(0, (reading.published_at - reading.captured_at) / 10_000) : this.current.diagnostics?.nativeCaptureToPublishMs,
      nativeReceivedAt: isMap ? now : this.current.diagnostics?.nativeReceivedAt,
      mapConfirmationLatencyMs: isMap ? this.nativeMapConfirmationLatencyMs : this.current.diagnostics?.mapConfirmationLatencyMs,
      mapObservationCount: isMap ? this.nativeMapObservationCount : this.current.diagnostics?.mapObservationCount,
      mapValidation: mapValidationText,
      reasons: [`mpl-ocr ${reading.engine} reading${snapshot ? ' (snapshot)' : ''} for ${reading.roi}; ${reading.ms.toFixed(2)} ms.`, ...(isMap ? [`Native map value ${mapValue ?? '—'}; frame_id=${reading.frame_id ?? '—'}; captured_at=${reading.captured_at ?? '—'}; published_at=${reading.published_at ?? '—'}.`, `Native capture→publish: ${reading.captured_at != null && reading.published_at != null ? `${((reading.published_at - reading.captured_at) / 10_000).toFixed(2)} ms` : 'unavailable'}; frontend receipt: ${now}.`, `Observation: ${observation.reason}.`] : [])], failureClass: 'none',
    };
    if (isMap) {
      if (mapValidation?.candidate && observation.accepted) diagnostics.reasons.push(`Map candidate accepted for stabilization: ${mapValidation.candidate} (${mapValidation.reason}; ${mapRequired} distinct observation${mapRequired === 1 ? '' : 's'} required).`);
      else diagnostics.reasons.push(`Map candidate rejected: ${mapValidation?.reason ?? 'no native map validation'}; native confidence ${Math.round(this.nativeMapConfidence * 100)}% is not the dictionary result.`);
    } else if (nativeCharacterCandidate) diagnostics.reasons.push(`Character candidate accepted for stabilization from the verified bottom-HUD ROI: ${nativeCharacterCandidate} (${CHARACTER_CONFIRM_FRAMES} consistent readings required).`);
    else diagnostics.reasons.push(`Character candidate rejected: ${verifiedCharacter.reason}; native confidence ${Math.round(this.nativeCharacterConfidence * 100)}% (minimum ${Math.round(NATIVE_CHARACTER_MIN_CONFIDENCE * 100)}%).`);
    if (isMap && mapStable.state === 'pending') diagnostics.failureClass = 'stability';
    else if (isMap && !mapValidation?.candidate) diagnostics.failureClass = 'validation';
    else if (!isMap && characterStable.state === 'pending') diagnostics.failureClass = 'stability';
    else if (!isMap && !nativeCharacterCandidate) diagnostics.failureClass = 'validation';
    const hiddenMap = isMap && value.type === 'hidden';
    if (hiddenMap) {
      this.nativeMapPendingStartedAt = null;
      this.nativeMapObservationCount = 0;
    }
    const acceptedMap = hiddenMap ? null : isMap && mapStable.accepted && mapValidation?.candidate ? mapValidation.candidate : this.current.mapName;
    const acceptedCharacter = !isMap && characterStable.accepted && nativeCharacterCandidate ? nativeCharacterCandidate : this.current.characterName;
    this.emit({
      mapName: acceptedMap, characterName: acceptedCharacter, characterSource: 'ocr', confidence: this.nativeMapConfidence || null,
      characterFrameId: !isMap && observation.accepted ? reading.frame_id : this.current.characterFrameId,
      characterCapturedAt: !isMap && observation.accepted ? reading.captured_at : this.current.characterCapturedAt,
      status: mapStable.state === 'current' ? 'confirmed' : 'uncertain', source: 'ocr', ocrProvider: 'native', nativeConnection: 'connected', nativeError: undefined, error: undefined, rawText: `map: ${this.nativeMapText.trim()}\n\ncharacter: ${this.nativeCharacterText.trim()}`,
      frameWidth: dimensions.frameWidth, frameHeight: dimensions.frameHeight, captureScale: dimensions.scale, mapState: mapStable.state, characterState: characterStable.state,
      pendingMapName: mapStable.pending, pendingCharacterName: characterStable.pending, stabilityCount: Math.max(mapStable.count, characterStable.count), lastConfirmedAt: isMap ? this.lastMapConfirmedAt : this.lastCharacterConfirmedAt, failureClass: diagnostics.failureClass, diagnostics,
    });
  }

  private async recognizeCrop(worker: import('tesseract.js').Worker, kind: 'map' | 'character') { if (!this.cropCanvas || !this.ocrCanvas) return { text: '', confidence: 0 }; const variants: Array<{ threshold: boolean; text: string; confidence: number }> = []; for (const threshold of [false, true]) { if (!makeOcrCanvas(this.cropCanvas, this.ocrCanvas, threshold)) continue; await worker.setParameters({ tessedit_pageseg_mode: (kind === 'character' ? '7' : '6') as unknown as import('tesseract.js').PSM, tessedit_char_whitelist: kind === 'character' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&()<>-:' }); const result = await worker.recognize(this.ocrCanvas); variants.push({ threshold, text: result.data.text, confidence: result.data.confidence / 100 }); } return variants.sort((a, b) => b.confidence - a.confidence)[0] ?? { text: '', confidence: 0 }; }

  private async scan() {
    if (!this.stream || !this.video || !this.frameCanvas || !this.cropCanvas || !this.ocrCanvas || this.busy) return;
    const width = this.video.videoWidth; const height = this.video.videoHeight; if (!width || !height) { this.emit({ status: 'uncertain', failureClass: 'capture', error: 'Shared video has no frame dimensions yet.' }); this.schedule(1500); return; }
    this.busy = true; const capturedAt = Date.now();
    try {
      this.frameCanvas.width = width; this.frameCanvas.height = height; const frameContext = this.frameCanvas.getContext('2d', { willReadFrequently: true }); if (!frameContext) throw new Error('Canvas 2D context is unavailable.'); frameContext.drawImage(this.video, 0, 0, width, height); const anchors = locateOcrRegions(frameContext.getImageData(0, 0, width, height));
      const diagnostics: OcrDiagnostics = { capturedAt, frameWidth: width, frameHeight: height, scale: anchors.scale, fullFrame: this.frameCanvas.toDataURL('image/png'), mapAnchor: anchors.mapAnchor, mapFrame: anchors.mapFrame ?? undefined, characterAnchor: anchors.characterAnchor, characterBadge: anchors.characterBadge, hudBox: anchors.hudBox, rawMapText: '', normalizedMapText: '', rawCharacterText: '', normalizedCharacterText: '', mapConfidence: null, characterConfidence: null, stability: 'No confirmed reading yet.', reasons: [], failureClass: 'none' };
      if (!anchors.scale) { diagnostics.failureClass = 'region'; diagnostics.reasons.push('No Maple orange minimap/HUD anchor was found in the captured frame.'); this.emit({ status: this.current.mapName ? 'uncertain' : 'unavailable', source: 'ocr', frameWidth: width, frameHeight: height, captureScale: null, failureClass: 'region', diagnostics, error: undefined }); return; }
      const mapBoxes = anchors.mapAnchor && anchors.mapFrame ? mapCropCandidates(anchors.mapFrame, anchors.mapAnchor, anchors.scale, width, height, anchors.openMapTitle) : []; const characterBox = anchors.characterAnchor ? cropBoxFor('character', anchors.characterAnchor, anchors.scale, width, height) : null; diagnostics.characterCrop = characterBox ?? undefined;
      if (anchors.mapFrame) diagnostics.reasons.push(`Minimap frame locked relative to WORLD anchor; title layout=${anchors.openMapTitle ? 'open' : 'collapsed'}.`);
      if (anchors.characterAnchor) diagnostics.reasons.push('Character ROI is relative to the bottom LV/HP/MP/EXP HUD band, not scenery.');
      else if (anchors.hudBox) diagnostics.reasons.push('A dark bottom band was found, but no LV badge was found inside it; character OCR was skipped.');
      if (!mapBoxes.length && !characterBox) { diagnostics.failureClass = 'region'; diagnostics.reasons.push('Anchors were found, but neither relative ROI fit inside the captured frame.'); this.emit({ status: this.current.mapName ? 'uncertain' : 'unavailable', source: 'ocr', frameWidth: width, frameHeight: height, captureScale: anchors.scale, failureClass: 'region', diagnostics }); return; }
      const worker = await this.getWorker(); let mapText = ''; let mapConfidence = 0; let characterText = ''; let characterConfidence = 0;
      let selectedMapBox: OcrBox | null = null; let bestMapScore = -1;
      for (const mapBox of mapBoxes) {
        if (!anchors.mapAnchor || !drawNativeCrop(this.video, this.cropCanvas, mapBox)) continue;
        const hash = hashCanvas(this.cropCanvas);
        const result = this.mapCache?.hash === hash ? this.mapCache.result : await this.recognizeCrop(worker, 'map');
        this.mapCache = { hash, result };
        const read = readMap(result.text);
        const score = read.similarity + result.confidence * 0.2;
        if (score > bestMapScore) { bestMapScore = score; selectedMapBox = mapBox; mapText = result.text; mapConfidence = result.confidence; diagnostics.mapCropImage = this.cropCanvas.toDataURL('image/png'); }
      }
      diagnostics.mapCrop = selectedMapBox ?? undefined;
      if (!selectedMapBox) diagnostics.reasons.push('Map anchor/ROI unavailable; map OCR was skipped.');
      if (characterBox && anchors.characterAnchor && drawNativeCrop(this.video, this.cropCanvas, characterBox)) { diagnostics.characterCropImage = this.cropCanvas.toDataURL('image/png'); const hash = hashCanvas(this.cropCanvas); const result = this.characterCache?.hash === hash ? this.characterCache.result : await this.recognizeCrop(worker, 'character'); this.characterCache = { hash, result }; characterText = result.text; characterConfidence = result.confidence; } else diagnostics.reasons.push('Character HUD anchor/ROI unavailable; character OCR was skipped.');
      const mapRead = readMap(mapText); const characterRead = readCharacter(characterText); diagnostics.rawMapText = mapText.trim(); diagnostics.normalizedMapText = normalizeOcrText(mapText); diagnostics.rawCharacterText = characterText.trim(); diagnostics.normalizedCharacterText = normalizeOcrText(characterText); diagnostics.mapConfidence = mapConfidence; diagnostics.characterConfidence = characterConfidence;
      const now = Date.now(); const mapStable = this.updateStable('map', mapRead.candidate && mapConfidence >= 0.45 ? mapRead.candidate : null, now); const characterStable = this.updateStable('character', characterRead.candidate && characterConfidence >= 0.45 ? characterRead.candidate : null, now);
      if (mapRead.candidate && mapConfidence >= 0.45) diagnostics.reasons.push(`Map candidate accepted for stabilization: ${mapRead.candidate} (${mapRead.reason}).`); else diagnostics.reasons.push(`Map candidate rejected: ${mapRead.reason}; OCR confidence ${Math.round(mapConfidence * 100)}%.`);
      if (characterRead.candidate && characterConfidence >= 0.45) diagnostics.reasons.push(`Character candidate accepted for stabilization: ${characterRead.candidate}.`); else diagnostics.reasons.push(`Character candidate rejected: ${characterRead.reason}; OCR confidence ${Math.round(characterConfidence * 100)}%.`);
      if (!mapStable.accepted && mapStable.state === 'pending') diagnostics.reasons.push(`Map change withheld until ${MAP_CONFIRM_FRAMES} consistent readings (${mapStable.count}/${MAP_CONFIRM_FRAMES}).`); diagnostics.stability = `map=${mapStable.state}${mapStable.pending ? ` (${mapStable.count}/${MAP_CONFIRM_FRAMES}: ${mapStable.pending})` : ''}; character=${characterStable.state}`; diagnostics.failureClass = !mapBoxes.length || !characterBox ? 'region' : mapStable.state === 'pending' || characterStable.state === 'pending' ? 'stability' : (mapRead.candidate || characterRead.candidate ? 'none' : 'validation');
      this.emit({ mapName: mapStable.accepted && mapRead.candidate ? mapRead.candidate : this.current.mapName, characterName: characterStable.accepted && characterRead.candidate ? characterRead.candidate : this.current.characterName, confidence: Math.max(mapConfidence, characterConfidence) || null, status: mapStable.state === 'current' ? 'confirmed' : 'uncertain', source: 'ocr', error: undefined, rawText: `map: ${mapText.trim()}\n\ncharacter: ${characterText.trim()}`, preview: diagnostics.mapCropImage, progress: 1, frameWidth: width, frameHeight: height, captureScale: anchors.scale, mapState: mapStable.state, characterState: characterStable.state, pendingMapName: mapStable.pending, pendingCharacterName: characterStable.pending, stabilityCount: Math.max(mapStable.count, characterStable.count), lastConfirmedAt: this.lastMapConfirmedAt, failureClass: diagnostics.failureClass, diagnostics });
    } catch (error) { console.error('Maple Voice OCR failed', error); this.emit({ status: this.current.mapName ? 'uncertain' : 'error', source: 'ocr', failureClass: 'ocr', error: error instanceof Error ? error.message : String(error) }); }
    finally { this.busy = false; this.schedule(document.visibilityState === 'hidden' ? 5000 : 2500); }
  }
}
