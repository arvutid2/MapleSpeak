import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWorker } from 'tesseract.js';
import { matchMapName } from '../apps/web/src/mapDictionary';

const root = resolve(process.cwd(), 'tests/fixtures/maple-ocr');
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8')) as { fixtures: Array<{ file: string; kind: 'map' | 'character'; label: string }> };
const worker = await createWorker('eng', 1, { logger: () => undefined });
const results: Array<Record<string, unknown>> = [];

for (const fixture of manifest.fixtures) {
  await worker.setParameters({
    tessedit_pageseg_mode: (fixture.kind === 'map' ? '6' : '7') as unknown as import('tesseract.js').PSM,
    tessedit_char_whitelist: fixture.kind === 'map' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,&()<>-:' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-',
  });
  const result = await worker.recognize(resolve(root, fixture.file));
  const snapped = fixture.kind === 'map' ? matchMapName(result.data.text) : null;
  results.push({ fixture: fixture.file, expected: fixture.label, raw: result.data.text.trim(), confidence: Math.round(result.data.confidence) / 100, snapped: snapped?.name ?? null, similarity: snapped?.similarity ?? null });
}

await worker.terminate();
console.log(JSON.stringify({ source: 'real native MapleStory crops; not mocked OCR', results }, null, 2));
