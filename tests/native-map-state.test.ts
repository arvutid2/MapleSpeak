import { describe, expect, it } from 'vitest';
import { GameCaptureDetector } from '../apps/web/src/gameDetection';

type DetectorInternals = {
  handleNativeReading: (reading: unknown, snapshot: boolean) => void;
  nativeStatus: { client_size?: [number, number]; ui_scale?: number; minimap_layout?: 'expanded' | 'compact' | 'text_only' | 'hidden' | 'unknown' };
};

function send(detector: GameCaptureDetector, value: unknown, frameId: number, capturedAt: number, roi: 'map_name' | 'character_name' = 'map_name', engine: 'cache' | 'glyph' | 'winocr' = 'cache') {
  (detector as unknown as DetectorInternals).handleNativeReading({
    roi,
    value,
    confidence: 0.5,
    engine,
    ms: 1,
    frame_id: frameId,
    captured_at: capturedAt,
    published_at: capturedAt + 1,
    raw: JSON.stringify(value),
  }, true);
}

function mapValue(name: string, region = 'Victoria Road') {
  return { type: 'map', region, name };
}

describe('native map acceptance and state pipeline', () => {
  it('requires distinct character frames and rescans without resetting map recognition', () => {
    const detector = new GameCaptureDetector();
    let latest: import('@maple-voice/shared').MapLocation;
    detector.subscribe((value) => { latest = value; });
    send(detector, { type: 'text', text: 'ProudGay' }, 1, 100, 'character_name', 'winocr');
    send(detector, { type: 'text', text: 'ProudGay' }, 1, 100, 'character_name', 'winocr');
    expect(latest!.characterState).toBe('pending');
    send(detector, { type: 'text', text: 'ProudGay' }, 2, 200, 'character_name', 'winocr');
    send(detector, { type: 'text', text: 'ProudGav' }, 3, 300, 'character_name', 'winocr');
    expect(latest!).toMatchObject({ characterName: 'ProudGay', characterState: 'pending' });
    send(detector, { type: 'text', text: 'ProudGay' }, 4, 400, 'character_name', 'winocr');
    send(detector, mapValue('Rocky Road II'), 4, 400);
    expect(latest!).toMatchObject({ mapName: 'Rocky Road II', characterName: 'ProudGay', characterSource: 'ocr' });
    send(detector, { type: 'text', text: 'MasterPaint' }, 5, 500, 'character_name', 'winocr');
    expect(latest!.characterState).toBe('pending');
    send(detector, { type: 'text', text: 'MasterPaint' }, 6, 600, 'character_name', 'winocr');
    expect(latest!).toMatchObject({ characterName: 'MasterPaint', characterSource: 'ocr', characterState: 'current' });
  });
  it('accepts map A → B → A and ignores duplicate or out-of-order snapshots', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [2560, 1440], ui_scale: 1.875, minimap_layout: 'expanded' };
    const states: Array<{ mapName: string | null; mapState?: string; pendingMapName?: string | null }> = [];
    detector.subscribe((location) => states.push({ mapName: location.mapName, mapState: location.mapState, pendingMapName: location.pendingMapName }));

    send(detector, mapValue('Lith Harbr'), 1, 100);
    send(detector, mapValue('Lith Harbr'), 1, 100); // duplicate snapshot is not a second confirmation
    expect(states.at(-1)).toMatchObject({ mapName: null, mapState: 'pending', pendingMapName: 'Lith Harbor' });
    send(detector, mapValue('Lith Harbr'), 3, 300);
    send(detector, mapValue('Lith Harbr'), 2, 200); // older event must not advance stability
    expect(states.at(-1)).toMatchObject({ mapName: null, mapState: 'pending', pendingMapName: 'Lith Harbor' });
    send(detector, mapValue('Lith Harbr'), 4, 400);
    expect(states.at(-1)).toMatchObject({ mapName: 'Lith Harbor', mapState: 'current' });

    send(detector, mapValue('Excavation Site III'), 5, 500);
    expect(states.at(-1)).toMatchObject({ mapName: 'Excavation Site III', mapState: 'current' });
    send(detector, mapValue('Lith Harbor'), 6, 600);
    expect(states.at(-1)).toMatchObject({ mapName: 'Lith Harbor', mapState: 'current' });
    send(detector, mapValue('Excavation Site III'), 7, 700);
    expect(states.at(-1)).toMatchObject({ mapName: 'Excavation Site III', mapState: 'current' });
    send(detector, mapValue('Excavation Site II'), 8, 800);
    expect(states.at(-1)).toMatchObject({ mapName: 'Excavation Site II', mapState: 'current' });
  });

  it('clears the current map while the minimap is hidden and recovers after reopen', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [2560, 1440], ui_scale: 1.875, minimap_layout: 'expanded' };
    let latest = { mapName: null as string | null, mapState: undefined as string | undefined };
    detector.subscribe((location) => { latest = { mapName: location.mapName, mapState: location.mapState }; });
    for (const [frame, time] of [[1, 100], [2, 200], [3, 300]] as const) send(detector, mapValue('Lith Harbor'), frame, time);
    expect(latest).toEqual({ mapName: 'Lith Harbor', mapState: 'current' });
    send(detector, { type: 'hidden' }, 4, 400);
    expect(latest.mapName).toBeNull();
    expect(['stale', 'unavailable']).toContain(latest.mapState);
    for (const [frame, time] of [[5, 500], [6, 600], [7, 700]] as const) send(detector, mapValue('Lith Harbor'), frame, time);
    expect(latest).toEqual({ mapName: 'Lith Harbor', mapState: 'current' });
  });

  it('confirms the scale-1 native glyph character instead of leaving it manual', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [1366, 768], ui_scale: 1, minimap_layout: 'expanded' };
    let latest = { characterName: null as string | null, characterState: undefined as string | undefined };
    detector.subscribe((location) => { latest = { characterName: location.characterName, characterState: location.characterState }; });
    send(detector, { type: 'text', text: 'MasterPaint' }, 1, 100, 'character_name', 'glyph');
    expect(latest).toEqual({ characterName: null, characterState: 'pending' });
    send(detector, { type: 'text', text: 'MasterPaint' }, 2, 200, 'character_name', 'glyph');
    expect(latest).toEqual({ characterName: 'MasterPaint', characterState: 'current' });
  });

  it('accepts a structured text-only shop map without treating it as hidden', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [1366, 768], ui_scale: 1, minimap_layout: 'text_only' };
    let latest = { mapName: null as string | null, mapState: undefined as string | undefined };
    detector.subscribe((location) => { latest = { mapName: location.mapName, mapState: location.mapState }; });
    for (const [frame, time] of [[1, 100], [2, 200], [3, 300]] as const) send(detector, mapValue('Perion Department Store'), frame, time);
    expect(latest).toEqual({ mapName: 'Perion Department Store', mapState: 'current' });
  });

  it('shows a cached compact Free Market base name when the room suffix is clipped', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [2560, 1440], ui_scale: 1.875, minimap_layout: 'compact' };
    let latest = { mapName: null as string | null, mapState: undefined as string | undefined };
    detector.subscribe((location) => { latest = { mapName: location.mapName, mapState: location.mapState }; });
    send(detector, mapValue('Free Market', 'Hidden Street'), 100, 10, 'map_name', 'cache');
    expect(latest).toEqual({ mapName: 'Free Market', mapState: 'current' });
  });

  it('confirms a well-formed native map that is not yet in the browser dictionary after three frames', () => {
    const detector = new GameCaptureDetector();
    (detector as unknown as DetectorInternals).nativeStatus = { client_size: [1366, 768], ui_scale: 1, minimap_layout: 'expanded' };
    let latest = { mapName: null as string | null, mapState: undefined as string | undefined, pendingMapName: null as string | null };
    detector.subscribe((location) => { latest = { mapName: location.mapName, mapState: location.mapState, pendingMapName: location.pendingMapName ?? null }; });
    send(detector, mapValue('Remains I'), 1, 100);
    expect(latest).toEqual({ mapName: null, mapState: 'pending', pendingMapName: 'Remains I' });
    send(detector, mapValue('Remains I'), 2, 200);
    expect(latest).toEqual({ mapName: null, mapState: 'pending', pendingMapName: 'Remains I' });
    send(detector, mapValue('Remains I'), 3, 300);
    expect(latest).toEqual({ mapName: 'Remains I', mapState: 'current', pendingMapName: null });
  });
});
