import type { MapLocation } from '@maple-voice/shared';
export type DetectionMode = 'native' | 'browser';
export interface DetectionProvider {
  readonly mode: DetectionMode;
  subscribe(listener: (location: MapLocation) => void): () => void;
  start(): Promise<void>;
  stop(): void | Promise<void>;
  setManual(map: string): void;
  rescanCharacter(): void;
  setFailureCaptureEnabled?(enabled:boolean):void;
  captureDiagnostic?():void;
}
