// Real Chromium without Playwright's focus emulation: visibility must be hidden.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const out = '.local/background-capture';
const appUrl = process.env.BACKGROUND_APP_URL ?? 'http://127.0.0.1:5173/';
const testVoice = process.env.BACKGROUND_TEST_VOICE === '1';
mkdirSync(out, { recursive: true });
const proc = spawn(chromium.executablePath(), [
  '--remote-debugging-port=19229', '--user-data-dir=E:/Maplespeak/.local/background-capture/chrome-profile',
  '--no-first-run', '--no-default-browser-check', '--enable-usermedia-screen-capturing',
  '--auto-select-desktop-capture-source=MapleStory', '--auto-select-window-capture-source-by-title=MapleStory',
  '--allow-http-screen-capture', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ws;
try {
  let version;
  for (let n = 0; n < 80; n++) {
    try { version = await (await fetch('http://127.0.0.1:19229/json/version')).json(); break; } catch { await delay(100); }
  }
  if (!version) throw Error('Test Chromium did not start');
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
  const pending = new Map(); let id = 0;
  ws.addEventListener('message', ({ data }) => {
    const r = JSON.parse(String(data));
    if (!r.id) return;
    const p = pending.get(r.id); pending.delete(r.id);
    if (r.error) p?.reject(Error(JSON.stringify(r.error))); else p?.resolve(r.result);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
  const target = await send('Target.createTarget', { url: appUrl });
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
    if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  for (let n = 0; n < 100; n++) {
    if (await evaluate(`location.hostname === '127.0.0.1' && !!document.querySelector('#root')`)) break;
    await delay(100);
  }
  // Fixture sign-in is restricted to the test-only API; never production Auth.
  if (testVoice) {
    assert.ok(appUrl.includes(':5174'), 'Voice fixture authentication requires the test frontend');
    const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {}, created_at: new Date().toISOString() };
    const token = [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600, role: 'authenticated', aud: 'authenticated' })).toString('base64url'), 'fixture-signature'].join('.');
    const session = { access_token: token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_at: Math.floor(Date.now()/1000)+3600, user };
    await evaluate(`localStorage.setItem('sb-127-auth-token',${JSON.stringify(JSON.stringify(session))}); localStorage.setItem('maple-map-world','Windia');localStorage.setItem('maple-map-channel','37');`);
  }
  await evaluate(`localStorage.setItem('maple-detection-mode','browser'); location.reload();`);
  for (let n = 0; n < 100; n++) {
    if (await evaluate(`!![...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Start Game Detection')`)) break;
    await delay(100);
  }
  await evaluate(`window.backgroundProbe=[]; const OriginalWorker=window.Worker;
    window.Worker=class extends OriginalWorker {constructor(url,options){super(url,options);this.addEventListener('message',({data})=>{
      if(data.type==='reading') window.backgroundProbe.push({at:Date.now(),frame:data.frameId,map:data.result.map,name:data.result.character});
    });}};
    ${process.env.BACKGROUND_FORCE_FALLBACK === '1' ? 'window.MediaStreamTrackProcessor=undefined;' : ''}
    [...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Start Game Detection').click();`);
  for (let n = 0; n < 150; n++) {
    if (await evaluate(`!!document.querySelector('.detected-location.is-confirmed')`)) break;
    await delay(100);
  }
  if (testVoice) {
    await evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Join voice' && !x.disabled).click();`);
    for (let n = 0; n < 100; n++) {
      if (await evaluate(`!!document.querySelector('.voice-panel .connection.connected')`)) break;
      await delay(100);
    }
  }
  const sample = () => evaluate(`({at:Date.now(),visibility:document.visibilityState,readings:window.backgroundProbe.length,
    last:window.backgroundProbe.at(-1),card:document.querySelector('.detected-location').innerText,
    voice:document.querySelector('.voice-panel .connection')?.textContent.trim()})`);
  const before = await sample();
  assert.ok(before.readings >= 2, 'Actual capture must confirm before hiding');
  if (testVoice) assert.equal(before.voice, 'Connected');
  const other = await send('Target.createTarget', { url: 'about:blank' });
  await send('Target.activateTarget', { targetId: other.targetId });
  await delay(500);
  assert.equal((await sample()).visibility, 'hidden', 'Source tab must actually be hidden');
  const samples = [];
  for (let n = 0; n < 4; n++) { await delay(5000); samples.push(await sample()); }
  const report = { source: 'Actual MapleStory getDisplayMedia; Chromium without focus emulation; 20 seconds hidden', before, samples };
  writeFileSync(`${out}/${process.env.BACKGROUND_REPORT ?? 'result'}.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  if (process.env.BACKGROUND_FORCE_FALLBACK !== '1') assert.ok(samples.at(-1).readings > before.readings + 10, 'Capture worker must keep producing fresh observations');
  for (const s of samples) { assert.equal(s.visibility, 'hidden'); assert.ok(!s.card.includes('unavailable')); }
  if (testVoice) for (const s of samples) assert.equal(s.voice, 'Connected');
} finally { ws?.close(); proc.kill(); }
