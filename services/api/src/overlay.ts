import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

export async function openNativeOverlay() {
  if (process.platform !== 'win32' || process.env.NODE_ENV === 'production')
    throw new AppError(503, 'Open Maple Voice on your Windows computer to use its overlay.');
  try {
    // Fixed workspace launcher only. No path, program or shell text is accepted
    // from the request; --show exits after restoring/starting the desktop UI.
    await promisify(execFile)(process.execPath, [resolve('scripts/run-native-overlay.mjs'), '--show'], { cwd: process.cwd(), windowsHide: true, timeout: 8000 });
  } catch {
    throw new AppError(503, 'Could not open the overlay. Start Maple Voice with npm run dev and try again.');
  }
}
