import { describe, it, expect, vi } from 'vitest';
import { requestNativeCaptureSize } from '../apps/web/src/detection/nativeCaptureSize';

describe('Browser source pixel request after first game frame', () => {
  it('uses the selected surface capability, not the browser viewport or a fixed resolution', async () => {
    const applyConstraints = vi.fn(async (_constraints: MediaTrackConstraints) => {});
    const track = {
      getSettings: () => ({ width: 1440, height: 810 }),
      getCapabilities: () => ({ width: { max: 2560 }, height: { max: 1440 } }),
      applyConstraints,
    } as unknown as MediaStreamTrack;
    const result = await requestNativeCaptureSize(track);
    expect(result.requested).toEqual({ width: 2560, height: 1440 });
    expect(applyConstraints).toHaveBeenCalledWith({
      width: { ideal: 2560 },
      height: { ideal: 1440 },
      resizeMode: 'none',
      frameRate: { ideal: 10, max: 15 },
    });
    expect(result.error).toBeUndefined();
  });
  it('supports a smaller window without upscaling it to a reference resolution', async () => {
    const applyConstraints = vi.fn(async (_constraints: MediaTrackConstraints) => {});
    const track = {
      getSettings: () => ({ width: 1366, height: 768 }),
      getCapabilities: () => ({ width: { max: 1366 }, height: { max: 768 } }),
      applyConstraints,
    } as unknown as MediaStreamTrack;
    await requestNativeCaptureSize(track);
    expect(applyConstraints.mock.calls[0][0]).toMatchObject({
      width: { ideal: 1366 },
      height: { ideal: 768 },
    });
  });
  it('retains a failed constraint request as diagnostics instead of inventing source dimensions', async () => {
    const track = {
      getSettings: () => ({ width: 1440, height: 810 }),
      getCapabilities: () => ({ width: { max: 2560 }, height: { max: 1440 } }),
      applyConstraints: async () => {
        throw Error('Unsupported sizing');
      },
    } as unknown as MediaStreamTrack;
    expect(await requestNativeCaptureSize(track)).toMatchObject({
      before: { width: 1440, height: 810 },
      error: 'Unsupported sizing',
    });
  });
});
