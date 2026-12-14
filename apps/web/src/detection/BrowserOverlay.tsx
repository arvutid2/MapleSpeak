import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Headphones, MapPinned, Mic, MicOff, Users, VolumeX } from 'lucide-react';
import type { MapLocation, Person, VoiceRoom } from '@maple-voice/shared';
import type { VoiceSnapshot } from '@maple-voice/voice-engine';
import { MapleLeaf } from '../MapleLeaf';
import type { MapPresentation } from './mapPresentation';
type PiP = { requestWindow: (options: { width: number; height: number }) => Promise<Window> };
const api = () => (window as Window & { documentPictureInPicture?: PiP }).documentPictureInPicture;
/** A second view of the same application state; never creates audio/capture. */
export function useBrowserOverlay() {
  const [target, setTarget] = useState<Window | null>(null);
  const copyStyles = (child: Window) => {
    child.document.title = 'Maple Voice';
    for (const sheet of document.styleSheets) {
      try {
        const style = child.document.createElement('style');
        style.textContent = Array.from(sheet.cssRules, (r) => r.cssText).join('\n');
        child.document.head.append(style);
      } catch {
        /* Optional inaccessible styles do not block controls. */
      }
    }
    child.document.body.style.cssText =
      'margin:0;padding:0;min-width:0;background:#d9eafa;overflow:auto;';
  };
  useEffect(
    () => () => {
      target?.close();
    },
    [target],
  );
  return {
    supported: !!api(),
    // LAN HTTP is not a secure context in Chrome/Edge, so Document PiP can be
    // absent even though a normal popup is still a valid browser overlay.
    popupSupported: true,
    open: async () => {
      if (target && !target.closed) {
        target.focus();
        return;
      }
      const pip = api();
      // Prefer Document PiP where available. On a LAN HTTP origin it is
      // usually unavailable because the origin is not a secure context; open
      // a regular same-origin popup instead. This call is made directly from
      // the user's button click, so popup blockers can still distinguish it
      // from an unsolicited window.
      const child = pip
        ? await pip.requestWindow({ width: 480, height: 330 })
        : window.open(
            '',
            'maple-voice-browser-overlay',
            'popup=yes,width=480,height=330,resizable=yes,scrollbars=yes',
          );
      if (!child)
        throw Error(
          'The browser blocked the overlay window. Allow popups for this Maple Voice address and try again.',
        );
      copyStyles(child);
      child.addEventListener('pagehide', () => setTarget(null), { once: true });
      setTarget(child);
    },
    render: (children: ReactNode) =>
      target && !target.closed ? createPortal(children, target.document.body) : null,
  };
}

type BrowserOverlayContentProps = {
  location: MapLocation;
  presentation: MapPresentation;
  world: string;
  channel: string;
  signedIn: boolean;
  activeCharacter: string | null;
  voice: VoiceSnapshot;
  voiceRoom: VoiceRoom | null;
  friends?: Person[];
  rooms?: VoiceRoom[];
  tab?: 'map' | 'friends' | 'party' | 'guild';
  onTab?: (tab: 'map' | 'friends' | 'party' | 'guild') => void;
  onToggleMic: () => void;
  onToggleDeafen: () => void;
  onJoinMap: () => void;
  onLeave: () => void;
  joinable: boolean;
  joining: boolean;
};

/**
 * Browser mode uses the same compact information hierarchy as the native
 * overlay: Maple Voice header, location card, four mode tabs, participant
 * list, and voice controls. It is rendered in Document PiP, but shares the
 * page's VoiceEngine and detection state; it never creates another capture.
 */
export function BrowserOverlayContent({
  location,
  presentation,
  world,
  channel,
  signedIn,
  activeCharacter,
  voice,
  voiceRoom,
  friends = [],
  rooms = [],
  tab = 'map',
  onTab,
  onToggleMic,
  onToggleDeafen,
  onJoinMap,
  onLeave,
  joinable,
  joining,
}: BrowserOverlayContentProps) {
  const mapVisible = Boolean(presentation.name);
  const mapTitle = presentation.title;
  const mapSubtitle = [presentation.region, world.trim(), channel.trim() ? `CH ${channel.replace(/^CH\s*/i, '')}` : '']
    .filter(Boolean)
    .join(' · ');
  const statusLabel = joining ? 'Joining…' : voice.status === 'connected'
    ? 'Connected'
    : voice.status === 'connecting'
      ? 'Connecting…'
      : voice.status === 'reconnecting'
        ? 'Reconnecting…'
        : 'Not connected';
  const activeTab = onTab ? tab : 'map';
  const nonMapRows = activeTab === 'friends'
    ? friends.slice(0, 6).map((person) => ({ id: person.id, name: person.characters[0] || person.display_name, detail: person.online ? 'Online' : 'Offline' }))
    : rooms.filter((room) => room.kind === activeTab).slice(0, 6).map((room) => ({ id: room.id, name: room.name, detail: `${room.member_count} member${room.member_count === 1 ? '' : 's'}` }));
  const participantRows = voice.people.slice(0, 6);
  const roomTitle = voiceRoom && voiceRoom.kind !== 'map'
    ? `${voiceRoom.kind === 'call' ? 'Friends call' : `${voiceRoom.kind[0].toUpperCase()}${voiceRoom.kind.slice(1)} voice`} · ${voiceRoom.name}`
    : null;

  return (
    <section className="browser-overlay-shell" aria-label="Maple Voice browser overlay">
      <header className="browser-overlay-header">
        <span className="browser-overlay-brand"><MapleLeaf size={29} /><strong>Maple Voice</strong></span>
        <span className={`browser-overlay-connection ${voice.status === 'connected' ? 'is-connected' : ''}`}><span />{statusLabel}</span>
      </header>
      <section className="browser-overlay-location">
        <MapPinned size={30} />
        <div>
          <strong>{roomTitle ?? mapTitle}</strong>
          <span>{roomTitle ? `${statusLabel} · ${voice.people.length} online` : mapSubtitle || 'Connect your game to begin'}</span>
        </div>
        <span className={`browser-overlay-map-state ${mapVisible ? 'is-visible' : ''}`}>{presentation.label}</span>
      </section>
      <div className="browser-overlay-tabs" role="tablist" aria-label="Voice mode">
        {(['map', 'friends', 'party', 'guild'] as const).map((id) => (
          <button key={id} type="button" className={activeTab === id ? 'is-active' : ''} onClick={() => onTab?.(id)}>
            {id[0].toUpperCase() + id.slice(1)}
            {id === 'map' && voiceRoom?.kind === 'map' && voice.people.length > 0 ? ` (${voice.people.length})` : ''}
          </button>
        ))}
      </div>
      <section className="browser-overlay-body">
        {activeTab === 'map' ? (
          voice.status !== 'disconnected' && voiceRoom ? (
            participantRows.length > 0 ? participantRows.map((person) => (
              <div className={`browser-overlay-person ${person.speaking ? 'is-speaking' : ''}`} key={person.id}>
                <span className="browser-overlay-presence" />
                <strong>{person.name}{person.id === voice.people[0]?.id ? ' (you)' : ''}</strong>
                <span className="browser-overlay-person-state">{person.muted ? <MicOff size={16} /> : <Mic size={16} />}</span>
              </div>
            )) : <p className="browser-overlay-empty">Connecting to your voice room…</p>
          ) : (
            <>
              {activeCharacter && <div className="browser-overlay-person browser-overlay-local-person">
                <span className="browser-overlay-presence" />
                <strong>{activeCharacter}</strong>
                <button type="button" className="browser-overlay-join" disabled={!signedIn || !joinable || joining} aria-busy={joining} onClick={onJoinMap}>{joining ? 'Joining…' : 'Join voice'}</button>
              </div>}
              <div className="browser-overlay-empty"><Users size={24} /><span>{signedIn ? 'Join Map Voice to talk here.' : 'Sign in on Maple Voice to join the conversation.'}</span></div>
              {!activeCharacter && <button type="button" className="browser-overlay-join" disabled={!signedIn || !joinable || joining} aria-busy={joining} onClick={onJoinMap}>{joining ? 'Joining…' : 'Join voice'}</button>}
            </>
          )
        ) : nonMapRows.length > 0 ? nonMapRows.map((row) => (
          <div className="browser-overlay-person" key={row.id}><span className="browser-overlay-presence" /><strong>{row.name}</strong><span className="browser-overlay-person-state">{row.detail}</span></div>
        )) : <p className="browser-overlay-empty">Your {activeTab} rooms will appear here.</p>}
      </section>
      <footer className="browser-overlay-controls">
        <button type="button" className={`audio-toggle ${voice.micMuted ? 'is-muted' : 'is-unmuted'}`} aria-label={voice.micMuted ? 'Unmute mic' : 'Mute mic'} disabled={voice.status !== 'connected'} onClick={onToggleMic}>{voice.micMuted ? <MicOff size={17} /> : <Mic size={17} />}{voice.micMuted ? 'Mic muted' : 'Mic unmuted'}</button>
        <button type="button" className={`audio-toggle ${voice.deafened ? 'is-muted' : 'is-unmuted'}`} aria-label={voice.deafened ? 'Undeafen' : 'Deafen'} disabled={voice.status !== 'connected'} onClick={onToggleDeafen}>{voice.deafened ? <VolumeX size={17} /> : <Headphones size={17} />}{voice.deafened ? 'Sound muted' : 'Sound unmuted'}</button>
        {voiceRoom ? <button type="button" className="browser-overlay-leave" onClick={onLeave}>Leave voice</button> : <span className="browser-overlay-hint">Map updates continue in the background</span>}
      </footer>
    </section>
  );
}
