import type { MapLocation } from '@maple-voice/shared';
import type { DetectionProvider } from './DetectionProvider';
import { BrowserDetectionState } from './browserState';
import { requestNativeCaptureSize, type CaptureSizing } from './nativeCaptureSize';
import { FAILURE_CAPTURE_KEY, failureCaptureEnabled, saveFailureSample } from './failureSamples';
import {localFailureSinkStatus} from './localFailureSink';
/** Owns capture + one local Worker; never opens the native WebSocket or uploads pixels. */
export class BrowserDetectionProvider implements DetectionProvider {
  readonly mode = 'browser' as const;
  private state = new BrowserDetectionState();
  private listeners = new Set<(s: MapLocation) => void>();
  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private version = 0;
  private busy = false;
  private presentedFrames = 0;
  private consumedFrames = 0;
  private videoCallback: number | null = null;
  private sizing: CaptureSizing | null = null;
  private frame = 0;
  private frameTime = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private usingStreamFrames = false;
  subscribe(fn: (s: MapLocation) => void) {
    this.listeners.add(fn);
    fn(this.state.current);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit(update: Partial<MapLocation> = {}) {
    this.state.current = { ...this.state.current, ...update, observedAt: Date.now() };
    for (const fn of this.listeners) fn(this.state.current);
  }
  async start() {
    if (this.stream) return;
    const version = ++this.version;
    this.state = new BrowserDetectionState();
    this.frame = 0;
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw Error('Screen capture requires a supported desktop browser and HTTPS or localhost.');
    // Request immediately during the click gesture; initialize WASM afterwards.
    // Preserve the selected surface's native pixels. Requesting a larger ideal
    // size can upsample tab/window capture and change bitmap-font rasterization.
    const videoConstraints: MediaTrackConstraints & { resizeMode: 'none' } = {
      displaySurface: 'window',
      resizeMode: 'none',
      frameRate: { ideal: 10, max: 15 },
    };
    const capturing = navigator.mediaDevices.getDisplayMedia({
      video: videoConstraints,
      audio: false,
    });
    this.emit({
      status: 'capturing',
      ocrProvider: 'browser',
      captureConnection: 'connecting',
      error: undefined,
    });
    try {
      const stream = await capturing;
      if (version !== this.version) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      stream.getVideoTracks()[0].addEventListener(
        'ended',
        () => {
          if (version === this.version) this.stop();
        },
        { once: true },
      );
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.srcObject = stream;
      await this.video.play();
      if (version !== this.version) return;
      const sizing = await requestNativeCaptureSize(stream.getVideoTracks()[0]);
      if (version !== this.version) return;
      this.sizing = sizing;
      this.emit({
        frameWidth: this.video.videoWidth,
        frameHeight: this.video.videoHeight,
        rawText: 'Browser capture selected; loading local recognition worker.',
      });
      this.worker = new Worker(new URL('./browser.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if (version !== this.version) return;
        if (data.type === 'ready') {
          this.frameTime = Date.now();
          const Processor = (window as unknown as { MediaStreamTrackProcessor?: new (options: { track: MediaStreamTrack; maxBufferSize: number }) => { readable: ReadableStream<VideoFrame> } }).MediaStreamTrackProcessor;
          if (Processor) {
            // Read the capture source directly. rVFC belongs to the page's
            // compositor and is suspended when another app/tab covers it.
            try {
              const processor = new Processor({ track: stream.getVideoTracks()[0], maxBufferSize: 1 });
              this.worker!.postMessage({ type: 'capture_stream', readable: processor.readable }, [processor.readable]);
              this.usingStreamFrames = true;
            } catch {
              // Some browsers expose the constructor without transferable
              // streams. Keep the existing video fallback in that case.
              this.usingStreamFrames = false;
            }
          }
          if (!this.usingStreamFrames) {
            const video = this.video!;
            const presented = (_now: number, metadata: VideoFrameCallbackMetadata) => {
              if (version !== this.version) return;
              this.presentedFrames = metadata.presentedFrames;
              this.videoCallback = video.requestVideoFrameCallback(presented);
            };
            this.videoCallback = video.requestVideoFrameCallback(presented);
            this.schedule(0);
          }
          this.emit({ captureConnection: 'connected' });
        } else if (data.type === 'reading') {
          this.busy = false;
          this.frameTime = Date.now();
          const value = this.state.accept(data.result, data.frameId, data.capturedAt);
          this.emit({
            ...value,
            capturePaused: false,
            frameWidth: this.video?.videoWidth,
            frameHeight: this.video?.videoHeight,
            diagnostics: value.diagnostics
              ? {
                  ...value.diagnostics,
                  reasons: [
                    ...value.diagnostics.reasons,
                    `Browser capture: initial ${this.sizing?.before.width}×${this.sizing?.before.height}; source capability ${this.sizing?.requested?.width ?? '?'}×${this.sizing?.requested?.height ?? '?'}; delivered ${this.video?.videoWidth}×${this.video?.videoHeight}${this.sizing?.error ? '; native-size request failed: ' + this.sizing.error : ''}.`,
                  ],
                }
              : undefined,
          });
          if (!this.usingStreamFrames) this.schedule(data.result.localization.localized ? 150 : 1000);
        } else if (data.type === 'error') {
          this.busy = false;
          this.emit({
            status: 'error',
            mapState: 'stale',
            characterState: 'stale',
            failureClass: 'ocr',
            error: data.message,
          });
          if (!this.usingStreamFrames) this.schedule(1500);
        } else if (data.type === 'capture_ended') {
          this.stop();
        } else if(data.type==='failure_sample'){
          void saveFailureSample(data.sample).catch(error=>{
            window.dispatchEvent(new CustomEvent('maple-failure-capture-error',{detail:String(error)}));
          });
        } else if(data.type==='failure_capture_error'){
          window.dispatchEvent(new CustomEvent('maple-failure-capture-error',{detail:data.message}));
        }
      };
      this.worker.onerror = (event) => {
        if (version === this.version) {
          this.stop();
          this.emit({ status: 'error', error: event.message, failureClass: 'ocr' });
        }
      };
      await localFailureSinkStatus();
      if(version!==this.version)return;
      this.worker.postMessage({ type: 'init', collectFailures: failureCaptureEnabled() });
      this.watchdog = setInterval(() => {
        if (this.frameTime && Date.now() - this.frameTime > 3000 && !this.state.current.capturePaused)
          this.emit({
            mapState: this.state.current.mapName ? 'stale' : 'unavailable',
            characterState: this.state.current.characterName ? 'stale' : 'unavailable',
            status: 'uncertain',
            capturePaused: true,
          });
      }, 1000);
    } catch (error) {
      if (version !== this.version) return;
      this.stop();
      this.emit({
        status: 'error',
        failureClass: 'capture',
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.capture(), ms);
  }
  private capture() {
    const video = this.video;
    if (!video || !this.worker || this.busy) return;
    if (this.presentedFrames === this.consumedFrames || !video.videoWidth || !video.videoHeight) {
      this.schedule(100);
      return;
    }
    this.consumedFrames = this.presentedFrames;
    const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    this.busy = true;
    this.worker.postMessage(
      {
        type: 'frame',
        pixels: image.data.buffer,
        width: canvas.width,
        height: canvas.height,
        frameId: ++this.frame,
        capturedAt: Date.now(),
      },
      [image.data.buffer],
    );
  }
  stop() {
    ++this.version;
    if (this.timer) clearTimeout(this.timer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.timer = null;
    this.watchdog = null;
    this.worker?.terminate();
    this.worker = null;
    const stream = this.stream;
    this.stream = null;
    stream?.getTracks().forEach((t) => t.stop());
    if (this.videoCallback != null) this.video?.cancelVideoFrameCallback(this.videoCallback);
    this.videoCallback = null;
    this.presentedFrames = this.consumedFrames = 0;
    this.video?.pause();
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.busy = false;
    this.usingStreamFrames = false;
    this.emit({
      status: 'stopped',
      captureConnection: 'disconnected',
      capturePaused: false,
      mapState: this.state.current.mapName ? 'stale' : 'unavailable',
      characterState: this.state.current.characterName ? 'stale' : 'unavailable',
    });
  }
  setManual(mapName: string) {
    this.stop();
    this.emit({
      mapName: mapName.trim(),
      mapState: 'current',
      status: 'confirmed',
      source: 'manual',
      ocrProvider: 'none',
      confidence: 1,
    });
  }
  rescanCharacter() {
    this.state.rescanCharacter();
    this.emit();
  }
  setFailureCaptureEnabled(enabled:boolean){
    localStorage.setItem(FAILURE_CAPTURE_KEY,String(enabled));
    this.worker?.postMessage({type:'failure_capture_settings',enabled});
  }
  captureDiagnostic(){this.worker?.postMessage({type:'failure_capture_now'});}
}
