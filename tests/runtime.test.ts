import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { resolve } from 'node:path';
import { isProjectApiProcess, apiBuildId } from '../scripts/api-runtime.mjs';
import { createApp } from '../services/api/src/app.js';
import { noVoice } from '../services/api/src/voice.js';

describe('local runtime and overlay recovery', () => {
  it('identifies only this workspace API when replacing an outdated listener', () => {
    const process = { ProcessId: 123, ExecutablePath: 'C:/Program Files/nodejs/node.exe', CommandLine: 'node.exe --require E:/Maplespeak/node_modules/tsx/preflight.cjs services/api/src/index.ts' };
    expect(isProjectApiProcess(process, 'E:/Maplespeak')).toBe(true);
    expect(isProjectApiProcess({ ...process, CommandLine: process.CommandLine.replace('Maplespeak', 'OtherProject') }, 'E:/Maplespeak')).toBe(false);
    expect(isProjectApiProcess({ ...process, CommandLine: 'node.exe E:/Maplespeak/node_modules/vite/bin/vite.js' }, 'E:/Maplespeak')).toBe(false);
    expect(isProjectApiProcess({ ...process, ProcessId: 0 }, 'E:/Maplespeak')).toBe(false);
    expect(apiBuildId(resolve('.'))).toMatch(/^[a-f0-9]{16}$/);
  });
  it('publishes the running API contract and opens the local overlay without requiring Google login', async () => {
    let restored = 0;
    const app = createApp({ social: null, authenticate: async () => null, voice: noVoice, origin: 'http://127.0.0.1:5173', buildId: 'running-build', openOverlay: async () => { restored++; }, config: { authConfigured: false, accountConfigured: false, voiceConfigured: false, supabaseKey: '', supabaseUrl: '' } });
    const response = await request(app).get('/api/health').expect(200);
    expect(response.body).toMatchObject({ service: 'maple-voice-api', contractVersion: 3, buildId: 'running-build' });
    await request(app).post('/api/overlay/open').set('Origin', 'https://other.example').send({}).expect(403);
    await request(app).post('/api/overlay/open').send({}).expect(403);
    expect(restored).toBe(0);
    await request(app).post('/api/overlay/open').set('Origin', 'http://127.0.0.1:5173').send({}).expect(200);
    expect(restored).toBe(1);
  });
});
