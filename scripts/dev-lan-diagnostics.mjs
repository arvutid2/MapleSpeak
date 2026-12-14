import { spawn } from 'node:child_process';

const command = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'npm';
const args = process.platform === 'win32' ? ['/d', '/s', '/c', 'npm run dev:lan'] : ['run', 'dev:lan'];
const child = spawn(command, args, {
  cwd: process.cwd(),
  env: { ...process.env, MAPLE_LAN_DIAGNOSTICS: '1' },
  stdio: 'inherit',
});
child.once('error', (error) => {
  console.error(`[lan-diagnostics] ${error.message}`);
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
process.once('SIGINT', () => child.kill('SIGINT'));
process.once('SIGTERM', () => child.kill('SIGTERM'));
