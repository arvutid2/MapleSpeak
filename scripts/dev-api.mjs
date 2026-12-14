import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apiBuildId, apiContractVersion, isProjectApiProcess } from './api-runtime.mjs';
import { preferredLanIPv4 } from './dev-network.mjs';

const root = resolve(import.meta.dirname, '..');
if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));
const lanMode = process.argv.includes('--lan') || process.env.MAPLE_LAN === '1';
const lanAddress = lanMode ? preferredLanIPv4() : null;
if (lanMode) {
  process.env.MAPLE_LAN = '1';
  if (lanAddress) process.env.MAPLE_LAN_IP = lanAddress;
  if (lanAddress) process.env.MAPLE_LAN_ORIGIN = `http://${lanAddress}:5173`;
}
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API PORT.');
const url = `http://127.0.0.1:${port}/api/health`;
let child;
let stopping = false;
async function health() {
  try { const response = await fetch(url, { signal: AbortSignal.timeout(700) }); return response.ok ? response.json() : null; }
  catch { return null; }
}
const current = (value) => value?.service === 'maple-voice-api' && value.contractVersion === apiContractVersion && value.buildId === apiBuildId(root);
function existingOwner() {
  if (process.platform !== 'win32') return null;
  const source = `$connection = Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -First 1; if ($connection) { Get-CimInstance Win32_Process -Filter ('ProcessId=' + $connection.OwningProcess) | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress }; exit 0`;
  const result = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', source], { encoding: 'utf8', windowsHide: true }).trim();
  return result ? JSON.parse(result) : null;
}
async function hold() {
  // An active event-loop handle prevents Node's unsettled top-level-await exit.
  await new Promise((done) => {
    const timer = setInterval(() => {}, 60_000);
    const finish = () => { stopping = true; clearInterval(timer); done(); };
    process.once('SIGINT', finish); process.once('SIGTERM', finish);
  });
}
function stop() { stopping = true; if (child && !child.killed) child.kill('SIGTERM'); }
process.once('SIGINT', stop); process.once('SIGTERM', stop);

const existing = await health();
if (current(existing) && !lanMode) {
  console.log(`[api] current Maple Voice API already running on ${port}; reusing ${existing.buildId}`);
  await hold();
} else {
  const owner = existingOwner();
  if (owner) {
    if (!isProjectApiProcess(owner, root)) throw new Error(`Port ${port} belongs to another process; it was left running. Close it or choose another API port.`);
    console.log(`[api] restarting outdated Maple Voice API (PID ${owner.ProcessId})`);
    execFileSync('taskkill.exe', ['/PID', String(owner.ProcessId), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    // A previous tsx watcher can restart its own child. Reuse it if it becomes
    // current; never race it by starting a second listener on the same port.
    for (let attempt = 0; attempt < 12; attempt++) {
      await delay(250);
      if (current(await health())) break;
      if (!existingOwner()) break;
    }
  }
  if (current(await health()) && !lanMode) {
    console.log('[api] existing watcher restarted the current API; reusing it');
    await hold();
  } else {
    if (existingOwner()) throw new Error(`Port ${port} is still occupied; Maple Voice did not start a duplicate API.`);
    const entry = resolve(root, 'node_modules/tsx/dist/cli.mjs');
    console.log(`[api] starting current API with file watching on ${port}`);
    child = spawn(process.execPath, [entry, 'watch', '--env-file-if-exists=.env', 'services/api/src/index.ts'], { cwd: root, windowsHide: true, stdio: 'inherit' });
    child.once('error', (error) => { console.error(`[api] ${error.message}`); process.exitCode = 1; });
    child.once('exit', (code) => { process.exitCode = stopping ? 0 : (code ?? 1); });
    while (!stopping && child.exitCode === null) await delay(500);
    stop();
  }
}
