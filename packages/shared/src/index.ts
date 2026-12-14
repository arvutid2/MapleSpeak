import { z } from 'zod';

const id = z.uuid();
const name = z.string().trim().min(2).max(48);
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('friend.request'), target: id }),
  z.object({ type: z.literal('friend.respond'), requestId: id, accept: z.boolean() }),
  z.object({ type: z.literal('friend.remove'), target: id }),
  z.object({ type: z.literal('block.set'), target: id, blocked: z.boolean() }),
  z.object({ type: z.literal('room.create'), kind: z.enum(['party', 'guild']), name }),
  z.object({ type: z.literal('room.join'), code: z.string().trim().min(10).max(128) }),
  z.object({ type: z.literal('room.accept'), invitationId: id }),
  z.object({ type: z.literal('room.decline'), invitationId: id }),
  z.object({ type: z.literal('room.leave'), roomId: id }),
  z.object({ type: z.literal('room.delete'), roomId: id }),
  z.object({ type: z.literal('room.invite'), roomId: id, target: id.optional() }),
  z.object({ type: z.literal('invite.revoke'), invitationId: id }),
  z.object({
    type: z.literal('member.update'),
    roomId: id,
    target: id,
    action: z.enum(['remove', 'promote', 'demote']),
  }),
  z.object({ type: z.literal('call.start'), target: id }),
  z.object({ type: z.literal('call.end'), roomId: id }),
]);
export type Command = z.infer<typeof commandSchema>;
export type Mode = 'map' | 'friends' | 'party' | 'guild';
export type Role = 'owner' | 'moderator' | 'member';
export interface Person {
  id: string;
  display_name: string;
  characters: string[];
  online: boolean;
  identity_kind?: 'character' | 'temporary';
  character_world?: MapleWorld | null;
  character_state?: CharacterDetectionState;
  character_conflict?: boolean;
}
export interface VoiceRoom {
  id: string;
  name: string;
  kind: 'map' | 'party' | 'guild' | 'call';
  role: Role;
  member_count: number;
  party_activated_at?: string | null;
  party_expires_at?: string | null;
}
export interface VoiceCall {
  id: string; caller_id: string; recipient_id: string; display_name: string;
  state: 'ringing' | 'accepted' | 'ended'; expires_at: string | null; ended_reason: string | null;
  invitation_id: string | null;
}
export interface Request {
  id: string;
  sender: string;
  recipient: string;
  display_name: string;
  characters: string[];
}
export interface Invitation {
  id: string;
  room_id: string;
  name: string;
  kind: VoiceRoom['kind'];
  display_name: string;
  expires_at: string;
}
export interface AppState {
  me: Person;
  friends: Person[];
  requests: Request[];
  rooms: VoiceRoom[];
  invitations: Invitation[];
  blocks: Person[];
  characterIdentity: CharacterIdentity;
  calls: VoiceCall[];
}
export interface RoomDetails {
  room: VoiceRoom;
  members: (Person & { role: Role })[];
  invitations: { id: string; target_id: string | null; expires_at: string; revoked: boolean }[];
}
export interface CommandResult {
  roomId?: string;
  code?: string;
}
export interface PublicConfig {
  authConfigured: boolean;
  accountConfigured: boolean;
  voiceConfigured: boolean;
  supabaseUrl: string;
  supabaseKey: string;
}
export interface MapLocation {
  detectionProvider?: 'native' | 'browser';
  captureConnection?: 'connecting' | 'connected' | 'disconnected';
  capturePaused?: boolean;
  mapName: string | null;
  characterName: string | null;
  characterSource?: 'ocr' | 'manual' | null;
  characterFrameId?: number | null;
  characterCapturedAt?: number | null;
  confidence: number | null;
  status: 'idle' | 'capturing' | 'analyzing' | 'confirmed' | 'uncertain' | 'unavailable' | 'stopped' | 'error';
  observedAt: number | null;
  source: 'ocr' | 'manual' | null;
  error?: string;
  rawText?: string;
  preview?: string;
  progress?: number;
  frameWidth?: number;
  frameHeight?: number;
  captureScale?: number | null;
  mapState?: 'current' | 'pending' | 'stale' | 'unavailable';
  characterState?: 'current' | 'pending' | 'stale' | 'unavailable';
  pendingMapName?: string | null;
  pendingCharacterName?: string | null;
  stabilityCount?: number;
  lastConfirmedAt?: number | null;
  failureClass?: 'none' | 'capture' | 'region' | 'ocr' | 'validation' | 'stability';
  ocrProvider?: 'native' | 'browser' | 'none';
  nativeConnection?: 'connecting' | 'connected' | 'disconnected' | 'unavailable';
  nativeError?: string;
  diagnostics?: OcrDiagnostics;
}

export const mapleWorldSchema = z.enum(['Windia', 'Zenith']);
export const mapScopeSchema = z.object({
  world: mapleWorldSchema, channel: z.number().int().min(1).max(40),
  mapName: z.string().trim().min(2).max(96).regex(/[\p{L}\p{N}]/u),
  region: z.string().trim().max(96).optional(),
}).strict();
export type MapVoiceScope = z.infer<typeof mapScopeSchema>;
export function mapScopeKey(scope: MapVoiceScope) {
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  // Region is useful display/diagnostic context, but it is OCR-derived and
  // can contain small provider-specific prefixes or spelling noise. The map
  // title is the stable Maple location identity; region must not split two
  // players who are visibly in the same map/world/channel.
  return `maple:${normalize(scope.world)}:${normalize(scope.mapName)}:${scope.channel}`;
}
export type MapleWorld = z.infer<typeof mapleWorldSchema>;
export const characterNameSchema = z.string().trim().min(2).max(24).regex(/^[\p{L}\p{N}_-]+$/u, 'Rescan the character name.');
export type CharacterDetectionState = 'current' | 'pending' | 'needs_confirmation' | 'unavailable';
export interface CharacterAssociation {
  id: string;
  name: string;
  world: MapleWorld;
  confirmedAt: string;
  conflict: boolean;
}
// Association means OCR + user confirmation, never externally verified ownership.
export interface ActiveCharacter extends CharacterAssociation { source: 'ocr'; detection: CharacterDetectionState }
export interface CharacterIdentity {
  revision: number;
  active: ActiveCharacter | null;
  lastActive: CharacterAssociation | null;
  associations: CharacterAssociation[];
  pending: { observationId: string; name: string; world: MapleWorld; conflict: boolean } | null;
  detection: CharacterDetectionState;
}
export interface CharacterIdentityResponse { identity: CharacterIdentity; person: Person }
export const characterObservationSchema = z.object({
  sessionId: z.uuid(), sequence: z.number().int().positive(),
  status: z.enum(['current', 'pending', 'unavailable']),
  world: mapleWorldSchema.optional(), name: characterNameSchema.optional(),
  frameId: z.number().int().nonnegative().optional(),
  capturedAt: z.number().nonnegative().optional(),
}).strict();
export type CharacterObservation = z.infer<typeof characterObservationSchema>;
export const temporaryAccountName = (id: string) => `Player ${id.slice(0, 8).toUpperCase()}`;
export function activeVoiceCharacter(location: MapLocation): { name: string; source: 'ocr' } | null {
  if (location.characterState !== 'current' || !location.characterName) return null;
  if (location.characterSource === 'manual') return null;
  if (location.detectionProvider === 'browser' ? location.captureConnection !== 'connected' : location.nativeConnection !== 'connected') return null;
  const parsed = characterNameSchema.safeParse(location.characterName);
  return parsed.success ? { name: parsed.data, source: 'ocr' } : null;
}

export interface OcrBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrDiagnostics {
  capturedAt: number;
  frameWidth: number;
  frameHeight: number;
  scale: number | null;
  fullFrame?: string;
  mapAnchor?: OcrBox;
  mapFrame?: OcrBox;
  characterAnchor?: OcrBox;
  characterBadge?: OcrBox;
  hudBox?: OcrBox;
  mapCrop?: OcrBox;
  characterCrop?: OcrBox;
  mapCropImage?: string;
  characterCropImage?: string;
  minimapLayout?: 'expanded' | 'compact' | 'text_only' | 'hidden' | 'unknown';
  minimapAnchor?: OcrBox;
  minimapAnchorScore?: number | null;
  minimapAnchorVerified?: boolean;
  minimapLastSearchAt?: number | null;
  minimapSearchMs?: number;
  minimapSearchCandidates?: number;
  minimapRejections?: string[];
  minimapMapRoi?: OcrBox;
  minimapPanel?: OcrBox;
  minimapCandidates?: Array<{ name: string; box: OcrBox; score: number | null; accepted: boolean; rejection?: string | null }>;
  rawMapText: string;
  normalizedMapText: string;
  nativeMapValue?: string;
  nativeMapEngine?: string;
  nativeMapFrameId?: number | null;
  nativeMapCapturedAt?: number | null;
  nativeMapPublishedAt?: number | null;
  nativeMapSnapshot?: boolean;
  nativeReadingMs?: number | null;
  nativeCaptureToPublishMs?: number | null;
  nativeReceivedAt?: number | null;
  mapConfirmationLatencyMs?: number | null;
  mapObservationCount?: number;
  nativeCaptureDispatchMsTotal?: number;
  nativeRecognitionMs?: Array<{ roi: string; totalMs: number; jobs: number }>;
  mapValidation?: string;
  rawCharacterText: string;
  normalizedCharacterText: string;
  mapConfidence: number | null;
  characterConfidence: number | null;
  stability: string;
  reasons: string[];
  failureClass: 'none' | 'capture' | 'region' | 'ocr' | 'validation' | 'stability';
}

// Future adapter contract only. OCR output can propose aliases, never mutate membership.
export interface GuildImportProposal {
  source: 'visible-guild-ui';
  observedNames: string[];
  observedAt: number;
}
