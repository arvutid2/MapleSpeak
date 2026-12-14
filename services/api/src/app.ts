import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { z, ZodError } from 'zod';
import { characterObservationSchema, mapScopeSchema, type PublicConfig } from '@maple-voice/shared';
import { AppError, type SocialService } from './social.js';
import type { VoiceProvider } from './voice.js';
import { apiContractVersion } from '../../../scripts/api-runtime.mjs';

export interface Identity {
  id: string;
  name: string;
}
export type Authenticate = (token: string) => Promise<Identity | null>;
export function createApp(options: {
  social: SocialService | null;
  authenticate: Authenticate;
  voice: VoiceProvider;
  config: PublicConfig;
  origin: string;
  allowedOrigins?: readonly string[];
  buildId?: string;
  openOverlay?: () => Promise<void>;
}) {
  const app = express();
  const allowedOrigins = new Set(options.allowedOrigins ?? [options.origin]);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          fontSrc: ["'self'"],
          connectSrc: [
            "'self'",
            'https:',
            'wss:',
            ...(process.env.NODE_ENV === 'production'
              ? []
              : ['http://127.0.0.1:*', 'ws://127.0.0.1:*']),
          ],
          mediaSrc: ["'self'", 'blob:'],
          workerSrc: ["'self'", 'blob:', 'https://cdn.jsdelivr.net'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(express.json({ limit: '16kb' }));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/config', (_req, res) => res.json(options.config));
  app.get('/api/health', (_req, res) => res.json({ ok: true, configured: !!options.social, service: 'maple-voice-api', contractVersion: apiContractVersion, buildId: options.buildId ?? 'test' }));
  app.use(
    '/api',
    rateLimit({
      windowMs: 60000,
      limit: 180,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Wait a minute and try again.' },
    }),
  );
  app.post('/api/overlay/open', async (req, res) => {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    if (!loopback || req.headers.origin !== options.origin) throw new AppError(403, 'Overlay controls are available only from this local Maple Voice website.');
    if (!options.openOverlay) throw new AppError(503, 'Start Maple Voice on your Windows computer to open the overlay.');
    await options.openOverlay();
    res.json({ ok: true });
  });
  app.use('/api', async (req, res, next) => {
    if (req.method !== 'GET' && req.headers.origin && !allowedOrigins.has(req.headers.origin))
      throw new AppError(403, 'Request origin is not allowed.');
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!bearer) throw new AppError(401, 'Sign in to continue.');
    if (!options.social)
      throw new AppError(
        503,
        'Account services are not configured yet. Add the server-only DATABASE_URL and run npm run db:migrate.',
      );
    const user = await options.authenticate(bearer);
    if (!user) throw new AppError(401, 'Your session has expired. Sign in again.');
    res.locals.user = user;
    await options.social.ensureAccount(user.id, user.name);
    next();
  });
  app.get('/api/state', async (_req, res) =>
    res.json(await options.social!.state(res.locals.user.id)),
  );
  app.get('/api/characters', async (_req, res) => res.json(await options.social!.characters.profile(res.locals.user.id)));
  app.post('/api/characters/session', async (req, res) => {
    const { sessionId } = z.object({ sessionId: z.uuid() }).strict().parse(req.body);
    const actor=res.locals.user.id;
    const previous=(await options.social!.db.query<{session_id:string;room_id:string}>('select session_id,room_id from maple_voice.voice_sessions where account_id=$1 and session_id<>$2',[actor,sessionId])).rows[0];
    if(previous && options.voice.isConnected && !await options.voice.isConnected(actor,previous.room_id))
      await options.social!.adoptDisconnectedSession(actor,previous.session_id,sessionId);
    res.json(await options.social!.characters.begin(res.locals.user.id, sessionId));
  });
  app.post('/api/characters/observe', async (req, res) => {
    res.json(await options.social!.characters.observe(res.locals.user.id, characterObservationSchema.parse(req.body)));
  });
  app.post('/api/characters/confirm', async (req, res) => {
    const { sessionId, observationId } = z.object({ sessionId: z.uuid(), observationId: z.uuid() }).strict().parse(req.body);
    res.json(await options.social!.characters.confirm(res.locals.user.id, sessionId, observationId));
  });
  app.get('/api/search', async (req, res) =>
    res.json(
      await options.social!.search(
        res.locals.user.id,
        z
          .string()
          .max(64)
          .parse(req.query.q ?? ''),
      ),
    ),
  );
  app.get('/api/rooms/:id', async (req, res) =>
    res.json(await options.social!.details(res.locals.user.id, z.uuid().parse(req.params.id))),
  );
  app.post('/api/map-room', async (req, res) => {
    res.json(await options.social!.mapRoom(res.locals.user.id, mapScopeSchema.parse(req.body)));
  });
  app.post(
    '/api/commands',
    rateLimit({
      windowMs: 60000,
      limit: 40,
      keyGenerator: (_req, res) => res.locals.user.id,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many changes. Wait a minute and try again.' },
    }),
    async (req, res) => res.json(await options.social!.command(res.locals.user.id, req.body)),
  );
  const voiceBody = z.object({ roomId: z.uuid(), sessionId: z.uuid() }).strict();
  app.post('/api/voice/join', async (req, res) => {
    if (!options.config.voiceConfigured)
      throw new AppError(503, 'Voice is not configured yet. Ask the host to connect LiveKit.');
    const { roomId, sessionId, generation } = voiceBody.extend({ generation: z.number().int().positive().optional() }).parse(req.body);
    const id = res.locals.user.id;
    const { accountName, character } = await options.social!.characters.voiceIdentity(id);
    await options.social!.voiceJoin(id, roomId, sessionId, character, generation);
    try {
      res.json(await options.voice.token(id, accountName, roomId, character));
    } catch (error) {
      await options.social!.abortVoiceJoin(id, sessionId, roomId,generation);
      throw error;
    }
  });
  app.post('/api/voice/heartbeat', async (req, res) => {
    const { roomId, sessionId } = voiceBody.parse(req.body);
    await options.social!.voiceHeartbeat(res.locals.user.id, roomId, sessionId);
    res.json({ ok: true });
  });
  app.post('/api/voice/character', async (req, res) => {
    const { roomId, sessionId } = voiceBody.parse(req.body);
    const actor = res.locals.user.id;
    const { accountName, character } = await options.social!.characters.voiceIdentity(actor);
    await options.social!.voiceCharacter(actor, roomId, sessionId, character);
    await options.voice.updateCharacter(actor, accountName, roomId, character);
    res.json({ ok: true });
  });
  app.post('/api/voice/leave', async (req, res) => {
    const body = z.object({ sessionId: z.uuid(), generation: z.number().int().positive().optional(), roomId: z.uuid().optional() }).strict().parse(req.body);
    await options.social!.voiceLeave(res.locals.user.id, body.sessionId, body.generation, body.roomId);
    res.json({ ok: true });
  });
  app.post('/api/voice/map-state', async (req, res) => {
    const { roomId, sessionId, available, generation } = voiceBody.extend({ available: z.boolean(), generation: z.number().int().positive().optional() }).parse(req.body);
    await options.social!.mapAvailability(res.locals.user.id, roomId, sessionId, available,generation);
    res.json({ ok: true });
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof ZodError) {
        res.status(400).json({ error: err.issues[0]?.message ?? 'Check the submitted fields.' });
        return;
      }
      if (err instanceof AppError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      if (err instanceof SyntaxError) {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }
      console.error('Request failed', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    },
  );
  return app;
}
