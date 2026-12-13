import { GameCaptureDetector } from '../gameDetection';
import type { DetectionProvider } from './DetectionProvider';
import type { MapLocation } from '@maple-voice/shared';
/** Compatibility adapter; the proven native implementation is unchanged. */
export class NativeDetectionProvider extends GameCaptureDetector implements DetectionProvider {
  readonly mode = 'native' as const;
  private starting: Promise<void> | null = null;
  private sessionActive = false;
  private retryTimer: number | null = null;
  override subscribe(listener: (location: MapLocation) => void) {
    return super.subscribe((location) => {
      listener(location);
      if (!this.sessionActive) return;
      if (location.nativeConnection === 'disconnected' || location.nativeConnection === 'unavailable') this.scheduleRetry();
    });
  }
  override start() {
    this.sessionActive = true;
    if (this.starting) return this.starting;
    const attempt = super.start();
    this.starting = attempt;
    void attempt
      .finally(() => {
        if (this.starting === attempt) this.starting = null;
        if (this.sessionActive) this.scheduleRetryIfDisconnected();
      })
      .catch(() => this.scheduleRetry())
      .catch(() => {});
    return attempt;
  }
  override async stop() {
    this.sessionActive = false;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    super.stop();
    await this.starting?.catch(() => {});
    super.stop();
    this.starting = null;
  }
  private scheduleRetry() {
    if (!this.sessionActive || this.retryTimer !== null || this.starting) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (this.sessionActive) void this.start();
    }, 1000);
  }

  private scheduleRetryIfDisconnected() {
    const unsubscribe = super.subscribe((location) => {
      if (location.nativeConnection === 'disconnected' || location.nativeConnection === 'unavailable') this.scheduleRetry();
    });
    unsubscribe();
  }
}
