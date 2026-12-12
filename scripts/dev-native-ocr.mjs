import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');
const executable = process.env.MAPLE_OCR_EXE || resolve(root, 'external', 'mpl-ocr', 'target', 'release', 'mapleocr.exe');
const url = 'http://127.0.0.1:8765/v1/status';
const args = ['serve', 'map_name', 'character_name', '--title', 'MapleStory', '--allow-origin', 'http://127.0.0.1:5173'];

let child;
let shuttingDown = false;

async function helperAlreadyRunning() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(700) });
    return response.ok;
  } catch {
    return false;
  }
}

function helperStartTimeMs() {
  if (process.platform !== 'win32') return null;
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name 'mapleocr' -ErrorAction SilentlyContinue | Select-Object -First 1).StartTime.ToFileTimeUtc()"], { encoding: 'utf8', windowsHide: true }).trim();
    const fileTime = Number(output);
    return Number.isFinite(fileTime) && fileTime > 0 ? fileTime / 10_000 - 11_644_473_600_000 : null;
  } catch {
    return null;
  }
}

function stopStaleHelper() {
  try {
    const pids = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name 'mapleocr' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ','"], { encoding: 'utf8', windowsHide: true }).trim();
    for (const pid of pids.split(',').map((value) => value.trim()).filter(Boolean)) {
      execFileSync('taskkill.exe', ['/PID', pid, '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }
  } catch {
    // The helper may have exited between the query and taskkill.
  }
}

function stop() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child && !child.killed) child.kill('SIGINT');
}

function waitForShutdown() {
  return new Promise((resolveWait) => {
    // Keep an active timer while another helper owns the port. Node 22 exits
    // with code 13 for a never-settling top-level await with no event-loop
    // handles, which made `concurrently -k` tear down the whole dev stack.
    const keepAlive = setInterval(() => {}, 60_000);
    const finish = () => {
      clearInterval(keepAlive);
      stop();
      resolveWait();
    };
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

if (!existsSync(executable)) {
  console.warn(`[ocr] mapleocr.exe not found at ${executable}`);
  console.warn('[ocr] API and web continue; Maple Voice will keep manual controls available.');
  await new Promise(() => {});
}

if (await helperAlreadyRunning()) {
  const binaryMtime = statSync(executable).mtimeMs;
  const processStart = helperStartTimeMs();
  if (processStart !== null && binaryMtime > processStart + 1_000) {
    console.log('[ocr] existing mapleocr helper uses an older binary; restarting it');
    stopStaleHelper();
  } else {
    console.log('[ocr] mapleocr helper already running on 127.0.0.1:8765');
    await waitForShutdown();
    process.exit(0);
  }
}

console.log(`[ocr] starting ${executable}`);
child = spawn(executable, args, { cwd: root, stdio: 'inherit', windowsHide: true });
child.on('exit', (code, signal) => {
  if (!shuttingDown) console.warn(`[ocr] mapleocr exited (${signal || code}); manual controls remain available.`);
  process.exitCode = 0;
});

while (!shuttingDown) await delay(1000);
