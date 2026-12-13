import { existsSync, statSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const executable = process.env.MAPLE_OCR_OVERLAY_EXE
  ? resolve(process.env.MAPLE_OCR_OVERLAY_EXE)
  : resolve(root, ".local/app-overlay/release/mapleocr-overlay.exe");

function overlayAlreadyRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const output = execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq mapleocr-overlay.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return output.split(/\r?\n/).some((line) => /"mapleocr-overlay\.exe"/i.test(line));
  } catch {
    return false;
  }
}

function overlayStartTimeMs() {
  if (process.platform !== 'win32') return null;
  try {
    // PowerShell returns a locale-independent FILETIME value. This lets the
    // launcher distinguish the current executable from an older overlay that
    // a previous dev session left running.
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name 'mapleocr-overlay' -ErrorAction SilentlyContinue | Select-Object -First 1).StartTime.ToFileTimeUtc()"], { encoding: 'utf8', windowsHide: true }).trim();
    const fileTime = Number(output);
    return Number.isFinite(fileTime) && fileTime > 0 ? fileTime / 10_000 - 11_644_473_600_000 : null;
  } catch {
    return null;
  }
}

function overlayNeedsRestart() {
  if (!overlayAlreadyRunning()) return false;
  const started = overlayStartTimeMs();
  if (started !== null && statSync(executable).mtimeMs > started + 1_000) return true;
  try {
    const activePath = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name 'mapleocr-overlay' -ErrorAction SilentlyContinue | Select-Object -First 1).Path"], { encoding: 'utf8', windowsHide: true }).trim();
    return activePath && resolve(activePath).toLowerCase() !== executable.toLowerCase();
  } catch { return false; }
}

function stopStaleOverlay() {
  try {
    const pids = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Name 'mapleocr-overlay' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ','"], { encoding: 'utf8', windowsHide: true }).trim();
    for (const pid of pids.split(',').map((value) => value.trim()).filter(Boolean)) {
      execFileSync('taskkill.exe', ['/PID', pid, '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }
  } catch {
    // If the process exited between the query and taskkill, spawning the new
    // overlay is still the correct outcome.
  }
}

function waitForShutdown() {
  return new Promise((resolveWait) => {
    const keepAlive = setInterval(() => {}, 60_000);
    const finish = () => { clearInterval(keepAlive); resolveWait(); };
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

function restoreExistingOverlay() {
  try {
    const source = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class MapleOverlayRestore { [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, IntPtr title); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wparam, IntPtr lparam); }'; $window = [MapleOverlayRestore]::FindWindow('MapleVoiceOverlay', [IntPtr]::Zero); if ($window -ne [IntPtr]::Zero) { [MapleOverlayRestore]::PostMessage($window, 32771, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }`;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', source], { windowsHide: true });
  } catch {
    console.error('[overlay] Could not restore the window; click the Maple Voice notification-area icon.');
  }
}

const showOnce = process.argv.includes('--show');
if (showOnce) {
  if (!existsSync(executable)) {
    console.error(`[overlay] executable not found: ${executable}`);
    process.exitCode = 1;
  } else if (overlayAlreadyRunning()) {
    if (overlayNeedsRestart()) {
      stopStaleOverlay();
      const overlay = spawn(executable, [], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, MAPLE_VOICE_OVERLAY_APP_STATE: '1' } });
      await new Promise((resolveStart, reject) => { overlay.once('spawn', resolveStart); overlay.once('error', reject); });
      overlay.unref();
      console.log('[overlay] replaced the old overlay with the app-state view');
    } else {
      restoreExistingOverlay();
      console.log('[overlay] restored the existing overlay');
    }
  } else {
    const overlay = spawn(executable, [], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, MAPLE_VOICE_OVERLAY_APP_STATE: '1' } });
    await new Promise((resolveStart, reject) => { overlay.once('spawn', resolveStart); overlay.once('error', reject); });
    overlay.unref();
    console.log('[overlay] started the overlay');
  }
} else if (!existsSync(executable)) {
  console.error(`[overlay] executable not found: ${executable}`);
  console.error("[overlay] Build it once with: cargo build --release --locked -p mapleocr-overlay --manifest-path external/mpl-ocr/Cargo.toml --target-dir .local/app-overlay");
  process.exitCode = 1;
} else {
  if (overlayAlreadyRunning()) {
    if (overlayNeedsRestart()) {
      console.log('[overlay] existing overlay uses an older binary; restarting it');
      stopStaleOverlay();
    } else {
      restoreExistingOverlay();
      console.log('[overlay] mapleocr-overlay.exe already running; restoring the existing native overlay');
      await waitForShutdown();
      process.exitCode = 0;
    }
  }
  if (!overlayAlreadyRunning()) {
  console.log(`[overlay] starting ${executable}`);
  const child = spawn(executable, process.argv.slice(2), {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, MAPLE_VOICE_OVERLAY_APP_STATE: '1' },
  });
  const stopChild = () => {
    if (!child.killed) child.kill();
  };
  process.once('SIGINT', stopChild);
  process.once('SIGTERM', stopChild);
  child.on("exit", (code, signal) => {
    process.removeListener('SIGINT', stopChild);
    process.removeListener('SIGTERM', stopChild);
    if (signal) console.log(`[overlay] stopped by ${signal}`);
    process.exitCode = code ?? 1;
  });
  child.on("error", (error) => {
    console.error(`[overlay] could not start: ${error.message}`);
    process.exitCode = 1;
  });
  }
}
