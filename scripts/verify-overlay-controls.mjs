// Explicit visual states, not a real sign-in or a claim of live participants.
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync('.local/overlay-controls', { recursive: true });
execFileSync(process.execPath, ['scripts/run-native-overlay.mjs', '--show'], { windowsHide: true });
const socket = new WebSocket('ws://127.0.0.1:8770/v1/overlay');
await new Promise((ok, no) => { socket.addEventListener('open', ok); socket.addEventListener('error', no); });
const base = { signedIn: true, meId: 'visual-fixture', tab: 'map', mapName: 'Excavation Site II', mapTitle: 'Excavation Site II', mapRegion: 'Victoria Road', mapStatus: 'current', characterName: 'MasterPaint', characterDetection: 'current', detectionConnected: true, world: 'Windia', channel: 'CH 37', rooms: [], friends: [], calls: [], voiceJoinable: true };
try {
  for (const [name, state] of [
    ['join', { voiceStatus: 'disconnected', micMuted: true, deafened: false }],
    ['joining', { voiceStatus: 'connecting', voiceTransitioning: true, micMuted: true, deafened: false }],
    ['muted', { voiceStatus: 'connected', micMuted: true, deafened: false, voiceRoom: { id: 'visual', name: 'Visual fixture', kind: 'map' }, participants: [{ id: 'visual-fixture', name: 'MasterPaint', muted: true }] }],
    ['unmuted', { voiceStatus: 'connected', micMuted: false, deafened: true, voiceRoom: { id: 'visual', name: 'Visual fixture', kind: 'map' }, participants: [{ id: 'visual-fixture', name: 'MasterPaint', muted: false }] }],
  ]) {
    const applied = new Promise((ok) => socket.addEventListener('message', ({ data }) => { if (JSON.parse(data).type === 'state_applied') ok(); }, { once: true }));
    socket.send(JSON.stringify({ type: 'state', payload: { ...base, voiceTransitioning: false, ...state } }));
    await applied;
    execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'capture-window', '-Output', `.local/overlay-controls/${name}.png`], { windowsHide: true });
  }
  console.log('Captured four illustrative native-control states; no voice session was created.');
} finally { socket.close(); }
