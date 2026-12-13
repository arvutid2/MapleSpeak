// Explicit local integration check: actual game capture, actual production
// Worker, website and native presentation bridge. No OCR results are mocked.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const out = '.local/overlay-sync';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  headless: false,
  args: ['--enable-usermedia-screen-capturing', '--auto-select-desktop-capture-source=MapleStory',
    '--auto-select-window-capture-source-by-title=MapleStory', '--allow-http-screen-capture'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  localStorage.setItem('maple-detection-mode', 'browser');
  localStorage.setItem('maple-map-world', 'Windia');
  localStorage.setItem('maple-map-channel', '37');
  window.syncProbe = { readings: [], applied: [], sockets: [], sends: [], updates: [] };
  const RealSocket = window.WebSocket;
  window.WebSocket = class extends RealSocket {
    constructor(url, protocols) {
      super(url, protocols);
      window.syncProbe.sockets.push(String(url));
      if (String(url).includes(':8770/')) this.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'state_applied') window.syncProbe.applied.push({ at: Date.now(), ...message.payload });
      });
    }
    send(data) {
      if (this.url.includes(':8770/')) window.syncProbe.sends.push({ at: Date.now(), ...JSON.parse(data) });
      super.send(data);
    }
  };
  const RealWorker = window.Worker;
  window.Worker = class extends RealWorker {
    constructor(url, options) {
      super(url, options);
      this.addEventListener('message', ({ data }) => {
        if (data.type === 'reading') window.syncProbe.readings.push({ at: Date.now(), frame: data.frameId,
          capturedAt: data.capturedAt, map: data.result.map, character: data.result.character,
          hash: data.result.mapHash, ms: data.result.totalMs });
      });
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(() => {
      const title = document.querySelector('.detected-location h3')?.textContent;
      const previous = window.syncProbe.updates.at(-1);
      if (title && title !== previous?.title) window.syncProbe.updates.push({ at: Date.now(), title });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
});
try {
  await page.goto('http://127.0.0.1:5173/');
  const started = Date.now();
  await page.getByRole('button', { name: 'Start Game Detection', exact: true }).click();
  await page.locator('.detected-location.is-confirmed h3').waitFor({ timeout: 20000 });
  const browserMs = Date.now() - started;
  const map = await page.locator('.detected-location h3').innerText();
  await page.waitForFunction((name) => window.syncProbe.applied.some((s) => s.mapName === name), map);
  await page.waitForTimeout(3000);
  const browserResult = await page.evaluate(() => window.syncProbe);
  assert.equal(browserResult.sockets.filter((s) => s.includes(':8765/')).length, 0, 'Browser must not use native readings');
  assert.equal(browserResult.sockets.filter((s) => s.includes(':8770/')).length, 1, 'Keep a single bridge socket across readings');
  assert.equal(browserResult.applied.at(-1).mapName, map);
  assert.equal(browserResult.applied.at(-1).characterName, browserResult.readings.at(-1).character);
  assert.equal(browserResult.updates.filter((x) => x.title === map).length, 1, 'No detecting flashes after initial confirmation');
  writeFileSync(`${out}/browser-result.json`, JSON.stringify({ browserMs, map, probe: browserResult }, null, 2));
  console.log(JSON.stringify({ stage: 'browser', browserMs, map, bridgeSockets: browserResult.sockets.length }));
  await page.screenshot({ path: `${out}/browser-website.png`, fullPage: true });
  await page.getByRole('button', { name: 'Open overlay', exact: true }).click();
  await page.getByText('Overlay opened.', { exact: true }).waitFor();
  execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/overlay-visual-check.ps1', '-Action', 'capture-window', '-Output', `${out}/browser-overlay.png`], { windowsHide: true });
  await page.locator('.detection-settings summary').first().click();
  const nativeStarted = Date.now();
  await page.evaluate((at) => { window.nativeSwitchAt = at; }, nativeStarted);
  await page.locator('.detection-settings select').first().selectOption('native');
  await page.waitForFunction((name) => window.syncProbe.sends.some((s) => s.at > window.nativeSwitchAt && s.payload.detectionProvider === 'native' && s.payload.mapName === name), map, { timeout: 10000 });
  await page.locator('.detected-location.is-confirmed h3').waitFor({ timeout: 10000 });
  const nativeMap = await page.locator('.detected-location h3').innerText();
  const native = await (await page.request.get('http://127.0.0.1:8765/v1/readings')).json();
  assert.equal(nativeMap, native.map_name.value.name);
  const nativeMs = Date.now() - nativeStarted;
  await page.screenshot({ path: `${out}/native-website.png`, fullPage: true });
  const report = { source: 'Actual live MapleStory window and app-state overlay; no substituted OCR',
    browserFirstDisplayMs: browserMs, nativeFirstDisplayMs: nativeMs, browserMap: map, nativeMap,
    browser: browserResult, afterSwitch: await page.evaluate(() => window.syncProbe) };
  writeFileSync(`${out}/result.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ browserMs, nativeMs, map, nativeMap, readings: browserResult.readings.length,
    bridgeSockets: browserResult.sockets.filter((s) => s.includes(':8770/')).length,
    applied: browserResult.applied.at(-1), updates: browserResult.updates }));
  await page.getByRole('button', { name: 'Stop detection', exact: true }).click();
} finally { await browser.close(); }
