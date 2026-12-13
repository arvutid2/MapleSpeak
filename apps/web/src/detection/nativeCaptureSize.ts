export interface CaptureSizing {
  before: MediaTrackSettings;
  requested: { width: number; height: number } | null;
  error?: string;
}

/** Call only after video.play(): Chrome may advertise the receiving viewport's
 * placeholder size until the selected window's first frame has arrived. */
export async function requestNativeCaptureSize(track: MediaStreamTrack): Promise<CaptureSizing> {
  const before = track.getSettings();
  const caps = track.getCapabilities?.();
  const width = caps?.width?.max,
    height = caps?.height?.max;
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height))
    return { before, requested: null };
  const requested = { width, height };
  try {
    const constraints: MediaTrackConstraints & { resizeMode: 'none' } = {
      width: { ideal: width },
      height: { ideal: height },
      resizeMode: 'none',
      frameRate: { ideal: 10, max: 15 },
    };
    await track.applyConstraints(constraints);
    return { before, requested };
  } catch (error) {
    return { before, requested, error: error instanceof Error ? error.message : String(error) };
  }
}
