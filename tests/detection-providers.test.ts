import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DetectionSession } from '../apps/web/src/detection/DetectionSession';
import { NativeDetectionProvider } from '../apps/web/src/detection/NativeDetectionProvider';
import type { DetectionMode, DetectionProvider } from '../apps/web/src/detection/DetectionProvider';
import { activeVoiceCharacter, type MapLocation } from '@maple-voice/shared';
function fixture() {
  const events: string[] = [],
    providers: Array<
      DetectionProvider & { emit: (s: MapLocation) => void; blockStop?: Promise<void> }
    > = [];
  const factory = (mode: DetectionMode) => {
    const listeners = new Set<(s: MapLocation) => void>();
    const p = {
      mode,
      subscribe: (fn: (s: MapLocation) => void) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
      start: vi.fn(async () => {
        events.push('start ' + mode);
      }),
      stop: vi.fn(async () => {
        events.push('stop ' + mode);
        await p.blockStop;
      }),
      rescanCharacter: vi.fn(),
      setManual: vi.fn(),
      emit: (s: MapLocation) => {
        for (const fn of listeners) fn(s);
      },
      blockStop: undefined as Promise<void> | undefined,
    };
    providers.push(p);
    return p;
  };
  return { factory, events, providers };
}
const value: MapLocation = {
  mapName: 'Sleepywood',
  characterName: 'MasterPaint',
  characterSource: 'ocr',
  characterState: 'current',
  mapState: 'current',
  nativeConnection: 'connected',
  confidence: 1,
  status: 'confirmed',
  observedAt: 1,
  source: 'ocr',
  characterFrameId: 1,
  characterCapturedAt: 100,
};
describe('isolated detection providers', () => {
  it('closes a pending real native adapter connection before shutdown completes and coalesces starts', async () => {
    const sockets: Socket[] = [];
    class Socket {
      static OPEN = 1;
      readyState = 0;
      listeners = new Map<string, (() => void)[]>();
      constructor() {
        sockets.push(this);
      }
      addEventListener(name: string, fn: () => void) {
        this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]);
      }
      send() {}
      close() {
        this.readyState = 3;
        for (const fn of this.listeners.get('close') ?? []) fn();
      }
      open() {
        this.readyState = 1;
        for (const fn of this.listeners.get('open') ?? []) fn();
      }
    }
    vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval });
    vi.stubGlobal('WebSocket', Socket);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false })),
    );
    const provider = new NativeDetectionProvider();
    let last!: MapLocation;
    provider.subscribe((s) => {
      last = s;
    });
    try {
      const start = provider.start();
      expect(provider.start()).toBe(start);
      expect(sockets).toHaveLength(1);
      const stopped = provider.stop();
      sockets[0].open();
      await Promise.all([start, stopped]);
      expect(sockets[0].readyState).toBe(3);
      expect(last.status).toBe('stopped');
      expect(last.nativeConnection).toBe('disconnected');
    } finally {
      await provider.stop();
      vi.unstubAllGlobals();
    }
  });
  it('keeps Native the default, never falls back, and stops the previous provider before starting Browser', async () => {
    const f = fixture(),
      session = new DetectionSession(undefined, f.factory);
    const updates: MapLocation[] = [];
    session.subscribe((s) => updates.push(s));
    await session.start();
    await session.select('browser', true);
    expect(f.events).toEqual(['start native', 'stop native', 'start browser']);
    const before = updates.length;
    f.providers[0].emit(value);
    expect(updates).toHaveLength(before);
    f.providers[1].emit({ ...value, detectionProvider: 'browser', captureConnection: 'connected' });
    expect(updates).toHaveLength(before + 1);
  });
  it('fences a rapid Native → Browser → Native selection during pending native shutdown', async () => {
    const f = fixture(),
      session = new DetectionSession('native', f.factory);
    let finish!: () => void;
    f.providers[0].blockStop = new Promise<void>((done) => {
      finish = done;
    });
    const first = session.select('browser', true),
      second = session.select('native', true);
    finish();
    await Promise.all([first, second]);
    expect(session.mode).toBe('native');
    expect(f.events.filter((s) => s.startsWith('start'))).toEqual(['start native']);
  });
  it('normalizes evidence clocks across providers, but does not refresh duplicate snapshots', async () => {
    const f = fixture(),
      session = new DetectionSession('native', f.factory);
    let last!: MapLocation;
    session.subscribe((s) => {
      last = s;
    });
    f.providers[0].emit(value);
    const first = last.characterCapturedAt!;
    f.providers[0].emit(value);
    expect(last.characterCapturedAt).toBe(first);
    await session.select('browser');
    f.providers[1].emit({
      ...value,
      detectionProvider: 'browser',
      captureConnection: 'connected',
      nativeConnection: 'disconnected',
      characterCapturedAt: 99999999999,
    });
    expect(last.characterCapturedAt).toBeGreaterThan(first);
    expect(activeVoiceCharacter(last)?.name).toBe('MasterPaint');
    expect(activeVoiceCharacter({ ...last, captureConnection: 'disconnected' })).toBeNull();
    await session.select('native');
    f.providers[2].emit(value);
    expect(last.characterCapturedAt).toBe(first);
    f.providers[2].emit({ ...value, characterFrameId: 2, characterCapturedAt: 200 });
    expect(last.characterCapturedAt).toBeGreaterThan(first);
  });
  it('leaves native recognition/capture and original standalone executables unchanged', () => {
    expect(
      execFileSync(
        'git',
        ['-C', 'external/mpl-ocr', 'diff', '0c7c80a', '--', 'crates', 'Cargo.toml', 'Cargo.lock', ':!crates/mapleocr-overlay'],
        { encoding: 'utf8' },
      ),
    ).toBe('');
    for (const file of [
      'apps/web/src/gameDetection.ts',
      'apps/web/src/mplOcrProvider.ts',
      'packages/voice-engine/src/index.ts',
      'services/api/src/voice.ts',
    ]) {
      const before = execFileSync('git', ['show', '61e4c34:' + file], {
        encoding: 'utf8',
      }).replaceAll('\r\n', '\n');
      expect(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).toBe(before);
    }
    const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
    for (const exe of ['mapleocr.exe', 'mapleocr-overlay.exe'])
      expect(hash('external/mpl-ocr/target/release/' + exe)).toBe(
        hash('.local/checkpoints/before-browser-20261212/' + exe),
      );
  });
});
