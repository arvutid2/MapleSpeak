import { createClient } from '@supabase/supabase-js';
import express from 'express';
import path from 'node:path';
import { createApp } from './app.js';
import { postgres } from './db.js';
import { SocialService } from './social.js';
import { livekit, noVoice } from './voice.js';
import { apiBuildId } from '../../../scripts/api-runtime.mjs';
import { openNativeOverlay } from './overlay.js';

const supabaseUrl = process.env.SUPABASE_URL ?? '';
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? '';
// Authentication can be configured independently from the private social
// database. This lets local users complete Google login and keep OCR/overlay
// testing available while the server-only DATABASE_URL is still being set up.
const authConfigured = !!(supabaseUrl && supabaseKey);
const databaseConfigured = !!process.env.DATABASE_URL;
const configured = authConfigured && databaseConfigured;
const voiceConfigured = !!(
  process.env.LIVEKIT_URL &&
  process.env.LIVEKIT_API_KEY &&
  process.env.LIVEKIT_API_SECRET
);
if (
  process.env.NODE_ENV === 'production' &&
  (!configured || !voiceConfigured || !process.env.APP_ORIGIN)
)
  throw new Error(
    'Production requires Supabase, PostgreSQL, LiveKit, and APP_ORIGIN configuration. See .env.example.',
  );
const db = process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL) : null;
const social = db ? new SocialService(db) : null;
const auth = authConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;
const voice = voiceConfigured
  ? livekit(process.env.LIVEKIT_URL!, process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!)
  : noVoice;
const appOrigin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:5173';
const allowedOrigins = [appOrigin, process.env.MAPLE_LAN_ORIGIN].filter(
  (origin): origin is string => !!origin,
);
const app = createApp({
  buildId: apiBuildId(),
  openOverlay: process.platform === 'win32' && process.env.NODE_ENV !== 'production' ? openNativeOverlay : undefined,
  social,
  voice,
  config: { authConfigured, accountConfigured: configured, voiceConfigured, supabaseUrl, supabaseKey },
  origin: appOrigin,
  allowedOrigins,
  authenticate: async (token) => {
    if (!auth) return null;
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous) return null;
    return {
      id: data.user.id,
      name:
        typeof data.user.user_metadata?.full_name === 'string'
          ? data.user.user_metadata.full_name
          : 'Maple friend',
    };
  },
});
const root = path.resolve('apps/web/dist');
app.use(express.static(root, { index: false }));
app.get('/{*path}', (_req, res) => res.sendFile(path.join(root, 'index.html')));
const server = app.listen(Number(process.env.PORT ?? 3001), process.env.HOST ?? '127.0.0.1', () =>
  console.log(
    `Maple Voice API listening on port ${process.env.PORT ?? 3001}. Auth: ${authConfigured ? 'configured' : 'setup needed'}. Account services: ${configured ? 'configured' : databaseConfigured ? 'waiting for auth' : 'waiting for DATABASE_URL'}.`,
  ),
);
let maintenanceRunning = false;
const maintain = async () => {
  if (!social || maintenanceRunning) return;
  maintenanceRunning = true;
  try {
    await voice.reconcile(social);
    await social.cleanup();
  } catch (error) {
    console.error(
      'Voice maintenance failed; will retry:',
      error instanceof Error ? error.message : 'Unknown error',
    );
  } finally {
    maintenanceRunning = false;
  }
};
const timer = setInterval(() => void maintain(), 2000);
timer.unref();
const shutdown = () => {
  clearInterval(timer);
  server.close(() => void db?.close());
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
