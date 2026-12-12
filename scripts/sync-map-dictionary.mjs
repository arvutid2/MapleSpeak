import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const sourcePath = resolve(root, 'apps/web/src/mapDictionary.ts');
const source = readFileSync(sourcePath, 'utf8');

function readArray(constName) {
  const match = source.match(new RegExp(`const\\s+${constName}\\s*=\\s*(\\[[\\s\\S]*?\\])\\s+as\\s+const;`));
  if (!match) throw new Error(`Could not find ${constName} in ${sourcePath}`);
  // Evaluate only the extracted literal. This handles both quote styles and
  // apostrophes in labels such as `Chief's Residence` without adding a parser
  // dependency; the source is our checked-in map dictionary.
  const value = Function(`"use strict"; return (${match[1]});`)();
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new Error(`${constName} is not a string array`);
  return value;
}

const names = [...new Set([
  ...readArray('MAP_NAMES'),
  ...readArray('VERIFIED_NATIVE_MAP_NAMES'),
  ...readArray('VERIFIED_FREE_MARKET_ROOMS'),
])].sort((a, b) => a.localeCompare(b));
const json = `${JSON.stringify(names, null, 2)}\n`;

const repoTarget = resolve(root, 'external/mpl-ocr/crates/mapleocr-overlay/map_names.json');
mkdirSync(dirname(repoTarget), { recursive: true });
writeFileSync(repoTarget, json, 'utf8');

if (process.env.LOCALAPPDATA) {
  const localTarget = resolve(process.env.LOCALAPPDATA, 'mapleocr/map_names.json');
  mkdirSync(dirname(localTarget), { recursive: true });
  writeFileSync(localTarget, json, 'utf8');
}

console.log(`[map-dictionary] synchronized ${names.length} names`);
