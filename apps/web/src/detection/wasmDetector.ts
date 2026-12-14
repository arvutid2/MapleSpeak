export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PixelReading {
  text: string;
  confidence: number;
  hash: string;
  cached: boolean;
  complete?: boolean;
  settleFrames: number;
  roi?: Box;
  prepared?: { width: number; height: number; rgba: number[] };
  alternate?: { width: number; height: number; rgba: number[] };
  nativeGrid?: { width: number; height: number; rgba: number[] };
}
export interface PixelResult {
  layout: 'expanded' | 'compact' | 'text_only' | 'hidden' | 'unknown';
  localized: boolean;
  hudVerified: boolean;
  hudCell?: Box;
  scale: number;
  tracked: boolean;
  anchor?: Box;
  frameId: number;
  calibration: {
    client_size: [number, number];
    anchors: Record<string, { rect: Box; score: number; source: string }>;
    rois: Record<string, Box>;
  };
  readings: Record<'map_name' | 'character_name' | 'job', PixelReading>;
  error?: string;
}
type Exports = WebAssembly.Exports & {
  memory: WebAssembly.Memory;
  alloc: (n: number) => number;
  dealloc: (p: number, n: number) => void;
  init: (p: number, n: number) => number;
  detect: (p: number, w: number, h: number, force: number) => void;
  parse_map: (p: number, n: number) => void;
  result_ptr: () => number;
  result_len: () => number;
};
export class WasmDetector {
  private constructor(private readonly wasm: Exports) {}
  static async create() {
    const [binary, assets] = await Promise.all([
      // The detector is a generated binary. Do not let a long-lived browser
      // tab keep an older geometry build after a Browser Mode update.
      fetch('/browser-detector/detector.wasm', { cache: 'no-store' }),
      fetch('/browser-detector/assets.json', { cache: 'no-store' }),
    ]);
    if (!binary.ok || !assets.ok)
      throw Error(
        'Browser detector assets are unavailable. Build the browser proof of concept first.',
      );
    const { instance } = await WebAssembly.instantiate(await binary.arrayBuffer(), {});
    const core = new WasmDetector(instance.exports as Exports);
    const bytes = new Uint8Array(await assets.arrayBuffer());
    core.input(bytes, (p) => {
      if (!core.wasm.init(p, bytes.length)) throw Error('Browser detector assets are invalid.');
    });
    return core;
  }
  private input<T>(bytes: Uint8Array | Uint8ClampedArray, fn: (pointer: number) => T) {
    const p = this.wasm.alloc(bytes.length);
    try {
      new Uint8Array(this.wasm.memory.buffer, p, bytes.length).set(bytes);
      return fn(p);
    } finally {
      this.wasm.dealloc(p, bytes.length);
    }
  }
  detect(image: ImageData, force = false): PixelResult {
    return this.input(image.data, (p) => {
      this.wasm.detect(p, image.width, image.height, force ? 1 : 0);
      const bytes = new Uint8Array(
        this.wasm.memory.buffer,
        this.wasm.result_ptr(),
        this.wasm.result_len(),
      );
      const result = JSON.parse(new TextDecoder().decode(bytes));
      if (result.error) throw Error(result.error);
      return result;
    });
  }
  get memoryBytes() {
    return this.wasm.memory.buffer.byteLength;
  }
  parseMap(text: string): { region: string; name: string } | null {
    const bytes = new TextEncoder().encode(text);
    return this.input(bytes, (p) => {
      this.wasm.parse_map(p, bytes.length);
      return JSON.parse(
        new TextDecoder().decode(
          new Uint8Array(this.wasm.memory.buffer, this.wasm.result_ptr(), this.wasm.result_len()),
        ),
      );
    });
  }
}
