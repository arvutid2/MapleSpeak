import { RotateCw, Check } from 'lucide-react';
import { activeVoiceCharacter, type CharacterIdentity, type MapLocation } from '@maple-voice/shared';

export function CharacterIdentityPanel({ identity, location, world, signedIn, confirming, onConfirm, onRescan, onWorld }: {
  identity?: CharacterIdentity; location: MapLocation; world: string; signedIn: boolean; confirming: boolean;
  onConfirm: (id: string) => void; onRescan: () => void; onWorld: (world: string) => void;
}) {
  const detected = activeVoiceCharacter(location);
  const pending = identity?.pending;
  const canConfirm = !!pending && detected?.name === pending.name && world === pending.world;
  return <section className="character-identity" aria-label="Active character">
    <div className="section-title"><h3>Active character</h3><button type="button" className="compact subtle" onClick={onRescan}><RotateCw size={14} /> Rescan character</button></div>
    <p><strong>{identity?.active?.name ?? detected?.name ?? 'No current character'}</strong>{identity?.active ? ` · ${identity.active.world}` : world ? ` · ${world}` : ''}</p>
    {!world && <label className="field">Character World<select value="" onChange={(event) => onWorld(event.target.value)}><option value="" disabled>Select World</option><option>Windia</option><option>Zenith</option></select></label>}
    {identity?.active && identity.detection !== 'current' && <p className="hint" role="status">{location.detectionProvider === 'browser' ? 'Browser OCR has not verified a fresh name yet.' : identity.detection === 'pending' ? 'Live character detection is checking a reading.' : 'Live character detection is unavailable.'} Showing the last associated character from this session.</p>}
    {pending && <div role="status"><p>Detected: <strong>{pending.name}</strong> · {pending.world}</p><button className="primary compact" type="button" disabled={!canConfirm || confirming} onClick={() => onConfirm(pending.observationId)}><Check size={15} /> Confirm character</button></div>}
    {(!identity?.active && !pending) && <p className="hint">{!signedIn ? 'Sign in to save this character. Local OCR works without login.' : detected ? world ? 'Checking the detected character…' : 'Choose your World to associate this character.' : 'Connect MapleStory and wait for a stable HUD name.'}</p>}
    {(pending?.conflict || identity?.active?.conflict) && <p className="hint" role="status">Another Maple Voice account has associated this name and World. Associations do not prove exclusive ownership; blocks still identify the account.</p>}
    {pending && <p className="hint">Confirm only if this is your current character. This records an OCR association, not Nexon identity verification.</p>}
  </section>;
}
