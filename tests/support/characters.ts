import { randomUUID } from 'node:crypto';
import type { MapleWorld } from '@maple-voice/shared';
import type { SocialService } from '../../services/api/src/social.js';

let sequence = 0;
// State/API fixture only; this deliberately does not claim OCR accuracy.
export async function associate(service: SocialService, actor: string, name: string, sessionId = randomUUID(), world: MapleWorld = 'Windia') {
  await service.characters.begin(actor, sessionId);
  const observed = await service.characters.observe(actor, { sessionId, sequence: ++sequence, status: 'current', name, world, frameId: sequence, capturedAt: sequence * 100 });
  return observed.identity.pending
    ? service.characters.confirm(actor, sessionId, observed.identity.pending.observationId) : observed;
}
