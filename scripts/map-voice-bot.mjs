import pg from 'pg';
import { AccessToken } from 'livekit-server-sdk';
import { TrackSource as ProtocolTrackSource } from '@livekit/protocol';
import {
  AudioFrame,
  AudioSource,
  LocalAudioTrack,
  Room,
  TrackPublishOptions,
  TrackSource,
  dispose,
} from '@livekit/rtc-node';
import { randomUUID } from 'node:crypto';

const SAMPLE_RATE = 48_000;
const CHANNELS = 1;
const FRAME_SAMPLES = 480;
const FRAME_MS = 10;
const DEFAULT_MAP = 'Rocky Road II';

function parseArgs(argv) {
  const options = {
    map: process.env.MAP_VOICE_BOT_MAP ?? DEFAULT_MAP,
    channel: process.env.MAP_VOICE_BOT_CHANNEL ?? '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--map' && argv[i + 1]) options.map = argv[++i];
    if (argv[i] === '--channel' && argv[i + 1]) options.channel = argv[++i];
  }
  return options;
}

function normalizeChannel(value) {
  return value
    .trim()
    .replace(/^channel\s*/i, '')
    .replace(/^ch\s*/i, '')
    .replace(/^#\s*/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function readEnv() {
  const required = ['DATABASE_URL', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing .env values: ${missing.join(', ')}`);
}

async function findMapRoom(pool, mapName, channel) {
  const result = await pool.query(
    `select id, name
       from maple_voice.rooms
      where kind='map'
        and last_active > now()-interval '10 minutes'
      order by last_active desc
      limit 100`,
  );
  const wanted = mapName.trim().toLowerCase();
  const wantedChannel = normalizeChannel(channel);
  return (
    result.rows.find((room) =>
      (() => {
        const segments = room.name.split(' · ').map((segment) => segment.trim().toLowerCase());
        const channelSegment = wantedChannel && `ch ${wantedChannel}`;
        return (
          segments.some((segment) => segment === wanted) &&
          (!channelSegment || segments.includes(channelSegment))
        );
      })(),
    ) ?? null
  );
}

function makeSpeechFrame(frameNumber) {
  const data = new Int16Array(FRAME_SAMPLES);
  for (let i = 0; i < data.length; i += 1) {
    const sample = frameNumber * FRAME_SAMPLES + i;
    const time = sample / SAMPLE_RATE;
    const syllable = time % 0.42;
    const envelope = syllable < 0.28 ? Math.sin((syllable / 0.28) * Math.PI) : 0;
    const fundamental = 145 + 22 * Math.sin(2 * Math.PI * 3.2 * time);
    const voice =
      Math.sin(2 * Math.PI * fundamental * time) * 0.58 +
      Math.sin(2 * Math.PI * fundamental * 2 * time) * 0.25 +
      Math.sin(2 * Math.PI * fundamental * 3 * time) * 0.12;
    const breath = (Math.random() * 2 - 1) * 0.025;
    data[i] = Math.round((voice + breath) * envelope * 5200);
  }
  return new AudioFrame(data, SAMPLE_RATE, CHANNELS, FRAME_SAMPLES);
}

async function main() {
  readEnv();
  const { map, channel } = parseArgs(process.argv.slice(2));
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 5000,
    max: 1,
  });
  let room = null;
  let source = null;
  let track = null;
  let stopping = false;
  let audioLoop = null;

  const cleanup = async () => {
    if (stopping) return;
    stopping = true;
    if (audioLoop) await audioLoop.catch(() => {});
    if (room) await room.disconnect().catch(() => {});
    if (track) await track.close().catch(() => {});
    if (source) await source.close().catch(() => {});
    await pool.end().catch(() => {});
    await dispose().catch(() => {});
  };
  process.once('SIGINT', () => void cleanup().finally(() => process.exit(0)));
  process.once('SIGTERM', () => void cleanup().finally(() => process.exit(0)));

  console.log(
    `[map-voice-bot] waiting for a recent map room matching: ${map}${channel ? ` on channel ${channel}` : ' (any channel)'}`,
  );
  let target;
  while (!stopping) {
    target = await findMapRoom(pool, map, channel).catch((error) => {
      console.error(`[map-voice-bot] database lookup failed: ${error.message}`);
      return null;
    });
    if (target) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (stopping || !target) return;

  const identity = `map-test-bot-${randomUUID()}`;
  const token = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity,
    name: 'Map Voice test bot',
    ttl: 3600,
  });
  token.addGrant({
    roomJoin: true,
    room: `mv-${target.id}`,
    canPublish: true,
    canSubscribe: true,
    canPublishSources: [ProtocolTrackSource.MICROPHONE],
  });

  room = new Room();
  await room.connect(process.env.LIVEKIT_URL, await token.toJwt(), {
    autoSubscribe: false,
    dynacast: false,
  });
  source = new AudioSource(SAMPLE_RATE, CHANNELS);
  track = LocalAudioTrack.createAudioTrack('map-test-voice', source);
  const publishOptions = new TrackPublishOptions();
  publishOptions.source = TrackSource.SOURCE_MICROPHONE;
  await room.localParticipant.publishTrack(track, publishOptions);
  console.log(`[map-voice-bot] connected to ${target.name}`);
  console.log('[map-voice-bot] speaking synthetic audio; leave this process running while testing');

  audioLoop = (async () => {
    let frameNumber = 0;
    while (!stopping && room?.isConnected) {
      await source.captureFrame(makeSpeechFrame(frameNumber));
      frameNumber += 1;
      await new Promise((resolve) => setTimeout(resolve, FRAME_MS));
    }
  })();
  await audioLoop;
  await cleanup();
}

main().catch((error) => {
  console.error(`[map-voice-bot] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
