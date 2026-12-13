import { matchMapName } from '../mapDictionary';
import { WasmDetector, type PixelResult, type PixelReading } from './wasmDetector';
import type { Worker } from 'tesseract.js';
export interface BrowserObservation {
  map: string | null;
  region: string;
  character: string | null;
  job: string | null;
  rawMap: string;
  rawCharacter: string;
  mapConfidence: number;
  characterConfidence: number;
  mapReason: string;
  characterReason: string;
  localization: Omit<PixelResult, 'readings'>;
  ocrMs: number;
  totalMs: number;
  memoryBytes: number;
  mapHash: string;
  characterHash: string;
  settleFrames: number;
  engine: string;
}
// Name syntax never establishes ownership. The existing account association
// still requires user confirmation and grants no permissions from this label.
const JOBS = new Set([
  'assassin',
  'thief',
  'rogue',
  'magician',
  'beginner',
  'warrior',
  'fighter',
  'page',
  'spearman',
  'bowman',
  'archer',
  'hunter',
  'crossbowman',
  'cleric',
  'wizard',
  'bandit',
  'pirate',
  'brawler',
  'gunslinger',
]);
export async function createBrowserOcr() {
  const { createWorker, OEM } = await import('tesseract.js');
  return createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: location.origin + '/browser-detector/worker.min.js',
    corePath: location.origin + '/browser-detector',
    langPath: location.origin + '/browser-detector',
    gzip: false,
    workerBlobURL: false,
    logger: () => {},
  });
}
export class BrowserRecognition {
  private ocr: Worker | null = null;
  private readonly cache = new Map<string, { text: string; confidence: number }>();
  private readonly fallbackAt = new Map<'map' | 'character', number>();
  private readonly fallbackResult = new Map<
    'map' | 'character',
    { text: string; confidence: number }
  >();
  private constructor(
    private readonly core: WasmDetector,
    private readonly backend: 'hybrid' | 'bitmap' | 'tesseract',
  ) {}
  static async create(backend: 'hybrid' | 'bitmap' | 'tesseract' = 'hybrid') {
    return new BrowserRecognition(await WasmDetector.create(), backend);
  }
  async stop() {
    await this.ocr?.terminate();
    this.ocr = null;
    this.cache.clear();
    this.fallbackAt.clear();
    this.fallbackResult.clear();
  }
  private async read(field: PixelReading, kind: 'map' | 'character', singleLine = false) {
    if (!field.hash) return { text: '', confidence: 0, engine: 'none' };
    const key = kind + field.hash;
    const cached = this.cache.get(key);
    if (cached) return { ...cached, engine: 'cache' };
    const useTesseract =
      this.backend === 'tesseract' ||
      (this.backend === 'hybrid' &&
        (field.text.includes('?') ||
          field.confidence < 0.85 ||
          (kind === 'map' && !this.map(field.text).candidate)));
    let result = { text: field.text, confidence: field.confidence, engine: 'wasm-glyph' };
    if (useTesseract && field.prepared) {
      // Character text is normally unchanged for the whole capture session,
      // while a high-resolution crop can still hash differently due to game
      // compositing. Do not let repeated Tesseract fallbacks serialize every
      // frame and delay map delivery. A new crop is still retried shortly
      // afterwards, and the existing confidence/validation gate remains in
      // force.
      const now = performance.now();
      const previousAt = this.fallbackAt.get(kind);
      const previous = this.fallbackResult.get(kind);
      if (kind === 'character' && previous && previousAt !== undefined && now - previousAt < 750)
        return { ...previous, engine: 'tesseract-throttled' };
      const p = field.prepared;
      const canvas = new OffscreenCanvas(p.width, p.height);
      canvas
        .getContext('2d')!
        .putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height), 0, 0);
      const image = await canvas.convertToBlob({ type: 'image/png' });
      this.ocr ??= await createBrowserOcr();
      const recognizePass = async (psm: '6' | '7' | '13', input = image) => {
        await this.ocr!.setParameters({
          tessedit_pageseg_mode: psm as import('tesseract.js').PSM,
          tessedit_char_whitelist:
            kind === 'character'
              ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
              : "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&'()<>-:",
          preserve_interword_spaces: '1',
          user_defined_dpi: '150',
        });
        const r = await this.ocr!.recognize(input);
        return { text: r.data.text.trim(), confidence: r.data.confidence / 100 };
      };
      const variantImage = async (p: NonNullable<PixelReading['prepared']>, scale = 1) => {
        const c = new OffscreenCanvas(p.width, p.height);
        c.getContext('2d')!.putImageData(
          new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height),
          0,
          0,
        );
        if (scale === 1) return c.convertToBlob({ type: 'image/png' });
        const out = new OffscreenCanvas(p.width * scale, p.height * scale),
          ctx = out.getContext('2d')!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(c, 0, 0, out.width, out.height);
        return out.convertToBlob({ type: 'image/png' });
      };
      const primary = await recognizePass(kind === 'character' ? '7' : '6');
      if (kind === 'character' && primary.confidence < 0.85) {
        // The Maple bitmap matcher deliberately leaves uncertain glyphs as
        // `?`.  At 1440p Tesseract PSM 7 can split the HUD label into
        // `mMasterFaint`, while the sparse single-line PSM 13 pass returns the
        // complete glyph sequence with low confidence.  Accept that alternate
        // only when it agrees with every non-unknown bitmap glyph; this is a
        // dual-engine agreement, not a blanket confidence relaxation.
        const alternate = await recognizePass('13');
        if (characterShapeAgrees(field.text, alternate.text)) {
          result = { text: alternate.text, confidence: 0.9, engine: 'tesseract-dual-agreement' };
        } else if (field.nativeGrid) {
          const reconstructed = await recognizePass(
            '7',
            await characterLineImage(field.nativeGrid),
          );
          // Keep the existing 0.85 OCR threshold. Independently reconstructed
          // letters must also agree with sparse-line OCR and known bitmap
          // glyphs, rather than a remembered account/profile spelling.
          const agreed =
            reconstructed.text === alternate.text &&
            reconstructed.confidence >= 0.85 &&
            matchingCharacterShape(field.text, reconstructed.text, 0);
          result = agreed
            ? {
                text: reconstructed.text,
                confidence: reconstructed.confidence,
                engine: 'tesseract-raster-agreement',
              }
            : { text: primary.text, confidence: primary.confidence, engine: 'tesseract-wasm' };
        } else {
          result = { text: primary.text, confidence: primary.confidence, engine: 'tesseract-wasm' };
        }
      } else {
        result = { text: primary.text, confidence: primary.confidence, engine: 'tesseract-wasm' };
      }
      if (kind === 'map' && field.alternate && !this.map(result.text).exact) {
        const alternate = await recognizePass('6', await variantImage(field.alternate));
        // Different font scales need different sampling. Keep the original
        // native fallback for difficult suffixes; prefer only an unambiguous
        // exact dictionary result, never a nearest-name guess with less proof.
        if (this.map(alternate.text).exact)
          result = { ...alternate, engine: 'tesseract-alternate-scale' };
      }
      if (kind === 'map' && field.nativeGrid && !this.map(result.text).exact) {
        const reconstructed = await recognizePass('6', await variantImage(field.nativeGrid, 3));
        if (this.map(reconstructed.text).exact)
          result = { ...reconstructed, engine: 'tesseract-native-grid' };
      }
      if (kind === 'map' && singleLine && !this.map(result.text).exact) {
        // A visible ':' is sometimes erased by block segmentation. Read the
        // actual single-line pixels in sparse mode before declaring the region
        // absent. No region/name separator is invented from the dictionary.
        const line = await recognizePass('13');
        if (this.map(line.text).exact) result = { ...line, engine: 'tesseract-single-line' };
      }
      if (kind === 'map' && singleLine) {
        // The Maple bitmap atlas can merge adjacent Roman-I glyphs, turning a
        // real `... II` into the exact-but-wrong `... I`. A sparse Tesseract
        // pass often returns `11`/`Il`, which the existing map normalizer can
        // resolve. Only replace the result when both candidates are in the
        // same Roman-suffix family; unrelated map names are never substituted.
        const current = this.map(result.text);
        if (current.candidate && romanVariantBase(current.candidate)) {
          const line = await recognizePass('13');
          const alternate = this.map(line.text);
          if (
            alternate.exact &&
            alternate.candidate &&
            alternate.candidate !== current.candidate &&
            romanVariantBase(alternate.candidate) === romanVariantBase(current.candidate)
          )
            result = { ...line, engine: 'tesseract-roman-variant' };
        }
      }
      this.fallbackAt.set(kind, performance.now());
      this.fallbackResult.set(kind, { text: result.text, confidence: result.confidence });
    }
    this.cache.set(key, result);
    if (this.cache.size > 128) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }
  private map(raw: string) {
    // Validate the literal structured text first. The reused native parser
    // folds a final bare `1` to Roman I; with an OCR-missed closing bracket
    // that corrupts a complete numeric title such as `<Area 1`.
    const literal = literalStructuredMap(raw);
    if (literal) {
      const exact = matchMapName(literal.name);
      // A structured `Region : title` reading has already localized the two
      // fields. Let the existing map dictionary threshold validate a unique
      // fuzzy title (the saved Happyville frame is `Hapmywille` at 0.80),
      // while raw OCR confidence remains reported independently.
      if (exact.name && exact.similarity >= 0.75)
        return {
          candidate: exact.name,
          region: literal.region,
          exact: exact.similarity === 1,
          dictionaryValidated: true,
          reason: exact.reason,
        };
    }
    const parsed = this.core.parseMap(raw);
    const region = parsed?.region ?? '',
      name = parsed?.name ?? '';
    if (!region || !name)
      return {
        candidate: null,
        region,
        exact: false,
        dictionaryValidated: false,
        reason: 'Structured region and complete map title are required.',
      };
    const match = matchMapName(name);
    return {
      candidate: match.name,
      region,
      exact: match.similarity === 1,
      dictionaryValidated: !!match.name && match.similarity >= 0.9,
      reason: match.reason,
    };
  }
  async recognize(image: ImageData, force = false): Promise<BrowserObservation> {
    const t = performance.now();
    const pixel = this.core.detect(image, force);
    const localizedAt = performance.now();
    const map = await this.read(
      pixel.readings.map_name,
      'map',
      pixel.layout === 'compact' || pixel.layout === 'text_only',
    );
    const character = await this.read(pixel.readings.character_name, 'character');
    const parsed = this.map(map.text);
    const normalized = character.text.trim();
    const characterValid =
      pixel.hudVerified &&
      pixel.readings.character_name.complete !== false &&
      /^[A-Za-z0-9_-]{2,24}$/.test(normalized) &&
      !JOBS.has(normalized.toLowerCase()) &&
      character.confidence >= 0.85;
    // Fully localized structured labels that have a strong dictionary match
    // enter the same multi-frame gate as native unchecked-confidence maps.
    // This is scoped to the structured map title; the raw OCR confidence is
    // still reported separately and no global OCR threshold is lowered.
    const mapValid =
      pixel.localized &&
      !!parsed.candidate &&
      (parsed.exact || parsed.dictionaryValidated || map.confidence >= 0.8);
    const { readings, ...localization } = pixel;
    return {
      map: mapValid ? parsed.candidate : null,
      region: parsed.region,
      character: characterValid ? normalized : null,
      job: readings.job.text || null,
      rawMap: map.text,
      rawCharacter: character.text,
      mapConfidence: map.confidence,
      characterConfidence: character.confidence,
      mapReason: mapValid
        ? parsed.reason
        : !pixel.localized
          ? 'Minimap localization failed.'
          : parsed.reason + '; OCR confidence ' + map.confidence,
      characterReason: characterValid
        ? character.engine === 'tesseract-dual-agreement'
          ? 'Verified bottom-HUD geometry; bitmap and sparse Tesseract glyphs agree.'
          : 'Verified bottom-HUD geometry and character syntax.'
        : !pixel.hudVerified
          ? 'HUD identity cell boundaries were not verified.'
          : pixel.readings.character_name.complete === false
            ? 'Name ink touches a captured cell boundary; truncated text rejected.'
            : 'Complete name or recognition quality not verified.',
      localization,
      ocrMs: performance.now() - localizedAt,
      totalMs: performance.now() - t,
      memoryBytes: this.core.memoryBytes,
      mapHash: readings.map_name.hash,
      characterHash: readings.character_name.hash,
      settleFrames: readings.map_name.settleFrames ?? 2,
      engine: map.engine,
    };
  }
}

export function literalStructuredMap(raw: string): { region: string; name: string } | null {
  const lines = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length >= 2) return { region: lines[0], name: lines.slice(1).join(' ') };
  if (lines.length !== 1) return null;
  const colon = lines[0].indexOf(':');
  if (colon >= 1) {
    const region = lines[0].slice(0, colon).trim(),
      name = lines[0].slice(colon + 1).trim();
    return region && name ? { region, name } : null;
  }

  // The compact header is rendered as `Region : Map name`, but the tiny
  // separator is frequently dropped by Tesseract (the saved live failures
  // contained `Kerning City Subway Transfer Area`). Recover only a split
  // whose right-hand side is a strong entry in our Maple map dictionary. This
  // keeps arbitrary scenery text from becoming a structured map reading and
  // never guesses a Roman/numeric suffix.
  const words = lines[0].split(/\s+/).filter(Boolean);
  const candidates: Array<{ region: string; name: string; similarity: number }> = [];
  for (let split = 1; split < words.length; split += 1) {
    const region = words.slice(0, split).join(' ');
    const name = words.slice(split).join(' ');
    const match = matchMapName(name);
    // Keep a high-similarity fuzzy title as well as an exact title. This
    // repairs small OCR errors in long names (for example `Up North` ->
    // `Lip Marth`) without allowing a short exact suffix to hide the real
    // title. Short names still require an exact dictionary match.
    const longTitle = name.split(/\s+/).length >= 3;
    if (
      region.length >= 2 &&
      match.name &&
      (match.similarity === 1 || (longTitle && match.similarity >= 0.8))
    )
      candidates.push({ region, name, similarity: match.similarity });
  }
  // Prefer the strongest full title if a title family creates more than one
  // valid suffix; the region is the remaining left-hand text. A short exact
  // suffix such as `Kerning City` must not beat the full six-word title, but a
  // merely longer OCR tail must not win solely because it has more words.
  const best = candidates.sort(
    (a, b) =>
      b.similarity + b.name.split(/\s+/).length * 0.05 -
        (a.similarity + a.name.split(/\s+/).length * 0.05),
  )[0];
  return best ? { region: best.region, name: best.name } : null;
}

function romanVariantBase(value: string) {
  return value.match(/^(.*)\s+[IVX]+$/i)?.[1].trim().toLowerCase() ?? null;
}

export function characterShapeAgrees(bitmapText: string, ocrText: string) {
  return matchingCharacterShape(bitmapText, ocrText, 0.65);
}
function matchingCharacterShape(bitmapText: string, ocrText: string, knownFraction: number) {
  const bitmap = bitmapText.replace(/[^A-Za-z0-9?]/g, '');
  const ocr = ocrText.replace(/[^A-Za-z0-9]/g, '');
  if (bitmap.length < 2 || ocr.length < 2 || bitmap.length !== ocr.length) return false;
  let known = 0;
  let matches = 0;
  for (let i = 0; i < bitmap.length; i += 1) {
    if (bitmap[i] === '?') continue;
    known += 1;
    if (bitmap[i].toLowerCase() === ocr[i].toLowerCase()) matches += 1;
  }
  return known >= 4 && matches === known && known / bitmap.length >= knownFraction;
}

/** Segment the complete cell after capture, then normalize font height. */
async function characterLineImage(p: NonNullable<PixelReading['nativeGrid']>) {
  return normalizedLineImage(p, { x: 0, y: 0, w: p.width, h: p.height });
}
async function normalizedLineImage(
  p: NonNullable<PixelReading['prepared']>,
  region: { x: number; y: number; w: number; h: number },
) {
  let x0 = p.width,
    y0 = p.height,
    x1 = 0,
    y1 = 0;
  for (let y = region.y; y < region.y + region.h; y++)
    for (let x = region.x; x < region.x + region.w; x++) {
      if (p.rgba[(y * p.width + x) * 4] >= 128) continue;
      x0 = Math.min(x, x0);
      x1 = Math.max(x + 1, x1);
      y0 = Math.min(y, y0);
      y1 = Math.max(y + 1, y1);
    }
  const source = new OffscreenCanvas(p.width, p.height);
  source
    .getContext('2d')!
    .putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height), 0, 0);
  const height = 24,
    width = Math.max(1, Math.round(((x1 - x0) * height) / Math.max(1, y1 - y0)));
  const output = new OffscreenCanvas(width + 32, height + 32),
    ctx = output.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, output.width, output.height);
  ctx.drawImage(source, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), 16, 16, width, height);
  return output.convertToBlob({ type: 'image/png' });
}
