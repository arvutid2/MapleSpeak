import { test, expect, chromium, type Page } from '@playwright/test';
import { accounts } from '../support/database.js';
import { writeFileSync } from 'node:fs';
const token = (name: 'alice' | 'bob') =>
  [
    Buffer.from('{}').toString('base64url'),
    Buffer.from(
      JSON.stringify({
        sub: accounts[name],
        exp: Math.floor(Date.now() / 1000) + 3600,
        role: 'authenticated',
        aud: 'authenticated',
      }),
    ).toString('base64url'),
    'fixture-signature',
  ].join('.');
test('real browser capture replay → account association → real LiveKit; stopping detection leaves Party connected', async () => {
  test.skip(
    process.env.TEST_LIVEKIT !== '1' || process.env.TEST_BROWSER_CAPTURE !== '1',
    'Requires local LiveKit and desktop screen capture.',
  );
  test.setTimeout(80000);
  const browser = await chromium.launch({
    headless: false,
    args: [
      '--force-device-scale-factor=1',
      '--auto-select-tab-capture-source-by-title=Maple Voice fixture replay',
      '--allow-http-screen-capture',
      '--enable-usermedia-screen-capturing',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const a = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      permissions: ['microphone'],
    }),
    b = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      permissions: ['microphone'],
    });
  try {
    for (const [context, name, mode] of [
      [a, 'alice', 'browser'],
      [b, 'bob', 'native'],
    ] as const) {
      await context.addInitScript(
        ({ name, id, token, mode }) => {
          localStorage.setItem(
            'sb-127-auth-token',
            JSON.stringify({
              access_token: token,
              refresh_token: 'fixture-refresh',
              token_type: 'bearer',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: {
                id,
                aud: 'authenticated',
                role: 'authenticated',
                app_metadata: { provider: 'google' },
                user_metadata: { full_name: 'Private fixture user' },
                created_at: new Date().toISOString(),
              },
            }),
          );
          localStorage.setItem('maple-detection-mode', mode);
          localStorage.setItem('maple-map-world', 'Windia');
          localStorage.setItem('maple-map-channel', '5');
        },
        { name, id: accounts[name], token: token(name), mode },
      );
      await context.routeWebSocket(/127\.0\.0\.1:8770/, (r) => r.close());
    }
    // Remote peer has controlled protocol readings. Only Alice's browser below
    // performs OCR on actual captured/replayed pixels; no live game is claimed.
    await a.addInitScript(() => {
      const original = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = async (options) => {
        const stream = await original(options);
        (window as any).debugCaptureStream = stream;
        return stream;
      };
    });
    await b.routeWebSocket(/127\.0\.0\.1:8765\/v1\/stream/, (route) => {
      route.send(
        JSON.stringify({ type: 'hello', protocol: 1, rois: ['map_name', 'character_name'] }),
      );
      route.onMessage(() => {});
      let frame = 0;
      const timer = setInterval(() => {
        frame++;
        route.send(
          JSON.stringify({
            type: 'reading',
            snapshot: false,
            reading: {
              roi: 'map_name',
              value: { type: 'map', region: 'Victoria Road', name: 'Henesys' },
              confidence: 0.5,
              engine: 'cache',
              frame_id: frame,
              captured_at: frame * 10000,
              published_at: frame * 10000,
              ms: 0,
            },
          }),
        );
      }, 120);
      route.onClose(() => clearInterval(timer));
    });
    const replay = await a.newPage();
    await replay.goto('http://127.0.0.1:5174/browser-detector/NATIVE-LICENSE.txt');
    await replay.setContent(
      '<title>Maple Voice fixture replay</title><body style="margin:0;overflow:hidden"><canvas style="display:block" width="1366" height="768"></canvas></body>',
    );
    await replay.evaluate(async () => {
      const image = new Image();
      image.src =
        '/@fs/E:/Maplespeak/external/mpl-ocr/fixtures/local/live-1366-20261211-ellinia-2/0001_full.png';
      await image.decode();
      const ctx = document.querySelector('canvas')!.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      let n = 0;
      setInterval(() => {
        ctx.fillStyle = n++ % 2 ? '#080' : '#0c0';
        ctx.fillRect(1360, 0, 6, 6);
      }, 100);
    });
    const ap = await a.newPage(),
      bp = await b.newPage();
    const sockets: string[] = [],
      postBodies: string[] = [];
    ap.on('websocket', (s) => sockets.push(s.url()));
    ap.on('request', (r) => {
      if (r.method() === 'POST') postBodies.push(r.postData() ?? '');
    });
    await ap.goto('http://127.0.0.1:5174');
    await ap.getByRole('button', { name: 'Start Game Detection', exact: true }).click();
    await expect(ap.locator('.detected-location h3'))
      .toHaveText('Henesys', { timeout: 15000 })
      .catch(async (error) => {
        await ap.locator('.detection-settings summary').first().click();
        await ap.getByText('Developer OCR diagnostics', { exact: true }).click();
        console.log(await ap.locator('[aria-label="MapleStory detection"]').innerText());
        console.log(
          await ap.evaluate(() => {
            const s = (window as any).debugCaptureStream;
            return {
              tracks: s?.getTracks().map((t: any) => t.getSettings()),
              dpr: devicePixelRatio,
            };
          }),
        );
        throw error;
      });
    const identity = ap.getByRole('region', { name: 'Active character', exact: true });
    await expect(identity)
      .toContainText('Detected: MasterPaint')
      .catch(async (error) => {
        await ap.locator('.detection-settings summary').first().click();
        await ap.getByText('Developer OCR diagnostics', { exact: true }).click();
        console.log(await ap.locator('[aria-label="MapleStory detection"]').innerText());
        console.log(postBodies);
        const data = await ap.evaluate(async () => {
          const v = document.createElement('video');
          v.muted = true;
          v.srcObject = (window as any).debugCaptureStream;
          await v.play();
          const c = document.createElement('canvas');
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          c.getContext('2d')!.drawImage(v, 0, 0);
          v.pause();
          return c.toDataURL();
        });
        writeFileSync(
          'artifacts/browser-capture-actual-frame.png',
          Buffer.from(data.split(',')[1], 'base64'),
        );
        throw error;
      });
    await identity.getByRole('button', { name: 'Confirm character', exact: true }).click();
    await expect(ap.locator('.account-button')).toContainText('MasterPaint');
    await bp.goto('http://127.0.0.1:5174');
    await bp.getByRole('button', { name: 'Connect MapleStory', exact: true }).click();
    await expect(bp.locator('.detected-location h3')).toHaveText('Henesys');
    for (const p of [ap, bp]) {
      await p.getByRole('button', { name: 'Join voice', exact: true }).click();
      await expect(p.getByText('Connected', { exact: true })).toBeVisible();
    }
    await expect(
      bp.locator('.voice-people .person-row').filter({ hasText: 'MasterPaint' }),
    ).toHaveCount(1);
    await ap.getByRole('button', { name: 'Broadcast test voice', exact: true }).click();
    await expect.poll(() => bp.locator('audio[data-voice-audio]').count()).toBe(1);
    await expect
      .poll(() =>
        bp
          .locator('audio[data-voice-audio]')
          .evaluate(
            (e) => !(e as HTMLMediaElement).paused && (e as HTMLMediaElement).currentTime > 0,
          ),
      )
      .toBe(true);
    expect(sockets.some((url) => /127\.0\.0\.1:(8765|8770)/.test(url))).toBe(false);
    expect(
      postBodies.some(
        (body) => body.includes('base64') || body.includes('pixels') || body.length > 2000,
      ),
    ).toBe(false);
    // Real captured pixels drive Map Voice A → B → A, including expanded ↔
    // text-only geometry. Bob remains in A, so participant separation is real.
    for (const [file, map, peerCount] of [
      ['live-text-only-20261212/0001_full.png', 'Excavation Site III', 0],
      ['live-1366-20261211-ellinia-2/0001_full.png', 'Henesys', 1],
    ] as const) {
      await replay.evaluate(async (file) => {
        const image = new Image();
        image.src = '/@fs/E:/Maplespeak/external/mpl-ocr/fixtures/local/' + file;
        await image.decode();
        document.querySelector('canvas')!.getContext('2d')!.drawImage(image, 0, 0);
      }, file);
      await expect(ap.locator('.detected-location h3')).toHaveText(map, { timeout: 10000 });
      await expect(
        bp.locator('.voice-people .person-row').filter({ hasText: 'MasterPaint' }),
      ).toHaveCount(peerCount, { timeout: 10000 });
    }
    await ap.screenshot({ path: 'artifacts/browser-capture-map-voice.png', fullPage: true });
    const api = async (p: Page, name: 'alice' | 'bob', body: unknown) => {
      const r = await p.request.post('http://127.0.0.1:3002/api/commands', {
        headers: { Authorization: 'Bearer ' + token(name) },
        data: body,
      });
      expect(r.ok(), await r.text()).toBe(true);
      return r.json();
    };
    const room = (
      await api(ap, 'alice', { type: 'room.create', kind: 'party', name: 'Browser integration' })
    ).roomId;
    const code = (await api(ap, 'alice', { type: 'room.invite', roomId: room })).code;
    await api(bp, 'bob', { type: 'room.join', code });
    for (const p of [ap, bp]) {
      await p.getByRole('button', { name: 'Party', exact: true }).click();
      await p.getByRole('button', { name: /Browser integration/ }).click();
      await p.getByRole('button', { name: 'Join party voice', exact: true }).click();
      await expect(p.getByRole('status').filter({ hasText: 'Active: Party Voice' })).toHaveCount(1);
    }
    await ap.getByRole('button', { name: 'Map Voice', exact: true }).click();
    await ap.getByRole('button', { name: 'Stop detection', exact: true }).click();
    await expect(ap.getByRole('status').filter({ hasText: 'Active: Party Voice' })).toHaveCount(1);
    await expect(ap.getByText('Connected', { exact: true })).toBeVisible();
    await ap.screenshot({ path: 'artifacts/browser-capture-livekit.png', fullPage: true });
  } finally {
    await browser.close();
  }
});
