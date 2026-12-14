import type { BrowserObservation } from './browserRecognition';
import { FailureCaptureGate, type FailureSample } from './failureSamples';
import { browserUuid } from '../browserCrypto';

export class WorkerFailureCapture {
  enabled = false;
  manual = false;
  private gate = new FailureCaptureGate();
  configure(enabled: boolean) {
    this.enabled = enabled;
    this.gate = new FailureCaptureGate();
  }
  async inspect(image: ImageData, result: BrowserObservation, frameId: number, capturedAt: number) {
    const manual = this.manual;
    this.manual = false;
    if (!manual && (!this.enabled || !this.gate.consider(result, capturedAt))) return;
    const frame = new OffscreenCanvas(image.width, image.height),
      ctx = frame.getContext('2d')!;
    ctx.putImageData(image, 0, 0);
    const crop = async (rect: { x: number; y: number; w: number; h: number } | undefined) => {
      if (!rect || rect.w < 1 || rect.h < 1) return undefined;
      const c = new OffscreenCanvas(rect.w, rect.h);
      c.getContext('2d')!.drawImage(frame, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      return c.convertToBlob({ type: 'image/png' });
    };
    const rois = result.localization.calibration.rois;
    const images = {
      frame: await frame.convertToBlob({ type: 'image/png' }),
      map: await crop(rois.map_name),
      character: await crop(rois.character_name),
    };
    const sample: FailureSample = {
      id: browserUuid(),
      capturedAt,
      frameId,
      reason: manual ? 'manual' : 'map-failure',
      observation: result,
      images,
      bytes: Object.values(images).reduce((sum, b) => sum + (b?.size ?? 0), 0),
    };
    self.postMessage({ type: 'failure_sample', sample });
  }
}
