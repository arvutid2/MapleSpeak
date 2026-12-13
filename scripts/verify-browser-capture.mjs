// Actual Screen Capture API + Worker on replayed lossless real captures.
// This validates browser plumbing, never a claim of live gameplay or new OCR fixtures.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync('.local/browser-poc', { recursive: true });
const b = await chromium.launch({
  headless: false,
  args: [
    '--force-device-scale-factor=1',
    '--auto-select-tab-capture-source-by-title=Maple Voice fixture replay',
    '--allow-http-screen-capture',
    '--enable-usermedia-screen-capturing',
  ],
});
const context = await b.newContext({ viewport: { width: 1366, height: 768 } });
const replay = await context.newPage();
const system = await b.newBrowserCDPSession();
async function usage() {
  const processes = await system.send('SystemInfo.getProcessInfo');
  const ids = processes.processInfo
    .map((p) => Number(p.id))
    .filter((n) => Number.isInteger(n) && n > 0);
  const memory = JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$p=Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue; @{workingSetBytes=($p|Measure-Object -Property WorkingSet64 -Sum).Sum;privateBytes=($p|Measure-Object -Property PrivateMemorySize64 -Sum).Sum}|ConvertTo-Json -Compress`,
      ],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  return {
    ...memory,
    cpuSeconds: processes.processInfo.reduce((sum, p) => sum + p.cpuTime, 0),
    wall: performance.now(),
  };
}
await replay.goto('http://127.0.0.1:5173/browser-detector/NATIVE-LICENSE.txt');
await replay.setContent(
  '<title>Maple Voice fixture replay</title><body style="margin:0;overflow:hidden"><canvas style="display:block" width="1366" height="768"></canvas></body>',
);
await replay.evaluate(() => {
  window.replayFrame = async (file) => {
    const img = new Image();
    img.src = '/@fs/E:/Maplespeak/external/mpl-ocr/fixtures/local/' + file;
    await img.decode();
    document.querySelector('canvas').getContext('2d').drawImage(img, 0, 0);
  };
  let n = 0;
  setInterval(() => {
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.fillStyle = n++ % 2 ? '#0c0' : '#080';
    ctx.fillRect(1360, 0, 6, 6);
  }, 100);
});
await replay.evaluate(() => window.replayFrame('live-1366-20261211-ellinia-2/0001_full.png'));
const page = await context.newPage();
const errors = [],
  sockets = [],
  posts = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('websocket', (s) => sockets.push(s.url()));
page.on('request', (r) => {
  if (r.method() === 'POST') posts.push({ url: r.url(), bytes: r.postDataBuffer()?.length ?? 0 });
});
await page.addInitScript(() => localStorage.setItem('maple-detection-mode', 'browser'));
try {
  await page.goto('http://127.0.0.1:5173');
  await page.getByRole('button', { name: 'Start Game Detection', exact: true }).click();
  const before = await usage();
  const sequence = [];
  for (const [file, map] of [
    ['live-1366-20261211-ellinia-2/0001_full.png', 'Henesys'],
    ['live-text-only-20261212/0001_full.png', 'Excavation Site III'],
    ['live-1366-20261211-ellinia-2/0001_full.png', 'Henesys'],
  ]) {
    const t = Date.now();
    await replay.evaluate((file) => window.replayFrame(file), file);
    await page
      .locator('.detected-location.is-confirmed h3')
      .filter({ hasText: map })
      .waitFor({ timeout: 20000 });
    sequence.push({ map, confirmedAfterMs: Date.now() - t });
  }
  await page.locator('.detection-settings summary').first().click();
  const diagnostics = await page.locator('[aria-label="MapleStory detection"]').innerText();
  let pip = 'unsupported';
  const button = page.getByRole('button', { name: 'Browser overlay', exact: true });
  if (await button.isEnabled()) {
    await button.click();
    await page.waitForFunction(
      () =>
        window.documentPictureInPicture?.window?.document.querySelector(
          '[aria-label="Maple Voice browser overlay"]',
        ),
      { timeout: 5000 },
    );
    pip = await page.evaluate(() => window.documentPictureInPicture.window.document.body.innerText);
    await page.evaluate(() => window.documentPictureInPicture.window.close());
  }
  await page.screenshot({ path: '.local/browser-poc/capture-replay-browser.png', fullPage: true });
  const active = await usage();
  await page.getByRole('button', { name: 'Stop detection', exact: true }).click();
  await page.waitForTimeout(1000);
  const stopped = await usage();
  writeFileSync(
    '.local/browser-poc/capture-replay-result.json',
    JSON.stringify(
      {
        source:
          'Real getDisplayMedia of a browser tab replaying existing real MapleStory frames; not live gameplay.',
        sequence,
        diagnostics,
        errors,
        sockets,
        posts,
        pip,
        resourceSamples: {
          before,
          active,
          stopped,
          note: 'Whole isolated Chromium process tree; working sets can double-count shared pages. Short replay includes startup, fixture animation and PiP. Not a steady-gameplay estimate.',
        },
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ sequence, errors, sockets, posts, pip }));
} catch (error) {
  await page
    .locator('.detection-settings summary')
    .first()
    .click()
    .catch(() => {});
  console.log(await page.locator('[aria-label="MapleStory detection"]').innerText());
  console.log(JSON.stringify({ errors, sockets, posts }));
  await page.screenshot({ path: '.local/browser-poc/capture-replay-failure.png', fullPage: true });
  throw error;
} finally {
  await b.close();
}
