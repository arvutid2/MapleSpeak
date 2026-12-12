import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');
const url = 'http://127.0.0.1:5173/';
const viteEntry = resolve(root, 'node_modules', 'vite', 'bin', 'vite.js');
let child;
let shuttingDown = false;

async function existingMapleVoiceServer() {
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

if (await existingMapleVoiceServer()) {
  console.log('[web] Maple Voice Vite server already running on http://127.0.0.1:5173; reusing it');
  await waitForShutdown();
  process.exit(0);
}

console.log('[web] starting Vite on http://127.0.0.1:5173');
child = spawn(process.execPath, [viteEntry, '--config', 'apps/web/vite.config.ts'], {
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
