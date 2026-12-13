import type { BrowserObservation } from './browserRecognition';
import {
  defaultLocalFailureCapture,
  writeProjectSample,
  clearProjectSamples,
} from './localFailureSink';

export const FAILURE_SAMPLE_LIMITS = { count: 5, bytes: 20 * 1024 * 1024, ageMs: 7 * 86400000 };
export const FAILURE_CAPTURE_KEY = 'maple-local-failure-capture';
export const FAILURE_SAMPLES_CHANGED = 'maple-failure-samples-changed';
export function failureCaptureEnabled() {
  const stored = localStorage.getItem(FAILURE_CAPTURE_KEY);
  return stored === null ? defaultLocalFailureCapture() : stored === 'true';
}
export interface FailureSample {
  id: string;
  capturedAt: number;
  frameId: number;
  reason: 'map-failure' | 'manual';
  observation: BrowserObservation;
  images: { frame: Blob; map?: Blob; character?: Blob };
  bytes: number;
}
/** Time is driven only by new source frames, never by duplicated UI events. */
export class FailureCaptureGate {
  private failedSince: number | null = null;
  private lastAt = -Infinity;
  private keys = new Set<string>();
  consider(r: BrowserObservation, now: number) {
    if (r.map) {
      this.failedSince = null;
      return false;
    }
    this.failedSince ??= now;
    const key = `${r.localization.layout}:${r.rawMap}:${r.mapReason}`;
    if (now - this.failedSince < 5000 || now - this.lastAt < 60000 || this.keys.has(key))
      return false;
    this.lastAt = now;
    this.keys.add(key);
    if (this.keys.size > 32) this.keys.delete(this.keys.values().next().value!);
    return true;
  }
}
export function retainedFailureSamples(rows: FailureSample[], now = Date.now()) {
  const kept: FailureSample[] = [];
  let bytes = 0;
  for (const row of [...rows].sort((a, b) => b.capturedAt - a.capturedAt)) {
    if (
      row.capturedAt < now - FAILURE_SAMPLE_LIMITS.ageMs ||
      kept.length >= FAILURE_SAMPLE_LIMITS.count ||
      row.bytes > FAILURE_SAMPLE_LIMITS.bytes ||
      bytes + row.bytes > FAILURE_SAMPLE_LIMITS.bytes
    )
      continue;
    kept.push(row);
    bytes += row.bytes;
  }
  return kept;
}
function database(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const request = indexedDB.open('maple-local-detection-samples', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('samples', { keyPath: 'id' });
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
    request.onblocked = () => fail(Error('Local diagnostic storage is blocked by another tab.'));
  });
}
async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await database();
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction('samples', mode),
        request = action(tx.objectStore('samples'));
      tx.oncomplete = () => ok(request.result);
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}
async function replace(rows: FailureSample[]) {
  const db = await database();
  try {
    await new Promise<void>((ok, fail) => {
      const tx = db.transaction('samples', 'readwrite'),
        store = tx.objectStore('samples');
      store.clear();
      for (const row of rows) store.put(row);
      tx.oncomplete = () => ok();
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}
// Serialize writes/expiry/clear so an in-flight save cannot resurrect samples
// after Delete or exceed the limits by racing a panel refresh in the same tab.
let pending = Promise.resolve();
function serialized<T>(action: () => Promise<T>) {
  const result = pending.then(action);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}
export function listFailureSamples() {
  return serialized(async () => {
    const all = (await transaction('readonly', (store) => store.getAll())) as FailureSample[];
    const kept = retainedFailureSamples(all);
    if (kept.length !== all.length) await replace(kept);
    return kept;
  });
}
export function saveFailureSample(sample: FailureSample) {
  return serialized(async () => {
    const all = (await transaction('readonly', (store) => store.getAll())) as FailureSample[];
    sample = {
      ...sample,
      bytes:
        Object.values(sample.images).reduce((sum, b) => sum + (b?.size ?? 0), 0) +
        new Blob([JSON.stringify({ ...sample, images: undefined, bytes: undefined })]).size,
    };
    const recent = retainedFailureSamples(all);
    if (
      sample.reason === 'map-failure' &&
      recent.some((s) => sample.capturedAt - s.capturedAt < 60000)
    )
      return;
    const rows = retainedFailureSamples([sample, ...all.filter((s) => s.id !== sample.id)]);
    await replace(rows);
    window.dispatchEvent(new Event(FAILURE_SAMPLES_CHANGED));
    if (!rows.some((s) => s.id === sample.id))
      throw Error('This frame exceeds the 20 MB local sample limit.');
    await writeProjectSample(() => exportFailureSamples([sample]));
    window.dispatchEvent(new Event(FAILURE_SAMPLES_CHANGED));
  });
}
export function clearFailureSamples() {
  return serialized(async () => {
    await replace([]);
    await clearProjectSamples();
    window.dispatchEvent(new Event(FAILURE_SAMPLES_CHANGED));
  });
}
export async function exportFailureSamples(rows: FailureSample[]) {
  const png = (blob: Blob) =>
    new Promise<string>((ok, fail) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result as string);
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(blob);
    });
  const samples = [];
  for (const row of rows) {
    const { images, ...metadata } = row;
    samples.push({
      ...metadata,
      images: {
        frame: await png(images.frame),
        map: images.map ? await png(images.map) : null,
        character: images.character ? await png(images.character) : null,
      },
    });
  }
  return new Blob(
    [JSON.stringify({ schema: 'maple-local-detection/1', exportedAt: Date.now(), samples })],
    { type: 'application/json' },
  );
}
