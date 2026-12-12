export type MplOcrValue =
  | { type: 'map'; region?: string; name?: string }
  | { type: 'text'; text: string }
  | { type: string; [key: string]: unknown };

export interface MplOcrReading {
  roi: string;
  value: MplOcrValue;
  confidence: number;
  engine: string;
  ms: number;
  frame_id?: number;
  captured_at?: number;
  published_at?: number;
  raw?: string;
  snapped?: boolean;
}

export interface MplOcrStatus {
  protocol?: number;
  target?: string;
  backend?: string;
  rois?: string[];
  client_size?: [number, number];
  ui_scale?: number;
  anchors_matched?: number;
  minimap_layout?: 'expanded' | 'compact' | 'text_only' | 'hidden' | 'unknown';
  minimap_anchor?: { x: number; y: number; w: number; h: number } | null;
  minimap_anchor_score?: number | null;
  minimap_anchor_verified?: boolean;
  minimap_last_search_at?: number | null;
  minimap_search_ms?: number;
  minimap_search_candidates?: number;
  minimap_rejections?: string[];
  minimap_map_roi?: { x: number; y: number; w: number; h: number } | null;
  minimap_panel?: { x: number; y: number; w: number; h: number } | null;
  minimap_candidates?: Array<{ name: string; rect: { x: number; y: number; w: number; h: number }; score?: number | null; accepted: boolean; rejection?: string | null }>;
  frames?: number;
  recognition_jobs?: number;
  cache_hits?: number;
  capture_dispatch_ms_total?: number;
  detector_ms_total?: number;
  detector_scouts?: number;
  recognition_ms?: Array<{ roi: string; total_ms: number; jobs: number }>;
  last_error?: string | null;
}

type Message =
  | { type: 'hello'; protocol: number; rois: string[] }
  | { type: 'reading'; snapshot: boolean; reading: MplOcrReading }
  | { type: 'error'; message: string };

type ProviderHandlers = {
  onReading: (reading: MplOcrReading, snapshot: boolean) => void;
  onStatus: (status: MplOcrStatus) => void;
  onDisconnect: (message: string) => void;
};

const DEFAULT_URL = 'ws://127.0.0.1:8765/v1/stream';
const CONNECT_TIMEOUT_MS = 850;

/**
 * Thin browser adapter for the documented mpl-ocr local WebSocket protocol.
 * It never captures a screen and never mutates voice state; callers decide how
 * readings are stabilized and mapped into the app's detection contract.
 */
export class MplOcrProvider {
  private socket: WebSocket | null = null;
  private opened = false;
  private stopped = false;
  private pollTimer: number | null = null;

  constructor(private readonly url = DEFAULT_URL) {}

  async connect(handlers: ProviderHandlers): Promise<boolean> {
    if (typeof WebSocket === 'undefined') return false;
    this.stopped = false;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (connected: boolean) => {
        if (settled) return;
        settled = true;
        resolve(connected);
      };
      const timeout = window.setTimeout(() => {
        if (!this.opened) {
          socket.close();
          finish(false);
        }
      }, CONNECT_TIMEOUT_MS);
      socket.addEventListener('open', () => {
        this.opened = true;
        window.clearTimeout(timeout);
        socket.send(JSON.stringify({ op: 'subscribe', rois: ['map_name', 'character_name'] }));
        this.pollTimer = window.setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN) return;
          socket.send(JSON.stringify({ op: 'read', roi: 'map_name' }));
          socket.send(JSON.stringify({ op: 'read', roi: 'character_name' }));
          // Layout mode is server state, not part of a reading payload. Poll
          // it with the same low-rate diagnostics cadence so compact/expanded
          // transitions are visible without reconnecting the helper.
          void this.readStatus().then(handlers.onStatus);
        }, 700);
        void this.readStatus().then(handlers.onStatus);
        finish(true);
      });
      socket.addEventListener('message', (event) => {
        let message: Message;
        try {
          message = JSON.parse(String(event.data)) as Message;
        } catch {
          handlers.onDisconnect('mpl-ocr sent invalid JSON.');
          return;
        }
        if (message.type === 'reading' && (message.reading.roi === 'map_name' || message.reading.roi === 'character_name')) {
          handlers.onReading(message.reading, message.snapshot);
        } else if (message.type === 'error') {
          handlers.onDisconnect(message.message);
        }
      });
      socket.addEventListener('error', () => {
        window.clearTimeout(timeout);
        if (!this.opened) finish(false);
        else handlers.onDisconnect('mpl-ocr WebSocket connection failed.');
      });
      socket.addEventListener('close', () => {
        window.clearTimeout(timeout);
        if (!this.opened) finish(false);
        else if (!this.stopped) handlers.onDisconnect('mpl-ocr helper disconnected.');
      });
    });
  }

  stop() {
    this.stopped = true;
    if (this.pollTimer !== null) window.clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.socket?.close();
    this.socket = null;
    this.opened = false;
  }

  private async readStatus(): Promise<MplOcrStatus> {
    try {
      const response = await fetch('http://127.0.0.1:8765/v1/status', { signal: AbortSignal.timeout(700) });
      if (!response.ok) return {};
      return (await response.json()) as MplOcrStatus;
    } catch {
      return {};
    }
  }
}
