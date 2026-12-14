// Vite development only: the browser's explicit local diagnostic opt-in can
// write bounded fixtures into this checkout, never into a hosted API.
import { mkdir, readdir, realpath, lstat, writeFile, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const LIMITS = { count: 5, bytes: 20 * 1024 * 1024, ageMs: 7 * 86400000 };
const BODY_LIMIT = 28 * 1024 * 1024;
const ID = /^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EXTENSIONS = ['.json', '.frame.png', '.map.png', '.character.png'];
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function png(value: unknown) {
  if (typeof value !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))
    throw new RequestError(400, 'Expected a lossless PNG data URL.');
  const bytes = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64');
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG))
    throw new RequestError(400, 'Invalid PNG.');
  return bytes;
}
export class LocalOcrSamples {
  private queue = Promise.resolve();
  readonly directory: string;
  constructor(directory: string) {
    this.directory = resolve(directory);
  }
  private run<T>(action: () => Promise<T>) {
    const result = this.queue.then(action);
    this.queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private file(name: string) {
    const path = resolve(this.directory, name);
    if (dirname(path) !== this.directory) throw Error('Invalid diagnostic target.');
    return path;
  }
  private async entries() {
    await mkdir(this.directory, { recursive: true });
    // Refuse a redirected directory; never follow links during expiry/deletion.
    if ((await lstat(this.directory)).isSymbolicLink())
      throw Error('Diagnostic folder must not be a symbolic link.');
    if ((await realpath(this.directory)).toLowerCase() !== this.directory.toLowerCase())
      throw Error('Diagnostic folder must remain inside its configured project path.');
    const groups = new Map<
      string,
      { id: string; capturedAt: number; bytes: number; files: string[] }
    >();
    for (const name of await readdir(this.directory)) {
      const suffix = EXTENSIONS.find((ext) => name.endsWith(ext));
      if (!suffix) continue;
      const id = name.slice(0, -suffix.length);
      if (!ID.test(id)) continue;
      const info = await lstat(this.file(name));
      if (!info.isFile() || info.isSymbolicLink()) continue;
      const row = groups.get(id) ?? {
        id,
        capturedAt: Number(id.slice(0, 13)),
        bytes: 0,
        files: [],
      };
      row.bytes += info.size;
      row.files.push(name);
      groups.set(id, row);
    }
    return [...groups.values()].sort((a, b) => b.capturedAt - a.capturedAt);
  }
  private async remove(row: { files: string[] }) {
    for (const file of row.files) {
      const target = this.file(file),
        info = await lstat(target).catch(() => null);
      if (info?.isFile() && !info.isSymbolicLink()) await unlink(target);
    }
  }
  private async prune(reserveBytes = 0, reserveCount = 0) {
    let bytes = reserveBytes,
      count = reserveCount;
    const kept = [];
    for (const row of await this.entries()) {
      if (
        row.capturedAt < Date.now() - LIMITS.ageMs ||
        count >= LIMITS.count ||
        bytes + row.bytes > LIMITS.bytes
      ) {
        await this.remove(row);
        continue;
      }
      bytes += row.bytes;
      count++;
      kept.push(row);
    }
    return kept;
  }
  status() {
    return this.run(async () => {
      const rows = await this.prune();
      return {
        available: true,
        directory: this.directory,
        count: rows.length,
        bytes: rows.reduce((n, r) => n + r.bytes, 0),
        limits: LIMITS,
      };
    });
  }
  save(input: unknown) {
    return this.run(async () => {
      const data = input as { schema?: string; samples?: any[] };
      if (data?.schema !== 'maple-local-detection/1' || data.samples?.length !== 1)
        throw new RequestError(400, 'Expected one diagnostic sample.');
      const sample = data.samples[0];
      if (
        !sample ||
        !Number.isSafeInteger(sample.capturedAt) ||
        Math.abs(Date.now() - sample.capturedAt) > LIMITS.ageMs ||
        typeof sample.id !== 'string' ||
        !ID.test(`${sample.capturedAt}-${sample.id}`) ||
        !['manual', 'map-failure'].includes(sample.reason) ||
        !sample.observation ||
        typeof sample.observation !== 'object'
      )
        throw new RequestError(400, 'Invalid diagnostic metadata.');
      const id = `${sample.capturedAt}-${sample.id}`;
      const { images, ...metadata } = sample;
      const json = JSON.stringify({ ...metadata, schema: 'maple-dev-ocr-sample/1' }, null, 2);
      if (Buffer.byteLength(json) > 128 * 1024)
        throw new RequestError(413, 'Diagnostic metadata is too large.');
      if (!images?.frame) throw new RequestError(400, 'Full source frame is required.');
      const files: Array<[string, Buffer | string]> = [[`${id}.json`, json]];
      for (const key of ['frame', 'map', 'character'])
        if (images[key]) files.push([`${id}.${key}.png`, png(images[key])]);
      const bytes = files.reduce((n, [, b]) => n + Buffer.byteLength(b), 0);
      if (bytes > LIMITS.bytes) throw new RequestError(413, 'Diagnostic sample exceeds 20 MB.');
      const existing = await this.prune();
      if (existing.some((row) => row.id === id)) return { ok: true, id };
      if (
        sample.reason === 'map-failure' &&
        existing.some((row) => sample.capturedAt - row.capturedAt < 60000)
      )
        return { ok: true, skipped: 'cooldown' };
      await this.prune(bytes, 1);
      const created: string[] = [];
      try {
        // Metadata last: a reader never sees an apparently complete partial set.
        for (const [name, content] of files.reverse()) {
          await writeFile(this.file(name), content, { flag: 'wx' });
          created.push(name);
        }
      } catch (error) {
        await this.remove({ files: created });
        throw error;
      }
      return { ok: true, id };
    });
  }
  clear() {
    return this.run(async () => {
      for (const row of await this.entries()) await this.remove(row);
      return { ok: true };
    });
  }
}
export function localOcrHandler(
  store: LocalOcrSamples,
  port: () => number,
  lanOrigin: () => string | null = () => null,
) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const host = `127.0.0.1:${port()}`,
        origin = `http://${host}`,
        configuredLanOrigin = lanOrigin(),
        lanHost = configuredLanOrigin ? new URL(configuredLanOrigin).host : null;
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
        req.socket.remoteAddress ?? '',
      );
      const lan =
        !!configuredLanOrigin &&
        req.headers.host === lanHost &&
        (req.headers.origin === configuredLanOrigin ||
          (req.method === 'GET' && req.headers['sec-fetch-site'] === 'same-origin'));
      const localOriginAllowed =
        local &&
        req.headers.host === host &&
        (req.headers.origin === origin ||
          (req.method === 'GET' && req.headers['sec-fetch-site'] === 'same-origin'));
      if (!localOriginAllowed && !lan)
        throw new RequestError(403, 'Diagnostics require the configured local development website.');
      if (req.method === 'GET') {
        res.end(JSON.stringify(await store.status()));
        return;
      }
      if (req.method === 'DELETE') {
        res.end(JSON.stringify(await store.clear()));
        return;
      }
      if (req.method !== 'POST') throw new RequestError(405, 'Method not allowed.');
      if (!req.headers['content-type']?.startsWith('application/json'))
        throw new RequestError(415, 'Expected diagnostic JSON.');
      if (Number(req.headers['content-length'] ?? 0) > BODY_LIMIT)
        throw new RequestError(413, 'Diagnostic request is too large.');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > BODY_LIMIT) throw new RequestError(413, 'Diagnostic request is too large.');
        chunks.push(Buffer.from(chunk));
      }
      let data;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        throw new RequestError(400, 'Invalid JSON.');
      }
      res.end(JSON.stringify(await store.save(data)));
    } catch (error) {
      res.statusCode = error instanceof RequestError ? error.status : 500;
      res.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : 'Local diagnostic storage failed.',
        }),
      );
    }
  };
}
export function localOcrSamplePlugin(root: string, test = false): Plugin {
  const store = new LocalOcrSamples(
    resolve(root, test ? '.local/ocr-failures-e2e' : '.local/ocr-failures'),
  );
  return {
    name: 'maple-local-ocr-samples',
    apply: 'serve',
    configureServer(server) {
      const handler = localOcrHandler(store, () => {
        const address = server.httpServer?.address();
        return address && typeof address !== 'string' ? address.port : 0;
      }, () => {
        if (process.env.MAPLE_LAN_DIAGNOSTICS !== '1' || !process.env.MAPLE_LAN_IP) return null;
        const address = server.httpServer?.address();
        const port = address && typeof address !== 'string' ? address.port : 5173;
        return `http://${process.env.MAPLE_LAN_IP}:${port}`;
      });
      server.middlewares.use('/__dev/ocr-samples', (req, res, next) => {
        if (req.url !== '/' && req.url !== '') {
          next();
          return;
        }
        void handler(req, res);
      });
      void store
        .status()
        .catch((error) => server.config.logger.warn(`Local OCR samples: ${error.message}`));
    },
  };
}
