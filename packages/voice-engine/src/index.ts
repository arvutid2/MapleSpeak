import type { LocalAudioTrack, Room, RemoteAudioTrack } from 'livekit-client';

export interface VoicePerson {
  id: string;
  name: string;
  accountName?: string;
  characterName?: string;
  characterSource?: 'ocr' | 'manual';
  characterWorld?: string;
  characterDetection?: string;
  characterConflict?: boolean;
  speaking: boolean;
  muted: boolean;
}
export interface VoiceSnapshot {
  status: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  people: VoicePerson[];
  micMuted: boolean;
  deafened: boolean;
}

export interface VoiceConnectOptions {
  /**
   * Ramps newly subscribed remote audio from silence to its effective volume.
   * A value of zero (the default) preserves the immediate-join behaviour used
   * by calls, parties and guild rooms.
   */
  fadeInMs?: number;
  microphoneEnabled?: boolean;
}

export function voiceDisplayIdentity(participant: { name?: string; metadata?: string }) {
  let metadata: Record<string, unknown> = {};
  try { metadata = JSON.parse(participant.metadata ?? '{}') ?? {}; } catch { /* Older clients and bots may have no metadata. */ }
  const text = (value: unknown) => typeof value === 'string' && value.length <= 48 ? value : undefined;
  const accountName = text(metadata.accountName);
  const characterName = text(metadata.characterName);
  const characterSource: VoicePerson['characterSource'] = metadata.characterSource === 'ocr' || metadata.characterSource === 'manual' ? metadata.characterSource : undefined;
  return { name: participant.name || accountName || 'Maple friend', accountName, characterName, characterSource,
    characterWorld: text(metadata.characterWorld), characterDetection: text(metadata.characterDetection), characterConflict: metadata.characterConflict === true };
}

export class VoiceEngine {
  private generation = 0;
  private room: Room | null = null;
  private tracks = new Map<string, RemoteAudioTrack>();
  private elements = new Map<string, HTMLMediaElement>();
  private blocked = new Set<string>();
  private muted = new Set<string>();
  private volumes = new Map<string, number>();
  private master = 0.8;
  private deafened = false;
  private fadeInMs = 0;
  private fadeStartedAt = new Map<string, number>();
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private testVoiceContext: AudioContext | null = null;
  private testVoiceSource: AudioBufferSourceNode | null = null;
  private testVoiceTrack: LocalAudioTrack | null = null;
  private listeners = new Set<(state: VoiceSnapshot) => void>();
  private snapshot: VoiceSnapshot = {
    status: 'disconnected',
    people: [],
    micMuted: true,
    deafened: false,
  };
  subscribe(listener: (state: VoiceSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit() {
    const r = this.room;
    this.snapshot = {
      status:
        r?.state === 'connected'
          ? 'connected'
          : r?.state === 'reconnecting'
            ? 'reconnecting'
            : r?.state === 'connecting'
              ? 'connecting'
              : 'disconnected',
      micMuted: !r?.localParticipant.isMicrophoneEnabled,
      deafened: this.deafened,
      people: r
        ? [r.localParticipant, ...r.remoteParticipants.values()].map((p) => ({
            id: p.identity,
            ...voiceDisplayIdentity(p),
            speaking: p.isSpeaking,
            muted: !p.isMicrophoneEnabled,
          }))
        : [],
    };
    for (const listener of this.listeners) listener(this.snapshot);
  }
  private targetVolume(id: string) {
    return this.deafened || this.blocked.has(id) || this.muted.has(id)
      ? 0
      : this.master * (this.volumes.get(id) ?? 1);
  }
  private stopFadeTimer() {
    if (this.fadeTimer === null) return;
    clearInterval(this.fadeTimer);
    this.fadeTimer = null;
  }
  private ensureFadeTimer() {
    if (this.fadeTimer !== null) return;
    this.fadeTimer = setInterval(() => this.applyVolume(), 16);
  }
  private startFadeIn(id: string) {
    if (this.fadeInMs <= 0) return;
    this.fadeStartedAt.set(id, Date.now());
    this.ensureFadeTimer();
  }
  private applyVolume() {
    const now = Date.now();
    for (const [id, track] of this.tracks) {
      const startedAt = this.fadeStartedAt.get(id);
      const progress =
        startedAt === undefined
          ? 1
          : Math.min(1, Math.max(0, (now - startedAt) / this.fadeInMs));
      track.setVolume(this.targetVolume(id) * progress);
      if (progress >= 1) this.fadeStartedAt.delete(id);
    }
    if (this.fadeStartedAt.size === 0) this.stopFadeTimer();
  }
  setBlocked(ids: string[]) {
    this.blocked = new Set(ids);
    this.applyVolume();
  }
  setMaster(value: number) {
    this.master = Math.max(0, Math.min(1, value));
    this.applyVolume();
  }
  setPersonVolume(id: string, value: number) {
    this.volumes.set(id, Math.max(0, Math.min(1, value)));
    this.applyVolume();
  }
  setPersonMuted(id: string, value: boolean) {
    if (value) this.muted.add(id);
    else this.muted.delete(id);
    this.applyVolume();
  }
  setDeafened(value: boolean) {
    this.deafened = value;
    this.applyVolume();
    this.emit();
  }
  async setMicrophone(enabled: boolean) {
    if (!this.room) return;
    await this.room.localParticipant.setMicrophoneEnabled(enabled);
    this.emit();
  }
  async setInput(id: string) {
    await this.room?.switchActiveDevice('audioinput', id);
  }
  async setOutput(id: string) {
    await this.room?.switchActiveDevice('audiooutput', id);
  }
  /**
   * Publishes a short looping, speech-like diagnostic signal as this user's
   * microphone track. It is intentionally exposed for local development tests
   * only; the UI hides it in production builds. This lets a second browser
   * verify that a confirmed map room carries real remote audio without using a
   * physical microphone.
   */
  async startTestVoice() {
    if (!this.room || this.testVoiceTrack) return;
    const { LocalAudioTrack, Track } = await import('livekit-client');
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const sampleRate = context.sampleRate;
    const duration = 3;
    const buffer = context.createBuffer(1, sampleRate * duration, sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) {
      const time = i / sampleRate;
      const syllableTime = time % 0.42;
      const envelope = syllableTime < 0.28 ? Math.sin((syllableTime / 0.28) * Math.PI) : 0;
      const fundamental = 145 + 22 * Math.sin(2 * Math.PI * 3.2 * time);
      const voice =
        Math.sin(2 * Math.PI * fundamental * time) * 0.58 +
        Math.sin(2 * Math.PI * fundamental * 2 * time) * 0.25 +
        Math.sin(2 * Math.PI * fundamental * 3 * time) * 0.12;
      const breath = (Math.random() * 2 - 1) * 0.025;
      samples[i] = (voice + breath) * envelope * 0.16;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(destination);
    source.start();
    const localTrack = new LocalAudioTrack(
      destination.stream.getAudioTracks()[0],
      undefined,
      true,
      context,
    );
    try {
      await this.room.localParticipant.publishTrack(localTrack, {
        source: Track.Source.Microphone,
        name: 'map-test-voice',
      });
      this.testVoiceContext = context;
      this.testVoiceSource = source;
      this.testVoiceTrack = localTrack;
    } catch (error) {
      localTrack.stop();
      source.stop();
      await context.close();
      throw error;
    }
  }
  async stopTestVoice() {
    const track = this.testVoiceTrack;
    this.testVoiceTrack = null;
    if (track && this.room) await this.room.localParticipant.unpublishTrack(track, true);
    track?.stop();
    this.testVoiceSource?.stop();
    this.testVoiceSource = null;
    const context = this.testVoiceContext;
    this.testVoiceContext = null;
    if (context && context.state !== 'closed') await context.close();
  }
  async connect(url: string, token: string, options: VoiceConnectOptions = {}) {
    const disconnected = this.disconnect();
    const generation = this.generation;
    await disconnected;
    this.fadeInMs = Math.max(0, Math.round(options.fadeInMs ?? 0));
    const { Room, RoomEvent } = await import('livekit-client');
    if (generation !== this.generation) throw new DOMException('Superseded voice connection', 'AbortError');
    const r = new Room({ adaptiveStream: false, dynacast: false });
    this.room = r;
    r.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      if (this.room !== r || generation !== this.generation) return;
      if (track.kind !== 'audio') return;
      const audio = track as RemoteAudioTrack;
      // Silence before attach: blocked participants never produce a first audible frame.
      audio.setVolume(0);
      this.tracks.set(participant.identity, audio);
      this.startFadeIn(participant.identity);
      this.applyVolume();
      const element = audio.attach();
      element.dataset.voiceAudio = 'true';
      document.body.append(element);
      this.elements.set(participant.identity, element);
    });
    r.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      if (this.room !== r || generation !== this.generation) return;
      track.detach().forEach((e) => e.remove());
      this.tracks.delete(participant.identity);
      this.fadeStartedAt.delete(participant.identity);
      this.elements.get(participant.identity)?.remove();
      this.elements.delete(participant.identity);
      if (this.fadeStartedAt.size === 0) this.stopFadeTimer();
    });
    for (const event of [
      RoomEvent.ConnectionStateChanged,
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ParticipantNameChanged,
      RoomEvent.ParticipantMetadataChanged,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
    ] as const)
      r.on(event, () => { if (this.room === r && generation === this.generation) this.emit(); });
    r.on(RoomEvent.Reconnected, () => {
      if (this.room !== r || generation !== this.generation) return;
      this.applyVolume();
      this.emit();
    });
    r.on(RoomEvent.Disconnected, () => {
      if (this.room !== r || generation !== this.generation) return;
      void this.stopTestVoice().catch(() => {});
      for (const element of this.elements.values()) element.remove();
      this.elements.clear();
      this.tracks.clear();
      this.fadeStartedAt.clear();
      this.stopFadeTimer();
      this.emit();
    });
    try {
      await r.connect(url, token, { autoSubscribe: true });
      if (this.room !== r || generation !== this.generation) { await r.disconnect(true); throw new DOMException('Superseded voice connection', 'AbortError'); }
      await r.localParticipant.setMicrophoneEnabled(options.microphoneEnabled ?? false);
      await r.startAudio();
      this.emit();
    } catch (error) {
      if (this.room === r && generation === this.generation) await this.disconnect();
      throw error;
    }
  }
  async disconnect() {
    ++this.generation;
    const r = this.room;
    this.room = null;
    const stopped = this.stopTestVoice().catch(() => {});
    for (const element of this.elements.values()) element.remove();
    this.elements.clear();
    this.tracks.clear();
    this.fadeStartedAt.clear();
    this.stopFadeTimer();
    this.fadeInMs = 0;
    this.emit();
    await stopped;
    if (r) await r.disconnect(true);
  }
}
