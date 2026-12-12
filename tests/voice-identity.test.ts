import { describe, it, expect } from 'vitest';
import { activeVoiceCharacter, type MapLocation } from '@maple-voice/shared';
import { voiceDisplayIdentity } from '@maple-voice/voice-engine';

describe('active voice character display', () => {
  const location: MapLocation = { mapName: null, characterName: 'ProudGay', characterState: 'current', characterSource: 'ocr', nativeConnection: 'connected', confidence: .5, status: 'unavailable', observedAt: 1, source: 'ocr' };
  it('uses confirmed character independently of map availability and skips uncertain/old identity', () => {
    expect(activeVoiceCharacter(location)).toEqual({ name: 'ProudGay', source: 'ocr' });
    for (const characterState of ['pending', 'stale', 'unavailable'] as const)
      expect(activeVoiceCharacter({ ...location, characterState })).toBeNull();
    expect(activeVoiceCharacter({ ...location, nativeConnection: 'disconnected' })).toBeNull();
    expect(activeVoiceCharacter({ ...location, nativeConnection: 'disconnected', characterSource: 'manual' })).toBeNull();
  });
  it('exposes stable account name as secondary information and handles legacy participants', () => {
    expect(voiceDisplayIdentity({ name: 'ProudGay', metadata: JSON.stringify({ accountName: 'Alice', characterName: 'ProudGay', characterSource: 'ocr' }) }))
      .toMatchObject({ name: 'ProudGay', accountName: 'Alice', characterName: 'ProudGay', characterSource: 'ocr' });
    expect(voiceDisplayIdentity({ name: 'Map bot', metadata: 'invalid' }).name).toBe('Map bot');
    expect(voiceDisplayIdentity({}).name).toBe('Maple friend');
  });
});
