import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preferredLanIPv4 } from './dev-network.mjs';

const root = resolve(import.meta.dirname, '..');
const lanMode = process.argv.includes('--lan') || process.env.MAPLE_LAN === '1';
const lanAddress = lanMode ? preferredLanIPv4() : null;
if (lanMode) {
  process.env.MAPLE_LAN = '1';
  if (lanAddress) process.env.MAPLE_LAN_IP = lanAddress;
  if (process.env.MAPLE_LAN_DIAGNOSTICS === '1') {
    process.env.VITE_MAPLE_LAN_DIAGNOSTICS = '1';
    if (lanAddress) process.env.VITE_MAPLE_LAN_IP = lanAddress;
  }
}
const localUrl = 'http://127.0.0.1:5173/';
const lanUrl = lanAddress ? `http://${lanAddress}:5173/` : null;
const viteEntry = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js');
let child;
let shuttingDown = false;

async function existingMapleVoiceServer(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(700) });
    if (!response.ok) return false;
    const html = await response.text();
    return html.includes('<title>Maple Voice') && html.includes('/src/main.tsx');
  } catch {
    return false;
  }
}

function stop() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child && !child.killed) child.kill('SIGTERM');
}

function waitForShutdown() {
  return new Promise((resolveWait) => {
    const keepAlive = setInterval(() => {}, 60_000);
    const finish = () => {
      clearInterval(keepAlive);
      resolveWait();
    };
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

const localExisting = await existingMapleVoiceServer(localUrl);
const lanExisting = lanMode && lanUrl ? await existingMapleVoiceServer(lanUrl) : localExisting;
if (lanMode && localExisting && !lanExisting) {
  throw new Error(
    'A loopback-only Vite server is already using port 5173. Stop the existing dev server, then run npm run dev:lan again.',
  );
}
if (lanMode && process.env.MAPLE_LAN_DIAGNOSTICS === '1' && lanExisting) {
  throw new Error(
    'A Vite server is already using the LAN port without a fresh diagnostics configuration. Stop the existing Maple Voice dev process, then run npm run dev:lan:diagnostics again.',
  );
}
if (lanExisting) {
  console.log(
    `[web] Maple Voice Vite server already running on ${lanMode ? lanUrl : localUrl}; reusing it`,
  );
  await waitForShutdown();
  process.exit(0);
}

console.log(
  lanMode
    ? `[web] starting Vite on 0.0.0.0:5173 (LAN: ${lanUrl ?? 'no private IPv4 address found'})`
    : '[web] starting Vite on http://127.0.0.1:5173',
);
const viteArgs = [viteEntry, '--config', 'apps/web/vite.config.ts'];
if (lanMode) viteArgs.push('--host', '0.0.0.0');
child = spawn(process.execPath, viteArgs, {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});

child.once('error', (error) => {
  console.error(`[web] could not start Vite: ${error.message}`);
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  if (!shuttingDown && code !== 0) console.error(`[web] Vite exited (${signal || code})`);
  process.exitCode = shuttingDown ? 0 : (code ?? 1);
});

while (!shuttingDown && child.exitCode === null) await delay(1000);
stop();
