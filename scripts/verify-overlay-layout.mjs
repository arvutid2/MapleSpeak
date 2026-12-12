// Explicit visual fixtures only: these participant names do not join a voice room.
import { execFile } from 'node:child_process';
const readings = await (await fetch('http://127.0.0.1:8765/v1/readings')).json();
const payload = {
  signedIn: false, tab: 'map', mapName: readings.map_name?.value?.name,
  characterName: readings.character_name?.value?.text, mapStatus: 'current',
  world: 'Windia', channel: 'CH 6', micMuted: true, deafened: false,
  voiceStatus: 'disconnected', participants: [], rooms: [], friends: [],
};
const ws = new WebSocket('ws://127.0.0.1:' + (process.env.OVERLAY_TEST_BRIDGE_PORT ?? '18770') + '/v1/overlay');
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, {once:true}); ws.addEventListener('error', reject, {once:true}); });
let current = payload;
function send(value) { current = value; ws.send(JSON.stringify({ type: 'state', payload: value })); }
const update = setInterval(() => send(current), 40);
async function capture(action, path) {
  await new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/overlay-visual-check.ps1', action, path], { windowsHide: true }, (error, stdout) => {
    process.stdout.write(stdout); error ? reject(error) : resolve();
  }));
}
try {
  const participants = [
    { id: 'visual-only-local', name: 'MasterPaint', muted: true },
    { id: 'visual-only-friend', name: 'MapleFriend', speaking: true, volume: 0.65 },
    { id: 'visual-only-archer', name: 'ArcherX', muted: false, volume: 0.3 },
  ];
  send({ ...payload, signedIn: true, meId: 'visual-only-local', voiceStatus: 'connected', voiceRoom: { id: 'visual-test-only', name: 'Layout test', kind: 'map' }, participants });
  await new Promise((resolve) => setTimeout(resolve, 150));
  await capture('expand', '.impeccable/review/overlay-three-people-test.png');
  send({ ...payload, signedIn: true, meId: 'visual-only-local', voiceStatus: 'connected', voiceRoom: { id: 'visual-test-only', name: 'Layout test', kind: 'map' }, participants: [...participants, ...participants.map((p, i) => ({...p, id: p.id + i, name: 'LongPlayerDisplayNameNumber' + i}))] });
  await new Promise((resolve) => setTimeout(resolve, 150));
  await capture('capture', '.impeccable/review/overlay-six-people-test.png');
} finally {
  send(payload);
  await new Promise((resolve) => setTimeout(resolve, 150));
  await capture('collapse', '.impeccable/review/overlay-minimized.png');
  await capture('expand', '.impeccable/review/overlay.png');
  await capture('verify-close-restore', '.impeccable/review/overlay-restored.png');
  clearInterval(update);
  ws.close();
}
console.log('Native renderer: illustrative participants; minus -> compact bar -> plus; X closes; tray callback restores; real map state restored.');
