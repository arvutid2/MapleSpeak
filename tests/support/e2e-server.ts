// Test-only executable. Never imported by the application or production server.
import { testDatabase, seedAccounts, accounts } from './database.js';
import { createApp } from '../../services/api/src/app.js';
import { SocialService } from '../../services/api/src/social.js';
import { livekit, noVoice } from '../../services/api/src/voice.js';
const { db } = await testDatabase();
await seedAccounts(db);
const social = new SocialService(db);
const voiceConfigured = process.env.TEST_LIVEKIT === '1';
const voice = voiceConfigured ? livekit('ws://127.0.0.1:7880', 'devkey', 'secret') : noVoice;
const app = createApp({
  social,
  voice,
  origin: 'http://127.0.0.1:5174',
  config: {
    authConfigured: true,
    accountConfigured: true,
    voiceConfigured,
    supabaseKey: 'test-publishable-key',
    supabaseUrl: 'http://127.0.0.1:3002',
  },
  authenticate: async (token) => {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      const entry = Object.entries(accounts).find(([, id]) => id === payload.sub);
      // Explicit deterministic fixture tokens. Only this test process accepts them.
      return entry && token.endsWith('.fixture-signature')
        ? { id: entry[1], name: entry[0] }
        : null;
    } catch {
      return null;
    }
  },
});
app.listen(3002, '127.0.0.1', () =>
  console.log('Test API ready on 3002 (fixture authentication; not production).'),
);
let running = false;
setInterval(() => {
  if (running) return;
  running = true;
  void voice
    .reconcile(social)
    .then(() => social.cleanup())
    .catch(console.error)
    .finally(() => {
      running = false;
    });
}, 1000).unref();
