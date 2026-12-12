import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

export const apiContractVersion = 3;
export function apiBuildId(root = resolve(import.meta.dirname, '..')) {
  const files = readdirSync(resolve(root, 'services/api/src')).filter((name) => name.endsWith('.ts')).map((name) => `services/api/src/${name}`);
  files.push('packages/shared/src/index.ts', 'scripts/api-runtime.mjs');
  const hash = createHash('sha256');
  for (const file of files.sort()) hash.update(file).update(readFileSync(resolve(root, file)));
  return hash.digest('hex').slice(0, 16);
}
export function isProjectApiProcess(process, root) {
  const command = String(process?.CommandLine ?? '').replaceAll('\\', '/').toLowerCase();
  const workspace = root.replaceAll('\\', '/').toLowerCase();
  return Number.isInteger(process?.ProcessId) && process.ProcessId > 0
    && command.includes(workspace + '/')
    && (command.includes('services/api/src/index.ts') || command.includes('services/api/src/index.ts'.replaceAll('/', '\\')))
    && /(?:node|tsx)/i.test(String(process?.ExecutablePath ?? ''));
}
