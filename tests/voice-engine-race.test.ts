import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceEngine, type VoiceSnapshot } from '@maple-voice/voice-engine';

const fake = vi.hoisted(() => ({ rooms: [] as any[] }));
vi.mock('livekit-client', () => ({
  RoomEvent: { TrackSubscribed: 'track', TrackUnsubscribed: 'untrack', ConnectionStateChanged: 'state', ParticipantConnected: 'person', ParticipantDisconnected: 'left', ParticipantNameChanged: 'name', ParticipantMetadataChanged: 'metadata', ActiveSpeakersChanged: 'speakers', TrackMuted: 'muted', TrackUnmuted: 'unmuted', LocalTrackPublished: 'publish', LocalTrackUnpublished: 'unpublish', Reconnected: 'reconnected', Disconnected: 'disconnected' },
  Room: class {
    state = 'disconnected'; remoteParticipants = new Map(); handlers = new Map<string, Function[]>();
    finish!: () => void;
    localParticipant = { identity: 'self', name: 'Self', isMicrophoneEnabled: false, setMicrophoneEnabled: vi.fn(async (value: boolean) => { this.localParticipant.isMicrophoneEnabled = value; }) };
    constructor() { fake.rooms.push(this); }
    on(name: string, handler: Function) { this.handlers.set(name, [...this.handlers.get(name) ?? [], handler]); return this; }
    emit(name: string, ...args: unknown[]) { for (const fn of this.handlers.get(name) ?? []) fn(...args); }
    async connect() { this.state = 'connecting'; await new Promise<void>((done) => { this.finish = done; }); this.state = 'connected'; }
    disconnect = vi.fn(async () => { this.state = 'disconnected'; this.emit('disconnected'); });
    async startAudio() {}
  },
}));

beforeEach(() => { fake.rooms.length = 0; vi.stubGlobal('document', { body: { append: vi.fn() } }); });
afterEach(() => vi.unstubAllGlobals());
const track = () => ({ kind: 'audio', setVolume: vi.fn(), attach: vi.fn(() => ({ dataset: {}, remove: vi.fn() })), detach: vi.fn(() => []) });

describe('shared engine ignores superseded LiveKit callbacks', () => {
  it('late connect/track/disconnect events cannot replace or remove newer room audio', async () => {
    const engine = new VoiceEngine(); let state: VoiceSnapshot | undefined;
    engine.subscribe((value) => { state = value; });
    const first = engine.connect('local', 'slow').catch((error) => error);
    await vi.waitFor(() => expect(fake.rooms).toHaveLength(1));
    const old = fake.rooms[0]; const next = engine.connect('local', 'current');
    await vi.waitFor(() => expect(fake.rooms).toHaveLength(2));
    const current = fake.rooms[1]; current.finish(); await next;
    const audio = track(); current.emit('track', audio, {}, { identity: 'friend' });
    old.finish(); expect((await first).name).toBe('AbortError');
    const late = track(); old.emit('track', late, {}, { identity: 'friend' }); old.emit('disconnected');
    expect(late.attach).not.toHaveBeenCalled(); expect(audio.attach.mock.results[0].value.remove).not.toHaveBeenCalled();
    expect(state?.status).toBe('connected'); expect(current.disconnect).not.toHaveBeenCalled();
    expect(current.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    await engine.disconnect(); expect(audio.attach.mock.results[0].value.remove).toHaveBeenCalledOnce();
  });
  it('disconnect removes playback before waiting for a slow transport shutdown', async () => {
    const engine = new VoiceEngine(); const connecting = engine.connect('local', 'room');
    await vi.waitFor(() => expect(fake.rooms).toHaveLength(1)); const room = fake.rooms[0]; room.finish(); await connecting;
    const audio = track(); room.emit('track', audio, {}, { identity: 'friend' });
    let finish!: () => void; room.disconnect.mockImplementation(() => new Promise<void>((done) => { finish = done; }));
    const leaving = engine.disconnect(); expect(audio.attach.mock.results[0].value.remove).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(finish).toBeDefined()); finish(); await leaving;
  });
});
