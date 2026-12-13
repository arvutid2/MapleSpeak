import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { relative } from 'node:path';
import { verifyNativeMapReading } from '../apps/web/src/gameDetection';

const gold: Record<string, [string | null, string, string | null, string]> = {
  'reference-1440-expanded': ['Excavation Site III', 'Victoria Road', 'MasterPaint', 'expanded'],
  'windowed-768': ['Sleepywood', 'Dungeon', 'MasterPaint', 'expanded'],
  'windowed-768-henesys': ['Henesys', 'Victoria Road', 'MasterPaint', 'expanded'],
  '1440-compact-long-title': [
    'Thicket Around the Beach I',
    'Victoria Road',
    'MasterPaint',
    'compact',
  ],
  '1440-compact-shop': ['Perion Department Store', 'Victoria Road', 'MasterPaint', 'compact'],
  '768-text-only-shop': [null, '', null, 'hidden'], // Directory label is wrong: login menu.
  '768-text-only': ['Excavation Site III', 'Victoria Road', 'MasterPaint', 'text_only'],
  '1440-free-market': ['Free Market <7>', 'Hidden Street', 'MasterPaint', 'compact'],
  '1440-subway': ['Line 1 <Area 3>', 'Kerning City Subway', 'MasterPaint', 'expanded'],
  '1440-proudgay': ['Sleepywood', 'Dungeon', 'ProudGay', 'compact'],
  '1440-expanded-free-market': ['Free Market <7>', 'Hidden Street', 'MasterPaint', 'expanded'],
  'heldout-perion-street-corner': [
    'Perion Street Corner',
    'Victoria Road',
    'MasterPaint',
    'expanded',
  ],
  'heldout-shop': ['Perion Department Store', 'Victoria Road', 'MasterPaint', 'compact'],
  'heldout-primeval-forest': ['Primeval Forest I', 'Shallow Passage', 'MasterPaint', 'expanded'],
};
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const rows = ['comparison', 'holdout-comparison'].flatMap((set) =>
  read(`.local/browser-poc/${set}.json`).results.map((r: any) => {
    const [map, region, character, layout] = gold[r.id];
    const nativeMap = r.native?.readings?.find((x: any) => x.roi === 'map_name');
    const nativeCharacter = r.native?.readings?.find((x: any) => x.roi === 'character_name');
    const validation = nativeMap ? verifyNativeMapReading(nativeMap) : null;
    return {
      id: r.id,
      split: set === 'comparison' ? 'development' : 'heldout',
      path: relative(process.cwd(), r.path).replaceAll('\\', '/'),
      sha256: createHash('sha256').update(readFileSync(r.path)).digest('hex'),
      size: [r.width, r.height],
      expected: { map, region, character, layout },
      browser: {
        localized: r.first.localization.localized,
        layout: r.first.localization.layout,
        map: r.first.map,
        region: r.first.region,
        character: r.first.character,
        rawMap: r.first.rawMap,
        rawCharacter: r.first.rawCharacter,
        mapReason: r.first.mapReason,
        characterReason: r.first.characterReason,
        mapRoi: r.first.localization.calibration.rois.map_name,
        characterRoi: r.first.localization.calibration.rois.character_name,
        anchors: r.first.localization.calibration.anchors,
        firstMs: r.first.totalMs,
        ocrMs: r.first.ocrMs,
        warmMs: r.repeat.map((x: any) => x.ms),
        memoryBytes: r.first.memoryBytes,
        deterministicRepeats: r.repeat.every(
          (x: any) =>
            x.map === r.first.map &&
            x.character === r.first.character &&
            x.rawMap === r.first.rawMap &&
            x.rawCharacter === r.first.rawCharacter,
        ),
      },
      native: {
        rawMap: nativeMap?.value ?? null,
        acceptedMap: validation?.candidate ?? null,
        validation: validation?.reason ?? r.nativeError,
        character: nativeCharacter?.value?.text ?? null,
        roiOcrMs: (nativeMap?.ms ?? 0) + (nativeCharacter?.ms ?? 0),
        note: 'Official recognize CLI on the identical frame. ROI OCR only; not live capture/localization/stabilization latency.',
      },
    };
  }),
);
const quantile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
};
function summarize(set: typeof rows) {
  const visible = set.filter((r: any) => r.expected.map !== null);
  return {
    frames: set.length,
    visible: visible.length,
    negativeFrames: set.length - visible.length,
    browserLocalizationCorrect: visible.filter(
      (r: any) => r.browser.localized && r.browser.layout === r.expected.layout,
    ).length,
    browserMapsExact: visible.filter(
      (r: any) =>
        r.browser.map === r.expected.map &&
        r.browser.region.toLowerCase() === r.expected.region.toLowerCase(),
    ).length,
    browserMapsMissed: visible.filter((r: any) => !r.browser.map).length,
    browserMapsIncorrectAccepted: set.filter(
      (r: any) => r.browser.map && r.browser.map !== r.expected.map,
    ).length,
    browserCharactersExact: visible.filter((r: any) => r.browser.character === r.expected.character)
      .length,
    browserCharactersIncorrectAccepted: set.filter(
      (r: any) => r.browser.character && r.browser.character !== r.expected.character,
    ).length,
    nativeMapsExactAfterExistingValidation: visible.filter(
      (r: any) => r.native.acceptedMap === r.expected.map,
    ).length,
    nativeCharactersExact: visible.filter((r: any) => r.native.character === r.expected.character)
      .length,
    deterministicRepeatedFrames: set.filter((r: any) => r.browser.deterministicRepeats).length,
    browserFirstMs: {
      median: quantile(
        visible.map((r: any) => r.browser.firstMs),
        0.5,
      ),
      p95: quantile(
        visible.map((r: any) => r.browser.firstMs),
        0.95,
      ),
      max: Math.max(...visible.map((r: any) => r.browser.firstMs)),
    },
    browserWarmMs: {
      median: quantile(
        visible.flatMap((r: any) => r.browser.warmMs),
        0.5,
      ),
      p95: quantile(
        visible.flatMap((r: any) => r.browser.warmMs),
        0.95,
      ),
    },
  };
}
mkdirSync('tests/fixtures/browser-detector', { recursive: true });
mkdirSync('docs/evidence', { recursive: true });
writeFileSync(
  'tests/fixtures/browser-detector/manifest.json',
  JSON.stringify(
    {
      note: 'Existing real native captures, referenced without duplicating game assets. SHA-256 pins each exact lossless frame; missing assets must fail the optional image benchmark. Directory names are not ground truth. Login negative is not a hidden-in-game positive. Heldout frames were selected after the recognition implementation was frozen.',
      fixtures: rows.map(({ id, split, path, sha256, size, expected }: any) => ({
        id,
        split,
        path,
        sha256,
        size,
        expected,
      })),
    },
    null,
    2,
  ) + '\n',
);
const report = {
  testedAt: new Date().toISOString(),
  nativeCheckpoint: '0c7c80a',
  applicationCheckpoint: '61e4c34',
  boundary:
    'Offline recognition on real saved frames; no live gameplay or Google OAuth claim. Native timing excludes localization and delivery. Three heldout frames are a small challenge set, not statistical accuracy certification.',
  development: summarize(rows.filter((r: any) => r.split === 'development')),
  heldout: summarize(rows.filter((r: any) => r.split === 'heldout')),
  combined: summarize(rows),
  processMetrics: read('.local/browser-poc/browser-process-metrics.json'),
  rows,
};
writeFileSync(
  'docs/evidence/browser-detector-comparison.json',
  JSON.stringify(report, null, 2) + '\n',
);
console.log(
  JSON.stringify(
    { development: report.development, heldout: report.heldout, combined: report.combined },
    null,
    2,
  ),
);
