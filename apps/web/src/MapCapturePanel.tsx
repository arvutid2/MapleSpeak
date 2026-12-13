import { FormEvent, useEffect, useState } from 'react';
import { Check, CheckCircle2, ChevronDown, Globe2, MapPinned, MonitorUp, Pencil, Settings2, Signal, Square, Users } from 'lucide-react';
import type { MapLocation, OcrBox } from '@maple-voice/shared';
import { displayMapChannel, MAPLE_WORLDS, MAPLE_CHANNELS } from './mapVoice';
import type { MapPresentation } from './detection/mapPresentation';
import { BrowserFailureSamplesPanel } from './detection/BrowserFailureSamplesPanel';

type Props = {
  signedIn: boolean;
  location: MapLocation;
  presentation: MapPresentation;
  world: string;
  channel: string;
  autoJoin: boolean;
  transitionTone: boolean;
  onWorld: (value: string) => void;
  onChannel: (value: string) => void;
  onAutoJoin: (value: boolean) => void;
  onTransitionTone: (value: boolean) => void;
  onStart: () => void;
  onStop: () => void;
  onManual: (map: string) => void;
  editingContext?: boolean;
  onEditingContextChange?: (editing: boolean) => void;
  onlineCount?: number;
  provider?: 'native' | 'browser';
  onProvider?: (provider:'native'|'browser')=>void;
  onFailureCapture?: (enabled:boolean)=>void;
  onCaptureDiagnostic?: ()=>void;
};

export function MapCapturePanel({
  signedIn, location, presentation, world, channel, autoJoin, transitionTone,
  onWorld, onChannel, onAutoJoin, onTransitionTone, onStart, onStop, onManual,
  editingContext, onEditingContextChange, onlineCount = 0,provider='native',onProvider,onFailureCapture,onCaptureDiagnostic,
}: Props) {
  const [map, setMap] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [localEditing, setLocalEditing] = useState(!world.trim() && !channel.trim());
  const editing = editingContext ?? localEditing;
  const setEditing = onEditingContextChange ?? setLocalEditing;
  const [draftWorld, setDraftWorld] = useState(world);
  const [draftChannel, setDraftChannel] = useState(channel);
  useEffect(() => {
    if (editing) { setDraftWorld(world); setDraftChannel(channel); }
  }, [editing, world, channel]);
  const { active, confirmed, unavailable: mapUnavailable, name, title, label: status } = presentation;
  const visibleMap = Boolean(name);
  const subtitle = [presentation.region, world.trim(), displayMapChannel(channel)].filter(Boolean).join(' · ');
  function applyContext(event: FormEvent) {
    event.preventDefault();
    onWorld(draftWorld.trim()); onChannel(draftChannel.trim()); setEditing(false);
  }
  function submitManual(event: FormEvent) {
    event.preventDefault(); onManual(map); setShowManual(false);
  }
  return (
    <section className="map-detection" aria-label="MapleStory detection">
      <section className={'map-scope ' + (editing ? 'editing' : '')} id="map-context" aria-label="World and Channel">
        {editing ? (
          <form onSubmit={applyContext}>
            <div className="scope-title"><Globe2 size={19} /><h3>Select your World and Channel</h3></div>
            <div className="scope-fields">
              <label className="field">World
                <select required value={draftWorld} onChange={(e) => setDraftWorld(e.target.value)}>
                  <option value="" disabled>Select world</option>
                  {MAPLE_WORLDS.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <label className="field">Channel
                <select required value={draftChannel} onChange={(e) => setDraftChannel(e.target.value)}>
                  <option value="" disabled>Select channel</option>
                  {MAPLE_CHANNELS.map((number) => <option key={number} value={number}>CH {number}</option>)}
                </select>
              </label>
              <button className="primary"><Check size={18} /> Apply</button>
            </div>
            <p className="scope-help">Choose your current world and channel. Map Voice connects players with the same location.</p>
          </form>
        ) : (
          <div className="scope-current">
            <span><Globe2 size={18} /> <span>World <strong>{world.trim() || 'Not set'}</strong></span></span>
            <span><Signal size={18} /> <span>Channel <strong>{displayMapChannel(channel) || 'Not set'}</strong></span></span>
            <button type="button" className="compact context-change" onClick={() => setEditing(true)}><Pencil size={14} /> Change</button>
          </div>
        )}
      </section>
      <section className={'detected-location ' + (visibleMap ? 'has-location ' : '') + (confirmed ? 'is-confirmed ' : '') + (mapUnavailable ? 'is-unavailable' : '')} aria-live={mapUnavailable ? 'polite' : undefined}>
        <div className="location-symbol"><MapPinned size={32} strokeWidth={1.7} /></div>
        <div className="location-copy">
          <span className="location-status">{confirmed ? <CheckCircle2 size={17} /> : <span className="state-dot" />} {status}</span>
          <h3>{title}</h3>
          <p>{visibleMap ? subtitle : 'Your map name will appear automatically.'}</p>
          {presentation.detail && <small>{presentation.detail}</small>}
        </div>
        {confirmed && <span className="location-online"><Users size={17} /> {onlineCount} online</span>}
      </section>
      <div className="game-connection-row">
        <button className={active ? 'compact secondary' : 'compact primary'} onClick={active ? onStop : onStart}>
          {active ? <Square size={14} /> : <MonitorUp size={17} />} {active ? 'Stop detection' : provider==='browser'?'Start Game Detection':'Connect MapleStory'}
        </button>
        {signedIn ? <label className="toggle"><input type="checkbox" checked={autoJoin} onChange={(e) => onAutoJoin(e.target.checked)} /> Follow map changes while in Map Voice</label> :
          <small>Local detection works without signing in.</small>}
      </div>
      {(location.nativeError || location.error) && <p className="detection-error" role="status">{location.nativeError || location.error}</p>}
      <details className="detection-settings">
        <summary><Settings2 size={15} /> Detection settings <ChevronDown size={14} /></summary>
        <p className="hint">Only the game window is read locally. Your screen is never streamed.</p>
        {onProvider&&<label className="field">Detection mode<select value={provider} onChange={(e)=>onProvider(e.target.value as 'native'|'browser')}><option value="native">Native Detection · Windows companion</option><option value="browser">Browser Detection · experimental, no installation</option></select></label>}
        <label className="toggle"><input type="checkbox" checked={transitionTone} onChange={(e) => onTransitionTone(e.target.checked)} /> Test tone on map changes</label>
        <button className="link-button" type="button" onClick={() => setShowManual(!showManual)}>{showManual ? 'Hide manual input' : 'Enter a map manually'}</button>
        {showManual && <form onSubmit={submitManual} className="capture-manual-form">
          <label className="field">Map name<input required minLength={2} maxLength={48} value={map} onChange={(e) => setMap(e.target.value)} placeholder="Henesys" /></label>
          <button className="secondary compact"><Check size={16} /> Confirm</button>
        </form>}
        <OcrDiagnosticsPanel location={location} />
        {provider==='browser'&&onFailureCapture&&onCaptureDiagnostic&&<BrowserFailureSamplesPanel active={location.captureConnection==='connected'} onEnabled={onFailureCapture} onCapture={onCaptureDiagnostic}/>}
      </details>
    </section>
  );
}

function OcrDiagnosticsPanel({ location }: { location: MapLocation }) {
  const diagnostics = location.diagnostics;
  if (!diagnostics && !location.rawText && !location.nativeConnection && !location.ocrProvider)
    return null;
  const failureLabels = ['capture', 'region', 'ocr', 'validation', 'stability'] as const;
  const providerLabel =
    location.ocrProvider === 'native'
      ? 'Native'
      : location.ocrProvider === 'browser'
        ? 'Browser'
        : 'None';
  const nativeStatusLabel =
    location.nativeConnection === 'connected'
      ? 'Connected'
      : location.nativeConnection === 'connecting'
        ? 'Connecting'
        : location.nativeConnection === 'disconnected'
          ? 'Disconnected'
          : 'Unavailable';
  return (
    <details className="capture-debug capture-diagnostics">
      <summary>Developer OCR diagnostics</summary>
      {diagnostics && (
        <>
          <div className="diagnostic-meta">
            <span>Active OCR provider: {providerLabel}</span>
            <span>Native helper: {nativeStatusLabel}</span>
            <span>Captured {new Date(diagnostics.capturedAt).toLocaleTimeString()}</span>
            <span>
              Native source {diagnostics.frameWidth}×{diagnostics.frameHeight}px
            </span>
            <span>
              Anchor scale {diagnostics.scale ? diagnostics.scale.toFixed(2) : 'not found'}
            </span>
            {diagnostics.minimapLayout && <span>Minimap {diagnostics.minimapLayout}</span>}
            <span>
              Anchor {diagnostics.minimapAnchorVerified ? 'verified' : 'lost/unverified'}
              {diagnostics.minimapAnchorScore === null ||
              diagnostics.minimapAnchorScore === undefined
                ? ''
                : ` · ${diagnostics.minimapAnchorScore.toFixed(3)}`}
            </span>
            <span>Search candidates {diagnostics.minimapSearchCandidates ?? 0}</span>
            {diagnostics.minimapMapRoi && (
              <span>
                Map ROI {diagnostics.minimapMapRoi.x},{diagnostics.minimapMapRoi.y}{' '}
                {diagnostics.minimapMapRoi.width}×{diagnostics.minimapMapRoi.height}
              </span>
            )}
            {diagnostics.minimapPanel && (
              <span>
                Panel {diagnostics.minimapPanel.x},{diagnostics.minimapPanel.y}{' '}
                {diagnostics.minimapPanel.width}×{diagnostics.minimapPanel.height}
              </span>
            )}
            {diagnostics.minimapSearchMs !== undefined && (
              <span>Search {diagnostics.minimapSearchMs.toFixed(1)} ms</span>
            )}
            {diagnostics.minimapLastSearchAt !== null &&
              diagnostics.minimapLastSearchAt !== undefined && (
                <span>Last search tick {diagnostics.minimapLastSearchAt}</span>
              )}
            <span className={`diagnostic-failure ${diagnostics.failureClass}`}>
              {diagnostics.failureClass}
            </span>
          </div>
          <p className="diagnostic-coordinate-note">
            All boxes and saved crops use source-frame pixels from{' '}
            <code>video.videoWidth × video.videoHeight</code>; the preview is percentage-scaled only
            for display.
          </p>
          <div className="diagnostic-failures">
            {failureLabels.map((failure) => (
              <span key={failure} className={diagnostics.failureClass === failure ? 'active' : ''}>
                {failure}
              </span>
            ))}
          </div>
          {diagnostics.fullFrame && (
            <div className="diagnostic-frame">
              <img src={diagnostics.fullFrame} alt="Full captured MapleStory frame" />
              {diagnostics.minimapCandidates?.map((candidate) => (
                <DiagnosticBox
                  key={candidate.name}
                  box={candidate.box}
                  label={`${candidate.name}${candidate.score === null ? '' : ` · ${candidate.score.toFixed(3)}`}`}
                  color={candidate.accepted ? 'map' : 'badge'}
                  frameWidth={diagnostics.frameWidth}
                  frameHeight={diagnostics.frameHeight}
                />
              ))}
              <DiagnosticBox
                box={diagnostics.mapAnchor}
                label="minimap anchor"
                color="map"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.minimapAnchor}
                label="native minimap anchor"
                color="map"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.minimapPanel}
                label="native minimap panel"
                color="frame"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.minimapMapRoi}
                label="native map ROI"
                color="crop"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.mapFrame}
                label="minimap frame"
                color="frame"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.characterAnchor}
                label="HUD anchor"
                color="character"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.characterBadge}
                label="LV badge"
                color="badge"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.hudBox}
                label="bottom HUD"
                color="hud"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.mapCrop}
                label="map OCR crop"
                color="crop"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
              <DiagnosticBox
                box={diagnostics.characterCrop}
                label="character OCR crop"
                color="crop"
                frameWidth={diagnostics.frameWidth}
                frameHeight={diagnostics.frameHeight}
              />
            </div>
          )}
          <div className="diagnostic-crops">
            <DiagnosticCrop
              title="Exact native map crop"
              image={diagnostics.mapCropImage}
              fileName="map-crop-native.png"
            />
            <DiagnosticCrop
              title="Exact native character crop"
              image={diagnostics.characterCropImage}
              fileName="character-crop-native.png"
            />
          </div>
          <div className="diagnostic-text-grid">
            <div>
              <strong>
                {providerLabel === 'Native' ? 'Raw native map reading' : 'Raw map OCR'}
              </strong>
              <pre>{diagnostics.rawMapText || '—'}</pre>
              <small>Accepted map: {location.mapName ?? '—'}</small>
              <small>Normalized: {diagnostics.normalizedMapText || '—'}</small>
              {providerLabel === 'Native' && (
                <>
                  <small>Dictionary validation: {diagnostics.mapValidation || '—'}</small>
                  <small>
                    Native metadata: {diagnostics.nativeMapValue || '—'} · frame{' '}
                    {diagnostics.nativeMapFrameId ?? '—'} · captured{' '}
                    {diagnostics.nativeMapCapturedAt ?? '—'}
                  </small>
                  <small>
                    Stage timing: OCR {diagnostics.nativeReadingMs?.toFixed(2) ?? '—'} ms ·
                    capture→publish {diagnostics.nativeCaptureToPublishMs?.toFixed(2) ?? '—'} ms ·
                    frontend confirmation{' '}
                    {diagnostics.mapConfirmationLatencyMs === null ||
                    diagnostics.mapConfirmationLatencyMs === undefined
                      ? '—'
                      : `${diagnostics.mapConfirmationLatencyMs.toFixed(0)} ms`}{' '}
                    ({diagnostics.mapObservationCount ?? 0} observation
                    {diagnostics.mapObservationCount === 1 ? '' : 's'})
                  </small>
                </>
              )}
              <small>
                {providerLabel === 'Native' ? 'Native confidence' : 'Confidence'}:{' '}
                {diagnostics.mapConfidence === null
                  ? '—'
                  : `${Math.round(diagnostics.mapConfidence * 100)}%`}{' '}
                · {location.mapState ?? 'unavailable'}
              </small>
            </div>
            <div>
              <strong>
                {providerLabel === 'Native' ? 'Raw native character reading' : 'Raw character OCR'}
              </strong>
              <pre>{diagnostics.rawCharacterText || '—'}</pre>
              <small>Accepted character: {location.characterName ?? 'Manual / unconfirmed'}</small>
              <small>Normalized: {diagnostics.normalizedCharacterText || '—'}</small>
              <small>
                Confidence:{' '}
                {diagnostics.characterConfidence === null
                  ? '—'
                  : `${Math.round(diagnostics.characterConfidence * 100)}%`}{' '}
                · {location.characterState ?? 'unavailable'}
              </small>
            </div>
          </div>
          {location.nativeError && (
            <p className="diagnostic-reasons">Connection error: {location.nativeError}</p>
          )}
          {diagnostics.minimapCandidates?.some((candidate) => candidate.rejection) && (
            <ul className="diagnostic-reasons">
              {diagnostics.minimapCandidates
                .filter((candidate) => candidate.rejection)
                .map((candidate) => (
                  <li key={`${candidate.name}-candidate`}>
                    {candidate.name}: {candidate.rejection}
                  </li>
                ))}
            </ul>
          )}
          {diagnostics.minimapRejections && diagnostics.minimapRejections.length > 0 && (
            <ul className="diagnostic-reasons">
              {diagnostics.minimapRejections.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          <div className="diagnostic-stability">
            <strong>Stability:</strong> {diagnostics.stability}
          </div>
          <ul className="diagnostic-reasons">
            {diagnostics.reasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>{reason}</li>
            ))}
          </ul>
        </>
      )}
      {!diagnostics && (
        <>
          <div className="diagnostic-meta">
            <span>Active OCR provider: {providerLabel}</span>
            <span>Native helper: {nativeStatusLabel}</span>
          </div>
          {location.nativeError && (
            <p className="diagnostic-reasons">Connection error: {location.nativeError}</p>
          )}
          <pre>{location.rawText ?? 'No native reading yet.'}</pre>
        </>
      )}
    </details>
  );
}

function DiagnosticCrop({
  title,
  image,
  fileName,
}: {
  title: string;
  image?: string;
  fileName: string;
}) {
  return (
    <div className="diagnostic-crop">
      <strong>{title}</strong>
      {image ? (
        <>
          <img src={image} alt={title} />
          <a className="diagnostic-save" href={image} download={fileName}>
            Save exact native PNG
          </a>
        </>
      ) : (
        <span>Not captured</span>
      )}
    </div>
  );
}

function DiagnosticBox({
  box,
  label,
  color,
  frameWidth,
  frameHeight,
}: {
  box?: OcrBox;
  label: string;
  color: string;
  frameWidth: number;
  frameHeight: number;
}) {
  if (!box) return null;
  return (
    <span
      className={`diagnostic-box ${color}`}
      title={label}
      style={{
        left: `${(box.x / frameWidth) * 100}%`,
        top: `${(box.y / frameHeight) * 100}%`,
        width: `${(box.width / frameWidth) * 100}%`,
        height: `${(box.height / frameHeight) * 100}%`,
      }}
    />
  );
}

