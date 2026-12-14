import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer, request, type Server } from 'node:http';
import { LocalOcrSamples, localOcrHandler } from '../apps/web/dev/localOcrSamples';

const dirs: string[] = [];
const servers: Server[] = [];
async function store() {
  await mkdir('.local', { recursive: true });
  const dir = await mkdtemp(resolve('.local/ocr-store-test-'));
  dirs.push(dir);
  return new LocalOcrSamples(dir);
}
const actualPng = () => readFile('tests/fixtures/maple-ocr/florina-character-crop.png');
function bundle(png: Buffer, at = Date.now()) {
  return {
    schema: 'maple-local-detection/1',
    samples: [
      {
        id: String(randomUUID()),
        capturedAt: at,
        frameId: 1,
        reason: 'manual',
        observation: { rawMap: 'Storage test only' },
        images: { frame: `data:image/png;base64,${png.toString('base64')}` },
      },
    ],
  };
}
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise<void>((ok) => s.close(() => ok()));
  for (const dir of dirs.splice(0)) {
    for (const f of await readdir(dir)) await unlink(join(dir, f));
    await rmdir(dir);
  }
});
describe('loopback development diagnostic store', () => {
  it('writes PNGs with metadata, enforces five-sample retention and preserves unrelated files', async () => {
    const s = await store(),
      png = await actualPng();
    await writeFile(join(s.directory, 'keep-user-file.txt'), 'untouched');
    for (let i = 0; i < 8; i++) await s.save(bundle(png, Date.now() + i));
    const state = await s.status();
    expect(state.count).toBe(5);
    expect(state.bytes).toBeLessThan(20 * 1024 * 1024);
    const files = await readdir(s.directory);
    expect(files.filter((f) => f.endsWith('.json'))).toHaveLength(5);
    expect(
      await readFile(
        join(
          s.directory,
          files.find((f) => f.endsWith('.frame.png'))!,
        ),
      ),
    ).toEqual(png);
    await s.clear();
    expect(await readdir(s.directory)).toEqual(['keep-user-file.txt']);
  });
  it('rejects invalid IDs, metadata and oversized images and expires only its recognized files', async () => {
    const s = await store(),
      png = await actualPng();
    const bad = bundle(png);
    bad.samples[0].id = '../../outside';
    await expect(s.save(bad)).rejects.toMatchObject({ status: 400 });
    const huge = Buffer.alloc(20 * 1024 * 1024 + 1);
    png.copy(huge);
    await expect(s.save(bundle(huge))).rejects.toMatchObject({ status: 413 });
    const prefix = `${Date.now() - 8 * 86400000}-${randomUUID()}`;
    await writeFile(join(s.directory, `${prefix}.frame.png`), png);
    await writeFile(join(s.directory, `${prefix}.json`), '{}');
    expect((await s.status()).count).toBe(0);
    expect(await readdir(s.directory)).toEqual([]);
  });
  it('allows only its exact loopback website and refuses cross-origin writes', async () => {
    const s = await store();
    let port = 0;
    const server = createServer((req, res) => void localOcrHandler(s, () => port)(req, res));
    servers.push(server);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing local server address.');
    port = address.port;
    const url = `http://127.0.0.1:${port}`;
    expect((await fetch(url)).status).toBe(403);
    expect((await fetch(url, { headers: { Origin: 'https://example.com' } })).status).toBe(403);
    const body = JSON.stringify(bundle(await actualPng()));
    expect(
      (
        await fetch(url, {
          method: 'POST',
          headers: { Origin: 'https://example.com', 'Content-Type': 'application/json' },
          body,
        })
      ).status,
    ).toBe(403);
    expect((await s.status()).count).toBe(0);
    expect(
      (
        await fetch(url, {
          method: 'POST',
          headers: { Origin: url, 'Content-Type': 'application/json' },
          body,
        })
      ).status,
    ).toBe(200);
    expect((await s.status()).count).toBe(1);
    expect((await fetch(url, { method: 'DELETE', headers: { Origin: url } })).status).toBe(200);
    expect((await s.status()).count).toBe(0);
  });

  it('allows an explicitly configured LAN origin without opening the default sink', async () => {
    const s = await store();
    let port = 0;
    const server = createServer((req, res) =>
      void localOcrHandler(s, () => port, () => `http://192.168.1.242:${port}`)(req, res),
    );
    servers.push(server);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing local server address.');
    port = address.port;
    const lanOrigin = `http://192.168.1.242:${port}`;
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        `http://127.0.0.1:${port}/`,
        { headers: { host: `192.168.1.242:${port}`, origin: lanOrigin } },
        (res) => {
          res.resume();
          res.once('end', () => resolve(res.statusCode ?? 0));
        },
      );
      req.once('error', reject);
      req.end();
    });
    expect(status).toBe(200);
    const sameOriginStatus = await new Promise<number>((resolve, reject) => {
      const req = request(
        `http://127.0.0.1:${port}/`,
        {
          headers: {
            host: `192.168.1.242:${port}`,
            'sec-fetch-site': 'same-origin',
          },
        },
        (res) => {
          res.resume();
          res.once('end', () => resolve(res.statusCode ?? 0));
        },
      );
      req.once('error', reject);
      req.end();
    });
    expect(sameOriginStatus).toBe(200);
    expect((await s.status()).count).toBe(0);
  });
});
