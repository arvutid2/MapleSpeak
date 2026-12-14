import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AudioLines,
  AppWindow,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Headphones,
  Heart,
  Leaf,
  Link,
  LogIn,
  LogOut,
  MapPinned,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Pencil,
  Plus,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppState,
  Command,
  CommandResult,
  Mode,
  Person,
  PublicConfig,
  RoomDetails,
  VoiceRoom,
} from '@maple-voice/shared';
import { temporaryAccountName } from '@maple-voice/shared';
import { VoiceEngine, type VoiceSnapshot } from '@maple-voice/voice-engine';
import { api, initialize, openOverlay, supabase } from './api';
import { authRedirectUrl, readAuthCallbackError, signInWithGoogle, signOut, watchAuthSession } from './authSession';
import { DetectionSession } from './detection/DetectionSession';
import type { DetectionMode } from './detection/DetectionProvider';
import { useMapPresentation } from './detection/useMapPresentation';
import { BrowserOverlayContent, useBrowserOverlay } from './detection/BrowserOverlay';
import { MapCapturePanel } from './MapCapturePanel';
import { CharacterIdentityPanel } from './CharacterIdentityPanel';
import { useCharacterIdentity } from './useCharacterIdentity';
import { VoiceSessionController, confirmedMapScope, stableMapScope, type VoiceSessionState } from './voiceSession';
import { MapleLeaf } from './MapleLeaf';
import { displayMapChannel, normalizeMapChannel, selectedMapWorld, selectedMapChannel } from './mapVoice';
import { browserUuid } from './browserCrypto';

const modes: { id: Mode; label: string; icon: typeof Users; description: string }[] = [
  {
    id: 'map',
    label: 'Map',
    icon: MapPinned,
    description: 'Share your MapleStory window and follow confirmed map changes.',
  },
  {
    id: 'friends',
    label: 'Friends',
    icon: Heart,
    description: 'Good company is always one call away.',
  },
  {
    id: 'party',
    label: 'Party',
    icon: Users,
    description: 'A little room for your next big adventure.',
  },
  {
    id: 'guild',
    label: 'Guild',
    icon: Shield,
    description: 'Your people. A place to come back to.',
  },
];
const engine = new VoiceEngine();
// Keep the crossfade audible without making a map change feel delayed. The
// fade starts when the remote LiveKit track is subscribed; room discovery and
// joining are kept on the critical path separately below.
const MAP_JOIN_FADE_IN_MS = 300;
const MAP_TEST_TONE_STORAGE_KEY = 'maple-map-transition-tone';
function personIdentityNote(person: Person) {
  return [person.character_world, `Account: ${temporaryAccountName(person.id)}`,
    person.identity_kind === 'temporary' ? 'Temporary identity' : person.character_state && person.character_state !== 'current' ? 'Live detection unavailable' : '',
    person.character_conflict ? 'Shared name claim' : ''].filter(Boolean).join(' · ');
}
function Avatar({ name, size = '' }: { name: string; size?: string }) {
  return (
    <span className={`avatar ${size}`} aria-hidden="true">
      {name.trim().slice(0, 2).toUpperCase()}
    </span>
  );
}
function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Users;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={34} strokeWidth={1.5} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
function Field({
  label,
  name,
  defaultValue = '',
  placeholder = '',
  required = false,
  maxLength = 48,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <label className="field">
      {label}
      <input
        name={name}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        minLength={required ? 2 : undefined}
        maxLength={maxLength}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
    </label>
  );
}
function getInviteCode(text: string) {
  try {
    return new URL(text).hash.match(/invite=([a-f0-9]+)/i)?.[1] ?? text.trim();
  } catch {
    return text.trim();
  }
}

export function App() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [state, setState] = useState<AppState | null>(null);
  const [mode, setMode] = useState<Mode>('map');
  // The native overlay has its own quick-view tab. It starts on Map so the
  // current location is visible even when the website is open on Friends.
  const [overlayTab, setOverlayTab] = useState<Mode>('map');
  const [selected, setSelected] = useState<string | null>(null);
  const [details, setDetails] = useState<RoomDetails | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [results, setResults] = useState<Person[] | null>(null);
  const [friendTab, setFriendTab] = useState<'all' | 'requests' | 'add'>('all');
  const [showProfile, setShowProfile] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState(
    () =>
      new URLSearchParams(location.hash.slice(1)).get('invite') ??
      sessionStorage.getItem('maple-invite') ??
      '',
  );
  const [invite, setInvite] = useState<{ code: string; roomId: string } | null>(null);
  const [voice, setVoice] = useState<VoiceSnapshot>({
    status: 'disconnected',
    people: [],
    micMuted: true,
    deafened: false,
  });
  const [testVoiceActive, setTestVoiceActive] = useState(false);
  const [voiceRoom, setVoiceRoom] = useState<VoiceRoom | null>(null);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('maple-volume') ?? 80));
  const [muted, setMuted] = useState<string[]>([]);
  const [personVolumes, setPersonVolumes] = useState<Record<string, number>>({});
  const setPersonVolume = useCallback((id: string, value: number) => {
    const level = Math.max(0, Math.min(1, value));
    engine.setPersonVolume(id, level);
    setPersonVolumes((previous) => ({ ...previous, [id]: level }));
  }, []);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [showAudio, setShowAudio] = useState(false);
  const [mapLocation, setMapLocation] = useState<import('@maple-voice/shared').MapLocation>({
    mapName: null,
    characterName: null,
    confidence: null,
    status: 'idle',
    observedAt: null,
    source: null,
  });
  const [mapWorld, setMapWorld] = useState(() => selectedMapWorld(localStorage.getItem('maple-map-world') ?? ''));
  const [mapChannel, setMapChannel] = useState(
    () => selectedMapChannel(localStorage.getItem('maple-map-channel') ?? ''),
  );
  const [mapContextEditing, setMapContextEditing] = useState(
    () => !selectedMapWorld(localStorage.getItem('maple-map-world') ?? '') || !selectedMapChannel(localStorage.getItem('maple-map-channel') ?? ''),
  );
  const [mapAutoJoin, setMapAutoJoin] = useState(
    () => localStorage.getItem('maple-map-auto-join') !== 'false',
  );
  const [mapTransitionTone, setMapTransitionTone] = useState(
    () => localStorage.getItem(MAP_TEST_TONE_STORAGE_KEY) === 'true',
  );
  const [detectionMode,setDetectionMode]=useState<DetectionMode>(()=>localStorage.getItem('maple-detection-mode')==='browser'?'browser':'native');
  const detector = useRef<DetectionSession | null>(null);
  const browserOverlay=useBrowserOverlay();
  const selectDetectionProvider=(next:DetectionMode)=>{
    const active=mapLocation.nativeConnection==='connected'||mapLocation.captureConnection==='connected'||mapLocation.status==='capturing';
    setDetectionMode(next);localStorage.setItem('maple-detection-mode',next);
    void detector.current?.select(next,active).catch(fail);
  };
  const activeCharacter = state?.characterIdentity?.active ?? null;
  const activeCharacterKey = JSON.stringify(activeCharacter);
  const characterUpdates = useRef(Promise.resolve());
  const lastToneMap = useRef<string | null>(null);
  const lastConfirmedMapScope = useRef<ReturnType<typeof confirmedMapScope>>(null);
  const mapPresentation = useMapPresentation(mapLocation);
  const toneContext = useRef<AudioContext | null>(null);
  const activeRoom = useRef<string | null>(null);
  const overlaySocket = useRef<WebSocket | null>(null);
  const overlayRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const sessionId = useRef(browserUuid());
  const sessionController = useRef<VoiceSessionController | null>(null);
  if (!sessionController.current) sessionController.current = new VoiceSessionController(engine, api, sessionId.current);
  const [voiceSession, setVoiceSession] = useState<VoiceSessionState>({ room: null, transitioning: false, waitingForMap: false, error: null });
  const outgoingCall = useRef<string | null>(null);
  const [ringingCall, setRingingCall] = useState<string | null>(null);
  const voiceAction = useRef(0);
  const currentUser = useRef<string | null>(null);
  const detailVersion = useRef(0);
  const { confirm: confirmCharacter, confirming: confirmingCharacter } = useCharacterIdentity({
    accountId: signedIn ? currentUser.current : null, sessionId: sessionId.current,
    location: mapLocation, world: mapWorld,
    onChange: (result) => setState((previous) => previous?.me.id === result.person.id && (previous.characterIdentity?.revision ?? -1) <= result.identity.revision
      ? { ...previous, me: result.person, characterIdentity: result.identity } : previous),
    onError: (error) => fail(error),
  });
  const refresh = useCallback(async () => {
    const next = await api<AppState>('/state');
    if (mounted.current && next.me.id === currentUser.current) {
      setState((previous) => previous?.me.id === next.me.id && (previous.characterIdentity?.revision ?? -1) > next.characterIdentity.revision
        ? { ...next, me: previous.me, characterIdentity: previous.characterIdentity } : next);
      engine.setBlocked(next.blocks.map((b) => b.id));
    }
  }, []);
  const refreshDetails = useCallback(async (id: string) => {
    const version = ++detailVersion.current;
    const account = currentUser.current;
    const next = await api<RoomDetails>(`/rooms/${id}`);
    if (version === detailVersion.current && account === currentUser.current && mounted.current)
      setDetails(next);
  }, []);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  const prepareMapTestTone = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      toneContext.current ??= new AudioContext();
      void toneContext.current.resume().catch(() => {});
    } catch {
      toneContext.current = null;
    }
  }, []);
  const playMapTestTone = useCallback((frequency: number) => {
    const context = toneContext.current;
    if (!context || context.state === 'closed') return;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.25);
  }, []);
  async function leaveVoice() {
    ++voiceAction.current;
    const call = outgoingCall.current; outgoingCall.current = null; setRingingCall(null);
    setTestVoiceActive(false);
    await sessionController.current!.leave();
    if (call) await api('/commands', { type: 'call.end', roomId: call });
  }
  useEffect(() => {
    mounted.current = true;
    const callbackError = readAuthCallbackError(window.location);
    if (callbackError) setError(callbackError);
    let unsubscribe: (() => void) | undefined;
    void initialize()
      .then((c) => {
        if (!mounted.current) return;
        setConfig(c);
        if (!supabase) return;
        const observer = watchAuthSession(
          supabase,
          (session) => {
            const nextId = session?.user.id ?? null;
            if (currentUser.current !== nextId) {
              currentUser.current = nextId;
              setState(null);
              setDetails(null);
              setSelected(null);
              setResults(null);
              setInvite(null);
              setError('');
              setNotice('');
              outgoingCall.current = null; setRingingCall(null);
              void sessionController.current!.leave().catch(() => {});
            }
            setSignedIn(!!session);
          },
          fail,
        );
        unsubscribe = observer.unsubscribe;
        void observer.restore().catch(fail);
      })
      .catch(fail);
    const unsubVoice = engine.subscribe(setVoice);
    const unsubSession = sessionController.current!.subscribe((next) => {
      setVoiceSession(next);
      activeRoom.current = next.room?.id ?? null;
      setVoiceRoom(next.room);
      if (next.error) setError(next.error);
    });
    detector.current = new DetectionSession(detectionMode);
    const unsubDetector = detector.current.subscribe(setMapLocation);
    return () => {
      mounted.current = false;
      unsubscribe?.();
      unsubVoice();
      unsubSession();
      unsubDetector();
      detector.current?.stop();
      detector.current = null;
      void sessionController.current!.leave().catch(() => {});
    };
  }, []);
  useEffect(() => {
    localStorage.setItem('maple-map-world', mapWorld);
    localStorage.setItem('maple-map-channel', mapChannel);
    localStorage.setItem('maple-map-auto-join', String(mapAutoJoin));
    localStorage.setItem(MAP_TEST_TONE_STORAGE_KEY, String(mapTransitionTone));
  }, [mapWorld, mapChannel, mapAutoJoin, mapTransitionTone]);
  const joinableMapScope = useMemo(
    () => stableMapScope(mapLocation, mapWorld, mapChannel, lastConfirmedMapScope.current),
    [mapLocation.mapName, mapLocation.mapState, mapLocation.nativeConnection, mapLocation.captureConnection, mapLocation.detectionProvider, mapWorld, mapChannel],
  );
  useEffect(() => {
    const confirmed = confirmedMapScope(mapLocation, mapWorld, mapChannel);
    if (confirmed) lastConfirmedMapScope.current = confirmed;
    if (mapLocation.nativeConnection === 'disconnected' && mapLocation.captureConnection === 'disconnected') {
      lastConfirmedMapScope.current = null;
    }
  }, [mapLocation.mapName, mapLocation.mapState, mapLocation.status, mapLocation.nativeConnection, mapLocation.captureConnection, mapWorld, mapChannel]);
  useEffect(() => {
    if (!mapTransitionTone || mapLocation.status !== 'confirmed' || !mapLocation.mapName) return;
    const mapName = mapLocation.mapName.trim().toLowerCase();
    if (!mapName || lastToneMap.current === mapName) return;
    const firstConfirmedMap = lastToneMap.current === null;
    lastToneMap.current = mapName;
    playMapTestTone(firstConfirmedMap ? 880 : 660);
  }, [mapLocation.mapName, mapLocation.status, mapTransitionTone, playMapTestTone]);
  useEffect(() => {
    sessionController.current!.updateMap(signedIn && mapAutoJoin ? joinableMapScope : null);
  }, [signedIn, mapAutoJoin, joinableMapScope]);
  useEffect(() => {
    const id = outgoingCall.current;
    if (!id) return;
    const call = state?.calls?.find((item) => item.id === id);
    if (call?.state === 'accepted') {
      const version = voiceAction.current;
      outgoingCall.current = null; setRingingCall(null);
      void api<RoomDetails>(`/rooms/${id}`).then((info) => { if (version === voiceAction.current) return joinVoice(info.room); }).catch(fail);
    } else if (call?.state === 'ended') {
      outgoingCall.current = null; setRingingCall(null); setNotice(`Call ${call.ended_reason ?? 'ended'}.`);
    }
  }, [state?.calls]);
  useEffect(() => {
    if (!signedIn) return;
    let running = false;
    const load = async () => {
      if (running) return;
      running = true;
      try {
        await refresh();
      } catch (e) {
        fail(e);
      } finally {
        running = false;
      }
    };
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [signedIn, refresh]);
  useEffect(() => {
    if (!selected || !signedIn) {
      ++detailVersion.current;
      setDetails(null);
      return;
    }
    void refreshDetails(selected).catch((e) => {
      setSelected(null);
      fail(e);
    });
  }, [selected, signedIn, refreshDetails]);
  useEffect(() => {
    if (!voiceRoom) return;
    let active = true;
    const timer = setInterval(
      () =>
        void api('/voice/heartbeat', { roomId: voiceRoom.id, sessionId: sessionId.current }).catch(
          (e) => {
            if (active && [401,403,404,409].includes(e?.status)) { void leaveVoice().catch(() => {}); fail(e); }
          },
        ),
      5000,
    );
    return () => { active = false; clearInterval(timer); };
  }, [voiceRoom]);
  useEffect(() => {
    if (!voiceRoom || voice.status !== 'connected') return;
    const roomId = voiceRoom.id;
    const account = currentUser.current;
    // Serialize updates so a delayed older observation cannot replace a newer
    // character. Updating participant metadata keeps audio and room intact.
    characterUpdates.current = characterUpdates.current.catch(() => {}).then(async () => {
      if (activeRoom.current !== roomId || currentUser.current !== account) return;
      await api('/voice/character', { roomId, sessionId: sessionId.current });
    }).catch((e) => {
      if (activeRoom.current === roomId) fail(e);
    });
  }, [voiceRoom?.id, voice.status, activeCharacterKey]);
  useEffect(() => {
    engine.setMaster(volume / 100);
    localStorage.setItem('maple-volume', String(volume));
  }, [volume]);
  useEffect(() => {
    if (joinCode) {
      sessionStorage.setItem('maple-invite', joinCode);
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, [joinCode]);
  useEffect(() => {
    const readLink = () => {
      const code = new URLSearchParams(location.hash.slice(1)).get('invite');
      if (code) setJoinCode(code);
    };
    window.addEventListener('hashchange', readLink);
    return () => window.removeEventListener('hashchange', readLink);
  }, []);
  useEffect(() => {
    if (!selected || !signedIn) return;
    const timer = setInterval(
      () => void refreshDetails(selected).catch(() => setDetails(null)),
      15000,
    );
    return () => clearInterval(timer);
  }, [selected, signedIn, refreshDetails]);
  useEffect(() => {
    if (!selected || !state) return;
    if (!state.rooms.some((r) => r.id === selected)) {
      setSelected(null);
      setDetails(null);
      if (activeRoom.current === selected) void leaveVoice().catch(fail);
    }
  }, [state, selected]);

  async function run<T>(work: () => Promise<T>, message = ''): Promise<T | undefined> {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await work();
      if (message) setNotice(message);
      return result;
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  async function command(c: Command, message = '') {
    return run(async () => {
      const result = await api<CommandResult>('/commands', c);
      if (c.type === 'invite.revoke') setInvite(null);
      await refresh();
      if (selected) await refreshDetails(selected).catch(() => setDetails(null));
      return result;
    }, message);
  }
  async function login() {
    if (!supabase) {
      setError('Google sign-in is not configured yet. The host needs to connect Supabase.');
      return;
    }
    await run(async () => {
      await signInWithGoogle(supabase!, authRedirectUrl(window.location));
    });
  }
  async function switchMode(next: Mode) {
    if (next === mode) return;
    await run(async () => {
      setMode(next);
      setSelected(null);
      setDetails(null);
      setCreating(false);
      setInvite(null);
      setNotice('');
    });
  }
  async function chooseRoom(room: VoiceRoom) {
    await run(async () => {
      setSelected(room.id);
      setInvite(null);
    });
  }
  async function joinVoice(room: VoiceRoom) {
    ++voiceAction.current;
    const oldCall = outgoingCall.current; outgoingCall.current = null; setRingingCall(null);
    if (oldCall && oldCall !== room.id) await api('/commands', { type: 'call.end', roomId: oldCall });
    setTestVoiceActive(false);
    await sessionController.current!.join(room);
    void refresh().catch(() => {});
  }
  async function joinMapVoice() {
    const scope = joinableMapScope;
    if (!scope) throw new Error('Confirm a map and choose World and Channel before joining Map Voice.');
    ++voiceAction.current;
    const oldCall = outgoingCall.current; outgoingCall.current = null; setRingingCall(null);
    if (oldCall) await api('/commands', { type: 'call.end', roomId: oldCall });
    setMapAutoJoin(true);
    await sessionController.current!.joinMap(scope);
    void refresh().catch(() => {});
  }

  const handleOverlayCommand = useCallback(
    async (action: { command?: string; tab?: Mode; roomId?: string; personId?: string; value?: number; invitationId?: string; confirmed?: boolean }) => {
      try {
        switch (action.command) {
          case 'tab':
            // Browsing a tab never changes the active voice room.
            if (action.tab && modes.some((item) => item.id === action.tab)) setOverlayTab(action.tab);
            break;
          case 'join_room': {
            const room = state?.rooms.find((item) => item.id === action.roomId);
            if (room) await joinVoice(room);
            break;
          }
          case 'join_map': {
            await joinMapVoice();
            break;
          }
          case 'leave_voice':
            await leaveVoice();
            break;
          case 'toggle_mic':
            if (voice.status === 'connected') await engine.setMicrophone(voice.micMuted);
            break;
          case 'toggle_deafen':
            engine.setDeafened(!voice.deafened);
            break;
          case 'toggle_person_mute':
            if (action.personId) {
              const next = !muted.includes(action.personId);
              engine.setPersonMuted(action.personId, next);
              setMuted((previous) =>
                next
                  ? [...new Set([...previous, action.personId!])]
                  : previous.filter((id) => id !== action.personId),
              );
            }
            break;
          case 'set_person_volume':
            if (action.personId && typeof action.value === 'number')
              setPersonVolume(action.personId, action.value);
            break;
          case 'block_person':
            if (action.personId && (action.confirmed || window.confirm('Block this Maple Voice account?'))) {
              await command({ type: 'block.set', target: action.personId, blocked: true }, 'Account blocked.');
            }
            break;
          case 'accept_call':
            if (action.invitationId) await acceptInvitation(action.invitationId);
            break;
          case 'decline_call':
            if (action.invitationId) await command({ type: 'room.decline', invitationId: action.invitationId });
            break;
          case 'cancel_call':
            if (action.roomId) { await api('/commands', { type: 'call.end', roomId: action.roomId }); if (ringingCall === action.roomId) { outgoingCall.current = null; setRingingCall(null); } await refresh(); }
            break;
          case 'call_friend': {
            const person = state?.friends.find((item) => item.id === action.personId);
            if (person) await startCall(person);
            break;
          }
          default:
            break;
        }
      } catch (error) {
        fail(error);
      }
    },
    [mapLocation.mapName, muted, state, voice.deafened, voice.micMuted, voice.status],
  );
  async function startCall(person: Person) {
    await run(async () => {
      await leaveVoice();
      const version = voiceAction.current;
      const result = await api<CommandResult>('/commands', {
        type: 'call.start',
        target: person.id,
      });
      if (version !== voiceAction.current) { await api('/commands', { type: 'call.end', roomId: result.roomId }); return; }
      outgoingCall.current = result.roomId!; setRingingCall(result.roomId!);
      await refresh();
      setSelected(result.roomId!);
      setMode('friends');
      setNotice(`Call invitation sent to ${person.display_name}.`);
    });
  }
  async function openJoinedRoom(roomId: string, expectedAction?: number) {
    await refresh();
    const info = await api<RoomDetails>(`/rooms/${roomId}`);
    if (expectedAction != null && expectedAction !== voiceAction.current) return null;
    setMode(info.room.kind === 'call' ? 'friends' : info.room.kind);
    setSelected(roomId);
    setCreating(false);
    setInvite(null);
    return info;
  }
  async function acceptInvitation(id: string) {
    await run(async () => {
      const call = state?.calls.some((item) => item.invitation_id === id);
      const version = call ? ++voiceAction.current : undefined;
      const result = await api<CommandResult>('/commands', {
        type: 'room.accept',
        invitationId: id,
      });
      if (result.roomId) {
        const info = await openJoinedRoom(result.roomId,version);
        if (call && info && version === voiceAction.current) await joinVoice(info.room);
        else if (call && !info) await api('/commands',{type:'call.end',roomId:result.roomId});
      }
    }, 'Invitation accepted. You can join voice when you’re ready.');
  }
  async function submitJoin(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const result = await api<CommandResult>('/commands', {
        type: 'room.join',
        code: getInviteCode(joinCode),
      });
      if (result.roomId) {
        sessionStorage.removeItem('maple-invite');
        setJoinCode('');
        await openJoinedRoom(result.roomId);
      }
    }, 'You’re in! Your room is ready.');
  }
  async function createRoom(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await run(async () => {
      const result = await api<CommandResult>('/commands', {
        type: 'room.create',
        kind: mode === 'guild' ? 'guild' : 'party',
        name: String(form.get('name')),
      });
      if (result.roomId) await openJoinedRoom(result.roomId);
    });
  }
  async function makeInvite() {
    if (!selected) return;
    const result = await command({ type: 'room.invite', roomId: selected });
    if (result?.code) setInvite({ code: result.code, roomId: selected });
  }
  async function copyInvite() {
    if (!invite) return;
    await run(async () => {
      await navigator.clipboard.writeText(`${location.origin}/#invite=${invite.code}`);
    }, 'Invitation link copied.');
  }
  const active = modes.find((m) => m.id === mode)!;
  const shownRooms =
    mode === 'map' ? [] : state?.rooms.filter((r) => r.kind === (mode === 'friends' ? 'call' : mode)) ?? [];
  const waiting = state?.requests.filter((r) => r.recipient === state.me.id).length ?? 0;
  const chosen = state?.rooms.find((r) => r.id === selected) ?? null;
  const manage = details?.room.role === 'owner' || details?.room.role === 'moderator';

  const overlayPayload = useMemo(() => ({
    mapName: mapPresentation.name,
    mapRegion: mapPresentation.region || null,
    mapTitle: mapPresentation.title,
    detectionProvider: detectionMode,
    detectionConnected: mapPresentation.active,
    signedIn,
    tab: overlayTab,
    meId: state?.me.id ?? null,
    mapStatus: mapPresentation.state,
    characterName: activeCharacter?.name ?? (!signedIn ? mapLocation.characterName : null),
    characterDetection: state?.characterIdentity?.detection ?? 'unavailable',
    world: mapWorld.trim(),
    channel: displayMapChannel(mapChannel),
    nativeConnection: mapLocation.nativeConnection ?? 'disconnected',
    voiceStatus: voiceSession.transitioning ? 'connecting' : voice.status,
    voiceTransitioning: voiceSession.transitioning,
    voiceJoinable: Boolean(signedIn && config?.voiceConfigured && joinableMapScope && !voiceSession.transitioning),
    voiceError: voiceSession.error,
    micMuted: voice.micMuted,
    deafened: voice.deafened,
    voiceRoom: voiceRoom
      ? { id: voiceRoom.id, name: voiceRoom.name, kind: voiceRoom.kind, memberCount: voiceRoom.member_count }
      : null,
    participants: voice.people.map((person) => ({
      ...person,
      localMuted: muted.includes(person.id),
      volume: personVolumes[person.id] ?? 1,
    })),
    rooms: state?.rooms ?? [],
    friends: state?.friends ?? [],
    calls: state?.calls ?? [],
    }), [mapChannel, activeCharacter?.name, mapLocation.characterName, mapPresentation.name, mapPresentation.region, mapPresentation.title, mapPresentation.state, mapPresentation.active, detectionMode, mapLocation.nativeConnection, mapWorld, muted, personVolumes, overlayTab, signedIn, state, voice.deafened, voice.micMuted, voice.people, voice.status, voiceRoom, voiceSession.transitioning, voiceSession.error, config?.voiceConfigured, joinableMapScope]);
  const overlayPayloadRef = useRef(overlayPayload);
  overlayPayloadRef.current = overlayPayload;
  const overlayCommandRef = useRef(handleOverlayCommand);
  overlayCommandRef.current = handleOverlayCommand;
  const sendOverlayState = useCallback(() => {
    const socket = overlaySocket.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: 'state', payload: overlayPayloadRef.current }));
  }, []);

  useEffect(() => {
    // The native overlay is a presentation client, not an OCR provider.  It
    // can therefore render Browser-mode state through the same loopback bridge
    // without starting a second capture/OCR session.  Keeping this bridge
    // active for both providers is what makes the two modes share one overlay.
    let stopped = false;
    const connect = () => {
      if (stopped || typeof WebSocket === 'undefined') return;
      const socket = new WebSocket('ws://127.0.0.1:8770/v1/overlay');
      overlaySocket.current = socket;
      socket.onopen = () => sendOverlayState();
      socket.onmessage = (event) => {
        try {
          const value = JSON.parse(String(event.data)) as { type?: string; command?: string; tab?: Mode; roomId?: string; personId?: string; value?: number };
          if (value.type === 'command') void overlayCommandRef.current(value);
        } catch {
          // A malformed local overlay message must never affect the website.
        }
      };
      socket.onclose = () => {
        if (overlaySocket.current === socket) overlaySocket.current = null;
        if (!stopped) overlayRetry.current = setTimeout(connect, 1500);
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      stopped = true;
      if (overlayRetry.current) clearTimeout(overlayRetry.current);
      overlayRetry.current = null;
      overlaySocket.current?.close();
      overlaySocket.current = null;
    };
  }, [sendOverlayState]);

  useEffect(() => {
    sendOverlayState();
  }, [sendOverlayState, overlayPayload]);


  const voicePeoplePanel = (
                  <div className="voice-people">
                    {voice.people.map((p) => (
                      <div className={`person-row ${p.speaking ? 'speaking' : ''}`} key={p.id}>
                        <div className="person-copy">
                          <strong>
                            {p.name}
                            {p.id === state?.me.id ? ' (you)' : ''}
                          </strong>
                          <span>
                            {p.accountName ? `Account: ${p.accountName} · ` : ''}
                            {p.characterWorld ? `${p.characterWorld} · ` : ''}
                            {p.characterName ? (p.characterDetection !== 'current' ? 'Live detection unavailable · ' : '') : 'Temporary account · '}
                            {p.characterConflict ? 'Shared name claim · ' : ''}
                            {p.muted ? 'Microphone muted' : p.speaking ? 'Speaking' : 'Listening'}
                          </span>
                        </div>
                        {p.id === state?.me.id ? (
                          <span
                            role="img"
                            className={`voice-person-mic ${p.muted ? 'is-muted' : 'is-unmuted'}`}
                            aria-label={
                              p.muted ? 'Your microphone is muted' : 'Your microphone is on'
                            }
                          >
                            {p.muted ? <MicOff size={17} /> : <Mic size={17} />}
                          </span>
                        ) : (
                          <>
                          <label className="participant-volume">
                            <Volume2 size={17} />
                            <input aria-label={`Volume for ${p.name}`} type="range" min="0" max="100" value={(personVolumes[p.id] ?? 1) * 100}
                              onChange={(e) => setPersonVolume(p.id, Number(e.target.value) / 100)} />
                          </label>
                          <details className="person-menu">
                            <summary aria-label={`Audio for ${p.name}`}>
                              <Volume2 size={17} />
                            </summary>
                            <div>
                              <button
                                onClick={() => {
                                  const value = !muted.includes(p.id);
                                  engine.setPersonMuted(p.id, value);
                                  setMuted(
                                    value ? [...muted, p.id] : muted.filter((id) => id !== p.id),
                                  );
                                }}
                              >
                                {muted.includes(p.id) ? 'Unmute locally' : 'Mute locally'}
                              </button>
                              <button
                                className="danger-text"
                                disabled={busy}
                                onClick={() =>
                                  window.confirm(`Block ${p.name}'s Maple Voice account?`) && void command(
                                    { type: 'block.set', target: p.id, blocked: true },
                                    'Account blocked.',
                                  )
                                }
                              >
                                Block account
                              </button>
                            </div>
                          </details>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
  );

  return (
    <div className={'app-shell ' + (mode === 'map' ? 'map-page' : '')}>
      {browserOverlay.render(<BrowserOverlayContent location={mapLocation} presentation={mapPresentation} world={mapWorld} channel={mapChannel} signedIn={signedIn} activeCharacter={activeCharacter?.name ?? mapLocation.characterName} voice={voice} voiceRoom={voiceRoom} friends={state?.friends} rooms={state?.rooms} tab={overlayTab} onTab={setOverlayTab} onToggleMic={() => void engine.setMicrophone(voice.micMuted)} onToggleDeafen={() => engine.setDeafened(!voice.deafened)} onJoinMap={() => void run(joinMapVoice)} onLeave={() => void leaveVoice()} joinable={Boolean(joinableMapScope)} joining={voiceSession.transitioning} />)}
      <header className="topbar">
        <a className="brand" href="/" aria-label="Maple Voice home">
          <span className="brand-leaf">
            <MapleLeaf size={38} />
          </span>
          <span>
            Maple <strong>Voice</strong>
          </span>
        </a>
        <nav className="top-nav" aria-label="Primary navigation">
          {modes.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="top-nav-button"
              onClick={() => void switchMode(id)}
              aria-current={mode === id ? 'page' : undefined}
              disabled={busy}
            >
              <Icon size={19} />
              <span>{id === 'map' ? 'Map Voice' : label}</span>
              {id === 'friends' && waiting > 0 && <span className="count">{waiting}</span>}
            </button>
          ))}
        </nav>
        {signedIn && state ? (
          <button
            className="account-button"
            onClick={() => setShowProfile((v) => !v)}
            aria-expanded={showProfile}
          >
            <span>{state.me.display_name}</span>
            <ChevronDown size={17} />
          </button>
        ) : (
          <button className="header-login" onClick={() => void login()} disabled={busy || !config}>
            <LogIn size={17} /> Sign in with Google
          </button>
        )}
      </header>
      <p className="site-tagline">A familiar voice. A better adventure.</p>
      <main>
        <div className="feedback" aria-live="polite">
          {error && (
            <div className="message error" role="alert">
              <span>{error}</span>
              <button aria-label="Dismiss error" onClick={() => setError('')}>
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="message success">
              <Check size={18} />
              <span>{notice}</span>
              <button aria-label="Dismiss message" onClick={() => setNotice('')}>
                <X size={16} />
              </button>
            </div>
          )}
        </div>
        {showProfile && state && (
          <section className="panel profile-panel">
            <div className="section-title">
              <h2>Your Maple Voice profile</h2>
              <button
                className="icon-button"
                aria-label="Close profile"
                onClick={() => setShowProfile(false)}
              >
                <X />
              </button>
            </div>
            <CharacterIdentityPanel identity={state.characterIdentity} location={mapLocation} world={mapWorld} signedIn={signedIn} confirming={confirmingCharacter} onWorld={setMapWorld} onConfirm={(id) => void confirmCharacter(id)} onRescan={() => detector.current?.rescanCharacter()} />
            <p className="hint">Account: {temporaryAccountName(state.me.id)}. Friendships, permissions and blocks stay with this account.</p>
            {!!state.characterIdentity?.associations.length && <p className="hint">Associated characters: {state.characterIdentity.associations.map((character) => `${character.name} (${character.world})`).join(', ')}</p>}
            <button type="button" className="subtle" onClick={() => void run(async () => { await leaveVoice(); await signOut(supabase!); setShowProfile(false); })}><LogOut size={16} /> Sign out</button>
            {state.blocks.length > 0 && (
              <details>
                <summary>Blocked accounts ({state.blocks.length})</summary>
                {state.blocks.map((p) => (
                  <div className="person-row" key={p.id}>
                    <span>{p.display_name}</span>
                    <button
                      onClick={() =>
                        void command(
                          { type: 'block.set', target: p.id, blocked: false },
                          'Account unblocked.',
                        )
                      }
                      disabled={busy}
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </details>
            )}
          </section>
        )}
        <div className="workspace">
          <section className="panel social-panel" aria-label="Voice groups">
            <div className="social-body">
              <div className={'section-title ' + (mode === 'map' ? 'map-page-title' : '')}>
                <div>
                  <h2>
                    {mode === 'friends'
                      ? 'Your friends'
                      : mode === 'map'
                        ? 'Map Voice'
                        : mode === 'party'
                          ? 'Party up'
                          : 'Your guilds'}
                  </h2>
                  <p>{mode === 'map' ? 'Talk with players on the same map, world and channel.' : active.description}</p>
                </div>
                {signedIn && mode !== 'map' && (
                  <button
                    className="primary compact"
                    onClick={() =>
                      mode === 'friends' ? setFriendTab('add') : setCreating((v) => !v)
                    }
                    aria-expanded={mode === 'friends' ? friendTab === 'add' : creating}
                  >
                    <Plus size={17} />
                    {mode === 'friends'
                      ? 'Add friend'
                      : mode === 'party'
                        ? 'Create party'
                        : 'Create guild'}
                  </button>
                )}
              </div>
              {!signedIn ? (
                <>
                  {mode === 'map' && (
                    <MapCapturePanel
                      provider={detectionMode} onProvider={selectDetectionProvider}
                      onFailureCapture={enabled=>detector.current?.setFailureCaptureEnabled(enabled)}
                      onCaptureDiagnostic={()=>detector.current?.captureDiagnostic()}
                      signedIn={false}
                      location={mapLocation}
                      presentation={mapPresentation}
                      world={mapWorld}
                      channel={mapChannel}
                      autoJoin={mapAutoJoin}
                      transitionTone={mapTransitionTone}
                      onWorld={setMapWorld}
                      onChannel={setMapChannel}
                      onAutoJoin={setMapAutoJoin}
                      onTransitionTone={(enabled) => {
                        setMapTransitionTone(enabled);
                        if (enabled) prepareMapTestTone();
                      }}
                      onStart={() => {
                        prepareMapTestTone();
                        void detector.current?.start().catch(fail);
                      }}
                      onStop={() => detector.current?.stop()}
                      onManual={(map) => detector.current?.setManual(map)}
                      editingContext={mapContextEditing}
                      onEditingContextChange={setMapContextEditing}
                      onlineCount={voiceRoom?.kind === 'map' ? voice.people.length : 0}
                    />
                  )}
                  <div className={mode === 'map' ? 'map-signin' : 'welcome'}>
                    <div className="welcome-art">
                      <Headphones size={58} strokeWidth={1.5} />
                      <span className="little-leaf">
                        <Leaf size={24} />
                      </span>
                    </div>
                    <h3>
                      {mode === 'friends'
                        ? 'Your next “hey, you’re on!” starts here.'
                        : mode === 'map'
                          ? 'Bring your game window into the conversation.'
                          : mode === 'party'
                            ? 'One invite. Your whole party.'
                            : 'A home for your favorite people.'}
                    </h3>
                    <p>
                      {mode === 'friends'
                        ? 'Sign in to find familiar faces, send a friend request, or start a private call.'
                        : mode === 'map'
                          ? 'Share a MapleStory window and Map Voice will switch only after Maple-specific anchors and several stable readings.'
                          : mode === 'party'
                            ? 'Create a private room and share a link or code. No in-game party setup needed.'
                            : 'Create a community anyone can join by invitation. Your membership will be here when you return.'}
                    </p>
                    <button
                      className="primary"
                      onClick={() => void login()}
                      disabled={busy || !config}
                    >
                      <LogIn size={18} /> Sign in with Google
                      <ArrowRight size={17} />
                    </button>
                    <span className="small-note">
                      {mode === 'map'
                        ? 'Screen sharing is opt-in and local.'
                        : 'No screen sharing needed.'}
                    </span>
                    {config && !config.authConfigured && (
                      <p className="setup-note">
                        Sign-in is awaiting host setup. Your private space will be ready once
                        account services are connected.
                      </p>
                    )}
                    {config?.authConfigured && !config.accountConfigured && (
                      <p className="setup-note">
                        Supabase Auth is connected, but the private account database is still being
                        configured. Google sign-in can be enabled separately; profiles and social
                        rooms need the server-only DATABASE_URL and migration first.
                      </p>
                    )}
                  </div>
                </>
              ) : !state ? (
                <p className="loading" role="status">
                  Finding your people…
                </p>
              ) : (
                <>
                  {mode === 'map' && (
                    <MapCapturePanel
                      signedIn={signedIn}
                      provider={detectionMode} onProvider={selectDetectionProvider}
                      onFailureCapture={enabled=>detector.current?.setFailureCaptureEnabled(enabled)}
                      onCaptureDiagnostic={()=>detector.current?.captureDiagnostic()}
                      location={mapLocation}
                      presentation={mapPresentation}
                      world={mapWorld}
                      channel={mapChannel}
                      autoJoin={mapAutoJoin}
                      transitionTone={mapTransitionTone}
                      onWorld={setMapWorld}
                      onChannel={setMapChannel}
                      onAutoJoin={setMapAutoJoin}
                      onTransitionTone={(enabled) => {
                        setMapTransitionTone(enabled);
                        if (enabled) prepareMapTestTone();
                      }}
                      onStart={() => {
                        prepareMapTestTone();
                        void detector.current?.start().catch(fail);
                      }}
                      onStop={() => detector.current?.stop()}
                      onManual={(map) => detector.current?.setManual(map)}
                      editingContext={mapContextEditing}
                      onEditingContextChange={setMapContextEditing}
                      onlineCount={voiceRoom?.kind === 'map' ? voice.people.length : 0}
                    />
                  )}
                  {mode === 'friends' && (
                    <>
                      <div className="subnav" aria-label="Friends view">
                        <button
                          aria-pressed={friendTab === 'all'}
                          onClick={() => setFriendTab('all')}
                        >
                          All friends <span>{state.friends.length}</span>
                        </button>
                        <button
                          aria-pressed={friendTab === 'requests'}
                          onClick={() => setFriendTab('requests')}
                        >
                          Requests {waiting > 0 && <span>{waiting}</span>}
                        </button>
                      </div>
                      {friendTab === 'add' && (
                        <div className="add-friends">
                          <search>
                            <form
                              aria-label="Find friends"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const query = String(new FormData(e.currentTarget).get('query'));
                                void run(async () =>
                                  setResults(
                                    await api<Person[]>(`/search?q=${encodeURIComponent(query)}`),
                                  ),
                                );
                              }}
                            >
                              <label htmlFor="friend-search">Display name or character name</label>
                              <div className="input-action">
                                <Search size={18} />
                                <input
                                  id="friend-search"
                                  name="query"
                                  type="search"
                                  minLength={2}
                                  maxLength={64}
                                  required
                                  placeholder="Who are you looking for?"
                                  autoCapitalize="none"
                                  autoCorrect="off"
                                  spellCheck={false}
                                />
                                <button className="primary" disabled={busy}>
                                  Search
                                </button>
                              </div>
                            </form>
                          </search>
                          {results?.length === 0 && (
                            <p className="hint">
                              No players found. Try their Maple Voice display name.
                            </p>
                          )}
                          {results?.map((p) => (
                            <div className="person-row" key={p.id}>
                              <div className="person-copy">
                                <strong>{p.display_name}</strong>
                                <span>
                                  {personIdentityNote(p)}
                                </span>
                              </div>
                              {state.friends.some((f) => f.id === p.id) ? (
                                <span className="soft-tag">Friends</span>
                              ) : state.requests.some(
                                  (r) => r.sender === p.id || r.recipient === p.id,
                                ) ? (
                                <span className="soft-tag">Requested</span>
                              ) : (
                                <button
                                  className="secondary compact"
                                  disabled={busy}
                                  onClick={() =>
                                    void command(
                                      { type: 'friend.request', target: p.id },
                                      'Friend request sent.',
                                    )
                                  }
                                >
                                  <UserPlus size={16} /> Add
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {friendTab === 'all' &&
                        (state.friends.length === 0 ? (
                          <Empty icon={Heart} title="Leave a little room for friends.">
                            Add a friend by their display name or character name. Your first hello
                            is just a search away.
                          </Empty>
                        ) : (
                          <div className="people-list">
                            {state.friends.map((p) => (
                              <div className="person-row" key={p.id}>
                                <div className="avatar-wrap">
                                  <span
                                    className={`presence ${p.online ? 'online' : ''}`}
                                    aria-label={p.online ? 'Online' : 'Offline'}
                                  />
                                </div>
                                <div className="person-copy">
                                  <strong>{p.display_name}</strong>
                                  <span>
                                    {personIdentityNote(p)}
                                  </span>
                                </div>
                                <button
                                  className="secondary compact"
                                  onClick={() => void startCall(p)}
                                  disabled={busy}
                                >
                                  <Phone size={16} /> Call
                                </button>
                                <details className="person-menu">
                                  <summary aria-label={`Options for ${p.display_name}`}>
                                    <Settings2 size={17} />
                                  </summary>
                                  <div>
                                    <button
                                      onClick={() =>
                                        void command(
                                          { type: 'friend.remove', target: p.id },
                                          'Friend removed.',
                                        )
                                      }
                                      disabled={busy}
                                    >
                                      Remove friend
                                    </button>
                                    <button
                                      className="danger-text"
                                      onClick={() =>
                                        void command(
                                          { type: 'block.set', target: p.id, blocked: true },
                                          'Account blocked. You won’t hear them in voice.',
                                        )
                                      }
                                      disabled={busy}
                                    >
                                      Block account
                                    </button>
                                  </div>
                                </details>
                              </div>
                            ))}
                          </div>
                        ))}
                      {friendTab === 'requests' &&
                        (state.requests.length === 0 ? (
                          <Empty icon={UserPlus} title="All caught up.">
                            Your friend requests will appear here.
                          </Empty>
                        ) : (
                          state.requests.map((r) => (
                            <div className="person-row" key={r.id}>
                              <div className="person-copy">
                                <strong>{r.display_name}</strong>
                                <span>
                                  {r.sender === state.me.id
                                    ? 'Request sent'
                                    : 'Wants to be friends'}
                                </span>
                              </div>
                              {r.recipient === state.me.id && (
                                <button
                                  className="primary compact"
                                  onClick={() =>
                                    void command(
                                      { type: 'friend.respond', requestId: r.id, accept: true },
                                      'You’re friends now.',
                                    )
                                  }
                                  disabled={busy}
                                >
                                  Accept
                                </button>
                              )}
                              <button
                                className="subtle compact"
                                onClick={() =>
                                  void command({
                                    type: 'friend.respond',
                                    requestId: r.id,
                                    accept: false,
                                  })
                                }
                                disabled={busy}
                              >
                                {r.sender === state.me.id ? 'Cancel' : 'Decline'}
                              </button>
                            </div>
                          ))
                        ))}
                    </>
                  )}
                  {creating && mode !== 'friends' && mode !== 'map' && (
                    <form
                      className="create-form"
                      aria-label={`Create ${mode}`}
                      onSubmit={(e) => void createRoom(e)}
                    >
                      <Field
                        label={mode === 'guild' ? 'Guild name' : 'Party name'}
                        name="name"
                        placeholder={
                          mode === 'guild' ? 'Give your people a home' : 'Name your next adventure'
                        }
                        required
                      />
                      <p className="hint">
                        {mode === 'guild'
                          ? 'Anyone can create a guild. No in-game leadership verification.'
                          : 'Private and temporary. Closes after 24 hours without activity.'}
                      </p>
                      <div className="button-row">
                        <button className="primary" disabled={busy}>
                          Create {mode}
                        </button>
                        <button type="button" className="subtle" onClick={() => setCreating(false)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                  {shownRooms.length > 0 && (
                    <div
                      className="room-list"
                      aria-label={mode === 'friends' ? 'Private calls' : 'Your rooms'}
                    >
                      {shownRooms.map((r) => (
                        <button
                          className={`room-option ${selected === r.id ? 'selected' : ''}`}
                          key={r.id}
                          onClick={() => void chooseRoom(r)}
                          disabled={busy}
                        >
                          <span className="room-icon">
                            {r.kind === 'guild' ? (
                              <Shield size={23} />
                            ) : r.kind === 'call' ? (
                              <Phone size={23} />
                            ) : (
                              <Users size={23} />
                            )}
                          </span>
                          <span>
                            <strong>{r.name}</strong>
                            <small>
                              {r.member_count} {r.member_count === 1 ? 'member' : 'members'} ·{' '}
                              {r.role === 'owner'
                                ? 'Your room'
                                : r.role === 'moderator'
                                  ? 'Moderator'
                                  : r.kind === 'guild'
                                    ? 'Saved membership'
                                    : 'Private room'}
                            </small>
                          </span>
                          <ArrowRight size={18} />
                        </button>
                      ))}
                    </div>
                  )}
                  {mode !== 'friends' && mode !== 'map' && !creating && shownRooms.length === 0 && (
                    <Empty
                      icon={mode === 'guild' ? Shield : Users}
                      title={
                        mode === 'guild'
                          ? 'Put down some roots.'
                          : 'Every adventure starts with a party.'
                      }
                    >
                      {mode === 'guild'
                        ? 'Create your own guild or join with an invitation. No character-name roster to maintain.'
                        : 'Create a private room for your friends, or use an invitation to join theirs.'}
                    </Empty>
                  )}
                  {details && details.room.id === selected && (
                    <div className="room-detail">
                      <div className="section-title">
                        <h3>{details.room.name}</h3>
                        <span className="soft-tag">{details.room.role}</span>
                      </div>
                      <div className="members">
                        {details.members.map((p) => (
                          <div className="person-row" key={p.id}>
                            <div className="person-copy">
                              <strong>
                                {p.display_name}
                                {p.id === state.me.id ? ' (you)' : ''}
                              </strong>
                              <span>
                                {p.role === 'owner'
                                  ? 'Owner'
                                  : p.role === 'moderator'
                                    ? 'Moderator'
                                    : 'Member'} · {personIdentityNote(p)}
                              </span>
                            </div>
                            {p.role === 'owner' && <Crown size={18} className="owner-crown" />}
                            {manage && p.id !== state.me.id && p.role !== 'owner' && (
                              <details className="person-menu">
                                <summary aria-label={`Manage ${p.display_name}`}>
                                  <Settings2 size={17} />
                                </summary>
                                <div>
                                  {details.room.role === 'owner' &&
                                    details.room.kind === 'guild' && (
                                      <button
                                        disabled={busy}
                                        onClick={() =>
                                          void command(
                                            {
                                              type: 'member.update',
                                              roomId: selected!,
                                              target: p.id,
                                              action: p.role === 'moderator' ? 'demote' : 'promote',
                                            },
                                            'Member permissions updated.',
                                          )
                                        }
                                      >
                                        {p.role === 'moderator'
                                          ? 'Remove moderator role'
                                          : 'Make moderator'}
                                      </button>
                                    )}
                                  {(details.room.role === 'owner' || p.role === 'member') && (
                                    <button
                                      className="danger-text"
                                      disabled={busy}
                                      onClick={() => {
                                        if (
                                          confirm(
                                            `Remove ${p.display_name}? Their old invitations will no longer work.`,
                                          )
                                        )
                                          void command(
                                            {
                                              type: 'member.update',
                                              roomId: selected!,
                                              target: p.id,
                                              action: 'remove',
                                            },
                                            'Member removed.',
                                          );
                                      }}
                                    >
                                      Remove member
                                    </button>
                                  )}
                                </div>
                              </details>
                            )}
                          </div>
                        ))}
                      </div>
                      {details.room.kind !== 'call' &&
                        (manage || details.room.kind === 'party') && (
                          <>
                            <div className="button-row">
                              <button
                                className="secondary"
                                onClick={() => void makeInvite()}
                                disabled={busy}
                              >
                                <Link size={16} /> Create invite link
                              </button>
                            </div>
                            {invite?.roomId === selected && (
                              <div className="invite-result">
                                <label htmlFor="invite-code">
                                  Invitation code · valid for 7 days
                                </label>
                                <div>
                                  <input id="invite-code" readOnly value={invite.code} />
                                  <button
                                    aria-label="Copy invitation link"
                                    onClick={() => void copyInvite()}
                                  >
                                    <Copy size={18} />
                                  </button>
                                </div>
                                <small>
                                  Share this code or copy the link. Treat it as private.
                                </small>
                              </div>
                            )}
                            {state.friends.some(
                              (p) => !details.members.some((m) => m.id === p.id),
                            ) && (
                              <form
                                className="friend-invite"
                                aria-label="Invite a friend"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void command(
                                    {
                                      type: 'room.invite',
                                      roomId: selected!,
                                      target: String(new FormData(e.currentTarget).get('target')),
                                    },
                                    'Invitation sent.',
                                  );
                                }}
                              >
                                <label htmlFor="invite-friend">Invite a friend</label>
                                <div className="input-action">
                                  <select id="invite-friend" name="target" required defaultValue="">
                                    <option value="" disabled>
                                      Choose a friend
                                    </option>
                                    {state.friends
                                      .filter((p) => !details.members.some((m) => m.id === p.id))
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.display_name}
                                        </option>
                                      ))}
                                  </select>
                                  <button disabled={busy}>Invite</button>
                                </div>
                              </form>
                            )}
                          </>
                        )}
                      <details className="room-options">
                        <summary>Room options</summary>
                        {details.invitations.map((i) => (
                          <div className="person-row" key={i.id}>
                            <span>
                              {i.target_id ? 'Friend invitation' : 'Invite link'}{' '}
                              <small>· ends {new Date(i.expires_at).toLocaleDateString()}</small>
                            </span>
                            <button
                              className="subtle compact"
                              disabled={busy}
                              onClick={() =>
                                void command(
                                  { type: 'invite.revoke', invitationId: i.id },
                                  'Invitation revoked.',
                                )
                              }
                            >
                              Revoke
                            </button>
                          </div>
                        ))}
                        <button
                          className="subtle danger-text"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                details.room.role === 'owner' && details.room.kind !== 'party'
                                  ? 'Close this room for everyone? This cannot be undone.'
                                  : 'Leave this community? You’ll need an invitation to return.',
                              )
                            )
                              void command(
                                {
                                  type:
                                    details.room.role === 'owner' && details.room.kind !== 'party' ? 'room.delete' : 'room.leave',
                                  roomId: selected!,
                                },
                                'Room membership updated.',
                              ).then(() => {
                                setSelected(null);
                                if (activeRoom.current === details.room.id) void leaveVoice().catch(fail);
                              });
                          }}
                        >
                          <Trash2 size={15} />
                          {details.room.kind === 'party' ? 'Leave party' : details.room.role === 'owner' ? 'Close room' : 'Leave community'}
                        </button>
                      </details>
                    </div>
                  )}
                </>
              )}
            </div>
            {mode === 'map' && (
              <section className="map-players" aria-label="Players in Map Voice" key="map-voice-participants">
                <h3>Players in voice <span>({voiceRoom?.kind === 'map' ? voice.people.length : 0})</span></h3>
                {voiceRoom?.kind === 'map' && voice.people.length > 0 ? voicePeoplePanel : (
                  <div className="map-players-empty"><Headphones size={24} /><p>Your map’s conversation will appear here.<small>{signedIn ? 'Join Map Voice when your location is confirmed.' : 'Sign in to join players on your map.'}</small></p></div>
                )}
              </section>
            )}
            <div className="panel-footnote">
              <ShieldCheck size={16} />
              {mode === 'guild'
                ? 'Your membership is saved. Come back anytime.'
                : mode === 'party'
                  ? 'Your party stays together, wherever the game takes you.'
                  : mode === 'map'
                    ? 'Map Voice follows your map changes. Party and Guild voice stay with your group.'
                    : 'Your friends stay your friends, whichever character you play.'}
            </div>
          </section>
          <aside className="right-column">
            <section className="panel voice-panel">
              <div className="section-title">
                <h2>
                  <Headphones size={23} /> Voice status
                </h2>
                <button
                  type="button"
                  className="compact secondary"
                  disabled={busy || !config}
                  title={detectionMode === 'browser'
                    ? 'Opens the same native overlay when the Windows companion is running; otherwise uses the browser overlay when supported.'
                    : 'Open the native Maple Voice overlay.'}
                  onClick={() => void run(async () => {
                    // A LAN browser cannot control the host computer's
                    // loopback-only native overlay. Open the local Browser
                    // Mode window directly so HTTP LAN testing still gets an
                    // overlay instead of a misleading native error toast.
                    const loopback = ['127.0.0.1', 'localhost', '::1'].includes(window.location.hostname);
                    if (detectionMode === 'browser' && !loopback) {
                      await browserOverlay.open();
                      return;
                    }
                    try {
                      await openOverlay();
                    } catch (error) {
                      // Browser detection does not need the native companion,
                      // but the exact native overlay is still preferable. Use
                      // Document PiP only when the companion is unavailable.
                      if (detectionMode === 'browser' && browserOverlay.supported) {
                        await browserOverlay.open();
                        return;
                      }
                      throw error;
                    }
                  }, 'Overlay opened.')}
                >
                  <AppWindow size={16} /> Open overlay
                </button>
                <span className={`connection ${voice.status === 'connected' ? 'connected' : ''}`}>
                  <span />
                  {voiceSession.transitioning ? 'Connecting…' : voice.status === 'connected'
                    ? 'Connected'
                    : voice.status === 'connecting'
                      ? 'Connecting…'
                      : voice.status === 'reconnecting'
                        ? 'Reconnecting…'
                        : 'Not connected'}
                </span>
              </div>
              {voiceRoom && <p className="hint" role="status">Active: {voiceRoom.kind === 'call' ? 'Friends call' : voiceRoom.kind === 'map' ? 'Map Voice' : voiceRoom.kind === 'party' ? 'Party Voice' : 'Guild Voice'} · {voiceRoom.name}</p>}
              {voiceSession.waitingForMap && <p className="hint" role="status">Map Voice paused. Waiting for a confirmed map.</p>}
              {voice.status !== 'disconnected' && voiceRoom ? (
                <>
                  <div className="current-room">
                    <AudioLines size={20} />
                    {voiceRoom.name}
                  </div>
                  {(mode !== 'map' || voiceRoom.kind !== 'map') && voicePeoplePanel}
                </>
              ) : (
                <div className="voice-empty">
                  <span className="voice-orbit">
                    <Headphones size={38} strokeWidth={1.4} />
                  </span>
                  <h3>{chosen ? chosen.name : 'A seat is waiting for you.'}</h3>
                  <p>
                    {chosen
                      ? 'Join whenever you’re ready. Your microphone starts muted.'
                      : 'Start a call or choose a room to bring your people a little closer.'}
                  </p>
                </div>
              )}
              <button
                className={voice.status === 'disconnected' ? 'primary join-voice' : 'leave-voice'}
                disabled={busy || !signedIn || !config?.voiceConfigured || (voice.status === 'disconnected' && !voiceSession.transitioning && !ringingCall && (mode === 'map' ? !joinableMapScope : !chosen || (chosen.kind === 'call' && !state?.calls?.some((call) => call.id === chosen.id && call.state === 'accepted'))))}
                onClick={() =>
                  void run(async () => {
                    if (ringingCall || voiceSession.transitioning) await leaveVoice();
                    else if (voice.status === 'disconnected' && mode === 'map') await joinMapVoice();
                    else if (voice.status === 'disconnected' && chosen) await joinVoice(chosen);
                    else await leaveVoice();
                  })
                }
              >
                {voice.status === 'disconnected' && !voiceSession.transitioning && !ringingCall ? (
                  <>
                    <Headphones size={19} /> Join voice
                  </>
                ) : (
                  <>
                    <PhoneOff size={19} /> {ringingCall ? 'Cancel call' : voiceSession.transitioning ? 'Cancel connection' : 'Leave voice'}
                  </>
                )}
              </button>
              {voiceRoom && !voiceSession.transitioning && mode !== 'map' && chosen && chosen.id !== voiceRoom.id && chosen.kind !== 'call' && <button className="primary compact" disabled={busy} onClick={() => void run(() => joinVoice(chosen))}>Join {chosen.kind} voice</button>}
              {voiceRoom && !voiceSession.transitioning && mode === 'map' && voiceRoom.kind !== 'map' && joinableMapScope && <button className="primary compact" disabled={busy} onClick={() => void run(joinMapVoice)}>Join Map Voice</button>}
              <div className="voice-controls">
                <button
                  disabled={voice.status !== 'connected'}
                  className={`audio-toggle ${voice.micMuted ? 'is-muted' : 'is-unmuted'}`}
                  aria-pressed={voice.micMuted}
                  aria-label={voice.micMuted ? 'Unmute mic' : 'Mute mic'}
                  title={voice.micMuted ? 'Click to unmute your microphone' : 'Click to mute your microphone'}
                  onClick={() => void run(() => engine.setMicrophone(voice.micMuted))}
                >
                  {voice.micMuted ? <MicOff size={18} /> : <Mic size={18} />}{' '}
                  {voice.micMuted ? 'Mic muted' : 'Mic unmuted'}
                </button>
                <button
                  disabled={voice.status !== 'connected'}
                  className={`audio-toggle ${voice.deafened ? 'is-muted' : 'is-unmuted'}`}
                  aria-pressed={voice.deafened}
                  aria-label={voice.deafened ? 'Undeafen' : 'Deafen'}
                  title={voice.deafened ? 'Click to turn sound on' : 'Click to mute sound'}
                  onClick={() => engine.setDeafened(!voice.deafened)}
                >
                  {voice.deafened ? <VolumeX size={18} /> : <Headphones size={18} />}{' '}
                  {voice.deafened ? 'Sound muted' : 'Sound unmuted'}
                </button>
              </div>
              {import.meta.env.DEV && voice.status === 'connected' && voiceRoom?.kind === 'map' && (
                <div className="voice-test-control">
                  <button
                    className={testVoiceActive ? 'active' : ''}
                    onClick={() =>
                      void run(async () => {
                        if (testVoiceActive) {
                          await engine.stopTestVoice();
                          setTestVoiceActive(false);
                        } else {
                          await engine.startTestVoice();
                          setTestVoiceActive(true);
                        }
                      })
                    }
                  >
                    <AudioLines size={17} />
                    {testVoiceActive ? 'Stop test voice' : 'Broadcast test voice'}
                  </button>
                  <small>Development-only synthetic speech for this map room.</small>
                </div>
              )}
              <div className="audio-slider">
                <label htmlFor="master-volume">
                  <Volume2 size={16} /> Volume
                </label>
                <input
                  id="master-volume"
                  type="range"
                  min="0"
                  max="100"
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
                <output htmlFor="master-volume">{volume}%</output>
              </div>
              <button
                className="audio-settings"
                aria-expanded={showAudio}
                onClick={() => {
                  setShowAudio((v) => !v);
                  if (!showAudio)
                    void navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(fail);
                }}
              >
                <Settings2 size={15} /> Audio devices
                <ChevronDown size={15} />
              </button>
              {showAudio && (
                <div className="device-settings">
                  <label className="field">
                    Microphone
                    <select
                      onChange={(e) => void run(() => engine.setInput(e.target.value))}
                      disabled={voice.status !== 'connected'}
                    >
                      <option value="default">System default</option>
                      {devices
                        .filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default')
                        .map((d, i) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label || `Microphone ${i + 1}`}
                          </option>
                        ))}
                    </select>
                  </label>
                  {'setSinkId' in HTMLMediaElement.prototype && (
                    <label className="field">
                      Speaker
                      <select
                        onChange={(e) => void run(() => engine.setOutput(e.target.value))}
                        disabled={voice.status !== 'connected'}
                      >
                        <option value="default">System default</option>
                        {devices
                          .filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default')
                          .map((d, i) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || `Speaker ${i + 1}`}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  <p className="hint">
                    Join voice to change devices. Microphone names appear after you grant
                    permission.
                  </p>
                </div>
              )}
            </section>
            {mode === 'map' && (
              <>
                <section className="panel quick-actions-panel" aria-label="Quick actions">
                  <h2>
                    <Plus size={20} /> Quick actions
                  </h2>
                  <div className="quick-actions-grid">
                    <button
                      type="button"
                      className="quick-action"
                      onClick={() => void switchMode('party').then(() => setCreating(true))}
                    >
                      <Users size={20} />
                      <span>Create party</span>
                    </button>
                    <button
                      type="button"
                      className="quick-action"
                      onClick={() => document.getElementById('invitation-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    >
                      <Link size={20} />
                      <span>Party code</span>
                    </button>
                    <button
                      type="button"
                      className="quick-action"
                      onClick={() => void switchMode('friends').then(() => setFriendTab('add'))}
                    >
                      <UserPlus size={20} />
                      <span>Invite friend</span>
                    </button>
                  </div>
                </section>
                <section className="panel info-panel" aria-label="Your game information">
                  <div className="info-panel-heading">
                    <h2>
                      <UserRound size={20} /> Your info
                    </h2>
                  </div>
                  <dl className="info-list">
                    <div>
                      <dt>World</dt>
                      <dd className="info-channel">
                        <span>{mapWorld || 'Not set'}</span>
                        <button type="button" className="compact context-change" aria-label="Change world" onClick={() => {
                          setMapContextEditing(true);
                          document.getElementById('map-context')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}><Pencil size={13} /> Change</button>
                      </dd>
                    </div>
                    <div>
                      <dt>Channel</dt>
                      <dd className="info-channel">
                        <span>{displayMapChannel(mapChannel) || 'Not set'}</span>
                        <button type="button" className="compact context-change" aria-label="Change channel" onClick={() => {
                          setMapContextEditing(true);
                          document.getElementById('map-context')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}><Pencil size={13} /> Change</button>
                      </dd>
                    </div>
                  </dl>
                  <CharacterIdentityPanel identity={state?.characterIdentity} location={mapLocation} world={mapWorld} signedIn={signedIn} confirming={confirmingCharacter} onWorld={setMapWorld} onConfirm={(id) => void confirmCharacter(id)} onRescan={() => detector.current?.rescanCharacter()} />
                </section>
              </>
            )}
            <section className="panel invitation-panel" id="invitation-panel">
              <h2>
                <Link size={20} /> Have an invitation?
              </h2>
              <p>There’s always room for one more.</p>
              <form aria-label="Join with invitation" onSubmit={(e) => void submitJoin(e)}>
                <label htmlFor="join-code">Invitation link or code</label>
                <div className="input-action">
                  <input
                    id="join-code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    placeholder="Paste it here"
                    name="code"
                    required
                    minLength={10}
                    maxLength={250}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                  <button className="secondary" disabled={busy || !signedIn}>
                    Join <ArrowRight size={16} />
                  </button>
                </div>
              </form>
              {!signedIn && <small>Sign in first to accept an invitation.</small>}
            </section>
            {!!state?.calls?.length && <section className="panel incoming" aria-label="Voice calls">
              <h2><Phone size={20} /> Calls</h2>
              {state.calls.slice(0,5).map((call) => <div className="incoming-item" key={call.id}>
                <strong>{call.display_name}</strong><p>{call.state === 'ringing' ? call.caller_id === state.me.id ? 'Calling…' : 'Incoming call' : call.state === 'ended' ? `Call ${call.ended_reason ?? 'ended'}` : 'Call accepted'}</p>
                {call.state === 'ringing' && call.recipient_id === state.me.id && call.invitation_id && <div className="button-row">
                  <button className="primary compact" disabled={busy} onClick={() => void acceptInvitation(call.invitation_id!)}>{voiceRoom ? 'Accept & switch' : 'Accept call'}</button>
                  <button className="subtle compact" disabled={busy} onClick={() => void command({ type: 'room.decline', invitationId: call.invitation_id! })}>Decline call</button>
                </div>}
                {call.state === 'ringing' && call.caller_id === state.me.id && <button className="compact subtle" onClick={() => void run(async () => { if (ringingCall === call.id) await leaveVoice(); else await api('/commands', { type: 'call.end', roomId: call.id }); await refresh(); })}>Cancel call</button>}
                {call.state === 'accepted' && voiceRoom?.id !== call.id && <button className="primary compact" disabled={busy || voiceSession.transitioning} onClick={() => void run(async () => { const detail = await api<RoomDetails>('/rooms/' + call.id); await joinVoice(detail.room); })}>{voiceRoom ? 'Join call & switch' : 'Join accepted call'}</button>}
              </div>)}
            </section>}
            {state && state.invitations.filter((item) => item.kind !== 'call').length > 0 && (
              <section className="panel incoming">
                <h2>
                  <UserPlus size={20} /> You’re invited
                </h2>
                {state.invitations.filter((item) => item.kind !== 'call').map((i) => (
                  <div className="incoming-item" key={i.id}>
                    <strong>{i.name}</strong>
                    <p>From {i.display_name}</p>
                    <div className="button-row">
                      <button
                        className="primary compact"
                        disabled={busy}
                        onClick={() => void acceptInvitation(i.id)}
                      >
                        Accept
                      </button>
                      <button
                        className="subtle compact"
                        disabled={busy}
                        onClick={() => void command({ type: 'room.decline', invitationId: i.id })}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            <div className="gentle-note">
              <Leaf size={19} />
              <p>
                Different maps. Same company.
                <br />
                <span>Your groups work without sharing your game.</span>
              </p>
            </div>
          </aside>
        </div>
      </main>
      <footer>
        <span>
          <Leaf size={14} /> Made for the moments between adventures.
        </span>
        <span>Maple Voice · Independent community companion</span>
      </footer>
    </div>
  );
}
