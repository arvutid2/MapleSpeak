import { BrowserRecognition } from './browserRecognition';
import { WorkerFailureCapture } from './failureCapture.worker';
let recognizer: BrowserRecognition | null = null;
const failures = new WorkerFailureCapture();
async function publish(image: ImageData, frameId: number, capturedAt: number) {
  const result = await recognizer!.recognize(image);
  self.postMessage({ type: 'reading', frameId, capturedAt, result });
  try {
    await failures.inspect(image, result, frameId, capturedAt);
  } catch (error) {
    self.postMessage({
      type: 'failure_capture_error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return result;
}
async function consume(readable: ReadableStream<VideoFrame>) {
  const reader = readable.getReader();
  let canvas: OffscreenCanvas | null = null;
  let nextAt = 0;
  let frameId = 0;
  try {
    for (;;) {
      const { done, value: frame } = await reader.read();
      if (done) break;
      if (performance.now() < nextAt) {
        frame.close();
        continue;
      }
      const capturedAt = Date.now();
      try {
        if (!canvas || canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight)
          canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(frame, 0, 0);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        frame.close();
        const result = await publish(image, ++frameId, capturedAt);
        nextAt = performance.now() + (result.localization.localized ? 150 : 1000);
      } catch (error) {
        frame.close();
        self.postMessage({
          type: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
        nextAt = performance.now() + 1500;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    self.postMessage({ type: 'capture_ended' });
  }
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      failures.configure(Boolean(data.collectFailures));
      recognizer = await BrowserRecognition.create(data.backend);
      self.postMessage({ type: 'ready' });
      return;
    }
    if (data.type === 'frame' && recognizer) {
      await publish(
        new ImageData(new Uint8ClampedArray(data.pixels), data.width, data.height),
        data.frameId,
        data.capturedAt,
      );
    }
    if (data.type === 'failure_capture_settings') failures.configure(Boolean(data.enabled));
    if (data.type === 'failure_capture_now') failures.manual = true;
    if (data.type === 'capture_stream' && recognizer) await consume(data.readable);
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
