import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
mkdirSync('.local/browser-poc', { recursive: true });
const nativePixels = process.env.LIVE_CAPTURE_NATIVE_PIXELS === '1';
const out =
  process.env.LIVE_CAPTURE_OUT ??
  (nativePixels
    ? '.local/browser-poc/live-20261213-browser-native-pixels'
    : '.local/browser-poc/live-20261213-browser');
mkdirSync(out, { recursive: true });
const count = Number(
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '@(Get-Process -Name MapleStory -ErrorAction SilentlyContinue).Count',
    ],
    { encoding: 'utf8', windowsHide: true },
  ).trim(),
);
if (!count) {
  const result = {
    status: 'blocked',
    reason:
      'No MapleStory process is running. Live game capture and transitions cannot be verified; saved-frame replay is separate.',
  };
  writeFileSync('.local/browser-poc/live-result.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  process.exit(2);
}
const browser = await chromium.launch({
  headless: false,
  args: [
    '--enable-usermedia-screen-capturing',
    '--auto-select-desktop-capture-source=MapleStory',
    '--auto-select-window-capture-source-by-title=MapleStory',
    '--allow-http-screen-capture',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [],
  requests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => {
  if (request.method() === 'POST')
    requests.push({ url: request.url(), bytes: request.postDataBuffer()?.length ?? 0 });
});
await page.addInitScript(
  ({ nativePixels }) => {
    localStorage.setItem('maple-detection-mode', 'browser');
    // Observe the actual production capture and Worker; never substitute pixels
    // or OCR output. All exported images come from an explicit debug invocation.
    const capture = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (options) => {
      const stream = await capture(options);
      const track = stream.getVideoTracks()[0];
      let capabilities = track.getCapabilities();
      window.captureProbe = {
        before: track.getSettings(),
        capabilities,
        constraints: track.getConstraints(),
      };
      if (nativePixels) {
        const probe = document.createElement('video');
        probe.muted = true;
        probe.srcObject = stream;
        await probe.play();
        capabilities = track.getCapabilities();
        window.captureProbe.firstFrame = {
          width: probe.videoWidth,
          height: probe.videoHeight,
          capabilities,
        };
        probe.pause();
        probe.srcObject = null;
      }
      if (nativePixels && capabilities.width?.max && capabilities.height?.max) {
        try {
          await track.applyConstraints({
            width: { ideal: capabilities.width.max },
            height: { ideal: capabilities.height.max },
            resizeMode: 'none',
            frameRate: { ideal: 10, max: 15 },
          });
        } catch (error) {
          window.captureProbe.error = error.message;
        }
      }
      window.captureProbe.after = track.getSettings();
      window.debugLiveStream = stream;
      return stream;
    };
    window.liveReadings = [];
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(url, options) {
        super(url, options);
        this.addEventListener('message', ({ data }) => {
          if (data.type !== 'reading') return;
          window.liveReadings.push({
            frameId: data.frameId,
            capturedAt: data.capturedAt,
            result: data.result,
            receivedAt: Date.now(),
          });
          if (window.liveReadings.length > 40) window.liveReadings.shift();
        });
      }
    };
  },
  { nativePixels },
);
try {
  await page.goto('http://127.0.0.1:5173');
  await page.getByRole('button', { name: 'Start Game Detection', exact: true }).click();
  await page.waitForTimeout(Number(process.env.LIVE_CAPTURE_SECONDS ?? 15) * 1000);
  await page.locator('.detection-settings summary').first().click();
  await page.getByText('Developer OCR diagnostics', { exact: true }).click();
  const text = await page.locator('[aria-label="MapleStory detection"]').innerText();
  const capture = await page.evaluate(async () => {
    const stream = window.debugLiveStream;
    if (!stream)
      return { error: 'No browser capture stream was returned.', readings: window.liveReadings };
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0);
    const readings = window.liveReadings;
    const last = readings.at(-1)?.result;
    const crop = (rect) => {
      const c = document.createElement('canvas');
      c.width = rect.w;
      c.height = rect.h;
      c.getContext('2d').drawImage(canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      return c.toDataURL();
    };
    const images = {
      frame: canvas.toDataURL(),
      bottom: crop({
        x: 0,
        y: Math.max(0, canvas.height - 110),
        w: canvas.width,
        h: Math.min(110, canvas.height),
      }),
    };
    if (last)
      for (const [name, rect] of Object.entries(last.localization.calibration.rois))
        images[name] = crop(rect);
    video.pause();
    video.srcObject = null;
    return {
      width: canvas.width,
      height: canvas.height,
      probe: window.captureProbe,
      capabilities: stream.getVideoTracks()[0].getCapabilities(),
      trackSettings: stream.getVideoTracks()[0].getSettings(),
      readings,
      images,
    };
  });
  for (const [name, url] of Object.entries(capture.images ?? {}))
    writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  delete capture.images;
  let sampleCheck;
  if (process.env.LIVE_CAPTURE_PROJECT_TEST === '1') {
    const panel = page.getByRole('region', { name: 'Local recognition samples' });
    await panel.getByText('Project folder:', { exact: false }).waitFor();
    const enabled = panel.getByRole('checkbox', {
      name: 'Keep failed detection samples on this device',
      exact: true,
    });
    if (!(await enabled.isChecked()))
      throw Error('Local project diagnostics were not enabled by default.');
    await panel.getByRole('button', { name: 'Save diagnostic now', exact: true }).click();
    await panel.getByText(/^1\/5 samples/).waitFor();
    const local = await page.evaluate(async () => await (await fetch('/__dev/ocr-samples')).json());
    if (local.count < 1) throw Error('The local project sample was not written.');
    sampleCheck = {
      localProject: true,
      enabledByDefault: true,
      saved: true,
      directory: local.directory,
      count: local.count,
    };
  }
  if (process.env.LIVE_CAPTURE_SAMPLE_TEST === '1') {
    const panel = page.getByRole('region', { name: 'Local recognition samples' });
    const enabled = panel.getByRole('checkbox', {
      name: 'Keep failed detection samples on this device',
      exact: true,
    });
    const localProject = (await panel.getByText('Project folder:', { exact: false }).count()) > 0;
    if ((await enabled.isChecked()) && !localProject)
      throw Error('Fresh capture unexpectedly enables diagnostic collection.');
    await panel.getByRole('button', { name: 'Save diagnostic now', exact: true }).click();
    await panel.getByText(/^1\/5 samples/).waitFor();
    const downloaded = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Download samples', exact: true }).click();
    await (await downloaded).saveAs(`${out}/diagnostic-samples.json`);
    await panel.getByRole('button', { name: 'Delete samples', exact: true }).click();
    await panel.getByText(/^0\/5 samples/).waitFor();
    sampleCheck = {
      defaultOff: !(await enabled.isChecked()),
      localProject,
      manualCaptureSaved: true,
      downloaded: true,
      deleted: true,
    };
  }
  // Browser mode now prefers the same native overlay as Native mode.  The
  // Document PiP view is only a fallback when the native companion is absent,
  // so this live probe must not require a separate Browser overlay button.
  const pipButton = page.getByRole('button', { name: 'Browser overlay', exact: true });
  let pip = 'unsupported';
  if ((await pipButton.count()) && (await pipButton.isEnabled())) {
    try {
      await pipButton.click();
      await page.waitForFunction(() =>
        window.documentPictureInPicture?.window?.document.querySelector(
          '[aria-label="Maple Voice browser overlay"]',
        ),
      );
      pip = await page.evaluate(
        () => window.documentPictureInPicture.window.document.body.innerText,
      );
      await page.evaluate(() => window.documentPictureInPicture.window.close());
    } catch (e) {
      pip = e.message;
    }
  }
  await page.screenshot({ path: '.local/browser-poc/live-browser.png', fullPage: true });
  await page.screenshot({ path: `${out}/website.png`, fullPage: true });
  const result = {
    source:
      'Actual browser getDisplayMedia against the live MapleStory window; no fixture pixels injected.',
    text,
    errors,
    postRequests: requests,
    pip,
    capture,
    sampleCheck,
  };
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2));
  writeFileSync('.local/browser-poc/live-result.json', JSON.stringify(result, null, 2));
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2));
  const last = capture.readings?.at(-1)?.result;
  console.log(
    JSON.stringify({
      width: capture.width,
      height: capture.height,
      probe: capture.probe,
      trackSettings: capture.trackSettings,
      error: capture.error,
      readings: capture.readings?.length,
      map: last?.map,
      rawMap: last?.rawMap,
      character: last?.character,
      rawCharacter: last?.rawCharacter,
      confidence: last?.characterConfidence,
      characterRoi: last?.localization.calibration.rois.character_name,
      errors,
      postRequests: requests,
    }),
  );
  const stop = page.getByRole('button', { name: 'Stop detection', exact: true });
  if (await stop.count()) await stop.click();
} finally {
  await browser.close();
}
