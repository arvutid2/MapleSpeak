import { mapScopeKey, type MapLocation, type MapVoiceScope, type VoiceRoom } from '@maple-voice/shared';
import type { VoiceConnectOptions, VoiceSnapshot } from '@maple-voice/voice-engine';

type Engine = { connect: (url: string, token: string, options?: VoiceConnectOptions) => Promise<void>; disconnect: () => Promise<void>; subscribe: (listener: (value: VoiceSnapshot) => void) => () => void };
type Request = <T>(path: string, body?: unknown, options?: { signal?: AbortSignal }) => Promise<T>;
export interface VoiceSessionState { room: VoiceRoom | null; transitioning: boolean; waitingForMap: boolean; error: string | null }

export function confirmedMapScope(location: MapLocation, world: string, channel: string): MapVoiceScope | null {
  if (location.mapState !== 'current' || !location.mapName || !['Windia', 'Zenith'].includes(world)) return null;
  const numeric = Number(channel.replace(/^CH\s*/i, ''));
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 40) return null;
  let region = '';
  try { region = JSON.parse(location.diagnostics?.nativeMapValue ?? '{}').region ?? ''; } catch { /* Manual map fallback has no region. */ }
  return { world: world as 'Windia' | 'Zenith', channel: numeric, mapName: location.mapName, region: typeof region === 'string' ? region : '' };
}

/**
 * Returns the scope that is safe to keep/join during a short OCR pause.
 *
 * A pending or stale reading never contributes a new map name here. It can
 * only reuse the exact map that was already confirmed in this capture session,
 * while the provider is still connected. This keeps the join control usable
 * and prevents a transient Browser OCR miss from dropping an active room.
 */
export function stableMapScope(
  location: MapLocation,
  world: string,
  channel: string,
  lastConfirmed: MapVoiceScope | null,
): MapVoiceScope | null {
  const current = confirmedMapScope(location, world, channel);
  if (current) return current;
  if (!lastConfirmed || !location.mapName || location.mapName !== lastConfirmed.mapName) return null;
  if (location.mapState !== 'pending' && location.mapState !== 'stale') return null;
  const connected = location.detectionProvider === 'browser'
    ? location.captureConnection === 'connected'
    : location.nativeConnection === 'connected';
  if (!connected || !['Windia', 'Zenith'].includes(world)) return null;
  const numeric = Number(channel.replace(/^CH\s*/i, ''));
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 40) return null;
  return { ...lastConfirmed, world: world as 'Windia' | 'Zenith', channel: numeric };
}

/** Sole owner of primary joins/leaves. UI tabs never enter this controller. */
export class VoiceSessionController {
  private revision = 0;
  private generation = 0;
  private abort: AbortController | null = null;
  private chain = Promise.resolve();
  private intent: { kind: 'map'; scope: MapVoiceScope } | { kind: 'room'; room: VoiceRoom } | null = null;
  private lease: VoiceRoom | null = null;
  private leaseGeneration = 0;
  private requested = false;
  private mapTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private unavailable = false;
  private snapshot: VoiceSnapshot = { status: 'disconnected', people: [], micMuted: true, deafened: false };
  private state: VoiceSessionState = { room: null, transitioning: false, waitingForMap: false, error: null };
  private listeners = new Set<(value: VoiceSessionState) => void>();
  constructor(private readonly engine: Engine, private readonly request: Request, readonly sessionId: string) {
    engine.subscribe((snapshot) => {
      this.snapshot = snapshot;
      if (snapshot.status === 'disconnected' && this.state.room && !this.state.transitioning) {
        this.emit({ room: null }); this.retry();
      }
    });
  }
  subscribe(listener: (state: VoiceSessionState) => void) { this.listeners.add(listener); listener(this.state); return () => { this.listeners.delete(listener); }; }
  get current() { return this.state; }
  private emit(value: Partial<VoiceSessionState>) { this.state = { ...this.state, ...value }; for (const listener of this.listeners) listener(this.state); }
  private clearTimers() { if (this.mapTimer) clearTimeout(this.mapTimer); if (this.retryTimer) clearTimeout(this.retryTimer); this.mapTimer = this.retryTimer = null; }
  private async release() {
    const lease = this.lease; this.lease = null;
    if (this.requested) await this.request('/voice/leave', { sessionId: this.sessionId, generation: ++this.generation, ...(lease ? { roomId: lease.id } : {}) });
  }
  private retry() {
    if (!this.intent || this.retryTimer || this.unavailable) return;
    const revision = this.revision;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; if (revision !== this.revision || !this.intent) return;
      const intent = this.intent;
      // Transport recovery keeps the authorized lease. An explicit leave here
      // would end an accepted call for both people instead of reconnecting it.
      void this.transition(async (signal) => {
        if (intent.kind === 'room') return intent.room;
        const result = await this.request<{ roomId: string; name: string }>('/map-room', intent.scope, { signal });
        return { id: result.roomId, name: result.name, kind: 'map', role: 'member', member_count: 0 };
      }, intent.kind === 'map', true).catch(() => {});
    }, 1500);
  }
  private transition(resolveRoom: (signal: AbortSignal) => Promise<VoiceRoom>, map: boolean, reconnecting = false) {
    const revision = ++this.revision;
    this.abort?.abort(); this.abort = new AbortController();
    const signal = this.abort.signal;
    const preserveMic = map && this.state.room?.kind === 'map' && !this.snapshot.micMuted;
    this.clearTimers();
    this.emit({ transitioning: true, waitingForMap: false, error: null });
    // Interrupt a connect in flight immediately; its handlers are generation-
    // guarded by VoiceEngine, so it cannot attach audio after a newer action.
    const interrupted = this.engine.disconnect();
    const work = this.chain.catch(() => {}).then(async () => {
      await interrupted;
      if (revision !== this.revision) return;
      this.emit({ room: null });
      if (!reconnecting) await this.release();
      if (revision !== this.revision) return;
      const room = await resolveRoom(signal);
      if (revision !== this.revision) return;
      this.requested = true;
      const generation = ++this.generation;
      const auth = await this.request<{ token: string; url: string }>('/voice/join', { roomId: room.id, sessionId: this.sessionId, generation }, { signal });
      this.lease = room;
      this.leaseGeneration = generation;
      if (revision !== this.revision) return;
      await this.engine.connect(auth.url, auth.token, { fadeInMs: map ? 300 : 0, microphoneEnabled: !!preserveMic });
      if (revision !== this.revision) return;
      this.emit({ room, transitioning: false });
    }).catch(async (error: Error & { status?: number }) => {
      if (revision !== this.revision || signal.aborted) return;
      await this.engine.disconnect();
      await this.release().catch(() => {});
      this.emit({ room: null, transitioning: false, error: error.message });
      if ([401, 403, 404, 409].includes(error.status ?? 0)) this.intent = null;
      else this.retry();
      throw error;
    });
    this.chain = work.catch(() => {});
    return work;
  }
  join(room: VoiceRoom) {
    this.unavailable = false;
    this.intent = { kind: 'room', room };
    return this.transition(async () => room, false);
  }
  joinMap(scope: MapVoiceScope) {
    this.unavailable = false;
    this.intent = { kind: 'map', scope };
    return this.transition(async (signal) => {
      const result = await this.request<{ roomId: string; name: string }>('/map-room', scope, { signal });
      return { id: result.roomId, name: result.name, kind: 'map', role: 'member', member_count: 0 };
    }, true);
  }
  updateMap(scope: MapVoiceScope | null) {
    if (this.intent?.kind !== 'map') return; // Cannot interrupt a group/call.
    if (!scope) {
      if (this.unavailable) return;
      this.unavailable = true;
      if (this.lease) void this.request('/voice/map-state', { roomId: this.lease.id, sessionId: this.sessionId, available: false, generation: this.leaseGeneration }).catch(() => {});
      this.mapTimer = setTimeout(() => {
        this.mapTimer = null; if (this.intent?.kind !== 'map' || !this.unavailable) return;
        ++this.revision; this.abort?.abort();
        void this.engine.disconnect();
        this.emit({ room: null, transitioning: false, waitingForMap: true });
        this.chain = this.chain.catch(() => {}).then(() => this.release()).catch(() => {});
      }, 3000);
      return;
    }
    const returning = this.unavailable;
    this.unavailable = false;
    if (this.mapTimer) clearTimeout(this.mapTimer); this.mapTimer = null;
    if (mapScopeKey(scope) === mapScopeKey(this.intent.scope) && this.state.room && this.snapshot.status !== 'disconnected') {
      if (returning && this.lease) void this.request('/voice/map-state', { roomId: this.lease.id, sessionId: this.sessionId, available: true, generation: this.leaseGeneration }).catch(() => {});
      return;
    }
    if (mapScopeKey(scope) === mapScopeKey(this.intent.scope) && this.state.transitioning) return;
    void this.joinMap(scope).catch(() => {});
  }
  leave() {
    this.intent = null; this.unavailable = false;
    ++this.revision; this.abort?.abort(); this.clearTimers();
    this.emit({ room: null, transitioning: false, waitingForMap: false, error: null });
    const interrupted = this.engine.disconnect();
    this.chain = this.chain.catch(() => {}).then(async () => { await interrupted; await this.release(); });
    return this.chain;
  }
}
