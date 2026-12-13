import type { MapLocation } from '@maple-voice/shared';
import { NativeDetectionProvider } from './NativeDetectionProvider';
import { BrowserDetectionProvider } from './BrowserDetectionProvider';
import type { DetectionMode, DetectionProvider } from './DetectionProvider';
/** Provider selection is explicit. Never falls back or starts two providers. */
export class DetectionSession implements DetectionProvider {
  private provider: DetectionProvider;
  private listeners = new Set<(s: MapLocation) => void>();
  private unsubscribe: () => void = () => {};
  private current: MapLocation = {
    mapName: null,
    characterName: null,
    confidence: null,
    status: 'idle',
    observedAt: null,
    source: null,
  };
  private revision = 0;
  private evidenceAt = 0;
  private evidenceTimes = new Map<string, number>();
  private switching = false;
  private pending = Promise.resolve();
  constructor(
    readonly initialMode: DetectionMode = 'native',
    private factory: (mode: DetectionMode) => DetectionProvider = (mode) =>
      mode === 'native' ? new NativeDetectionProvider() : new BrowserDetectionProvider(),
  ) {
    this.provider = factory(initialMode);
    this.attach();
  }
  get mode() {
    return this.provider.mode;
  }
  private attach() {
    this.unsubscribe = this.provider.subscribe((value) => {
      // QPC native ticks and browser clocks differ. Normalize at the adapter
      // boundary, retaining one timestamp for duplicate evidence. Native OCR and
      // its internal distinct-frame/stability decisions remain untouched.
      let next =
        value.status === 'stopped'
          ? {
              ...value,
              mapState: value.mapName ? ('stale' as const) : ('unavailable' as const),
              characterState: value.characterName ? ('stale' as const) : ('unavailable' as const),
            }
          : value;
      if (value.characterFrameId != null && value.characterCapturedAt != null) {
        const key = `${this.mode}:${value.characterFrameId}:${value.characterCapturedAt}`;
        let at = this.evidenceTimes.get(key);
        if (at === undefined) {
          at = this.evidenceAt = Math.max(this.evidenceAt + 1, Date.now());
          this.evidenceTimes.set(key, at);
          if (this.evidenceTimes.size > 256)
            this.evidenceTimes.delete(this.evidenceTimes.keys().next().value!);
        }
        next = { ...next, characterCapturedAt: at };
      }
      this.current = next;
      for (const fn of this.listeners) fn(next);
    });
  }
  subscribe(fn: (s: MapLocation) => void) {
    this.listeners.add(fn);
    fn(this.current);
    return () => {
      this.listeners.delete(fn);
    };
  }
  select(mode: DetectionMode, start = false) {
    const revision = ++this.revision;
    if (mode === this.mode && !this.switching) return start ? this.start() : Promise.resolve();
    this.switching = true;
    this.unsubscribe();
    const stopped = this.provider.stop();
    this.pending = (async () => {
      await stopped;
      if (revision !== this.revision) return;
      this.provider = this.factory(mode);
      this.attach();
      this.switching = false;
      if (start) await this.provider.start();
    })();
    return this.pending;
  }
  async start() {
    await this.pending;
    return this.provider.start();
  }
  stop() {
    ++this.revision;
    return this.provider.stop();
  }
  rescanCharacter() {
    this.provider.rescanCharacter();
  }
  setFailureCaptureEnabled(enabled:boolean){this.provider.setFailureCaptureEnabled?.(enabled);}
  captureDiagnostic(){this.provider.captureDiagnostic?.();}
  setManual(value: string) {
    this.provider.setManual(value);
  }
}
