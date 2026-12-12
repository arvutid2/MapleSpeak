import { useCallback, useEffect, useRef, useState } from 'react';
import { activeVoiceCharacter, mapleWorldSchema, type CharacterIdentityResponse, type CharacterObservation, type MapLocation } from '@maple-voice/shared';
import { api } from './api';

export function useCharacterIdentity(options: {
  accountId: string | null; sessionId: string; location: MapLocation; world: string;
  onChange: (result: CharacterIdentityResponse) => void; onError: (error: unknown) => void;
}) {
  const latest = useRef(options); latest.current = options;
  const chain = useRef(Promise.resolve());
  const sequence = useRef(0);
  const generation = useRef(0);
  const ready = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const apply = useCallback((result: CharacterIdentityResponse, account: string, version: number) => {
    if (latest.current.accountId === account && generation.current === version) latest.current.onChange(result);
  }, []);
  const observe = useCallback(() => {
    const { accountId, sessionId, location, world } = latest.current;
    if (!accountId) return;
    const version = generation.current;
    const character = activeVoiceCharacter(location);
    const parsedWorld = mapleWorldSchema.safeParse(world);
    const valid = character && parsedWorld.success && location.characterFrameId != null && location.characterCapturedAt != null;
    const status = valid ? 'current' : location.characterState === 'pending' ? 'pending' : 'unavailable';
    const input: CharacterObservation = {
      sessionId, sequence: ++sequence.current, status,
      ...(valid ? { name: character.name, world: parsedWorld.data, frameId: location.characterFrameId!, capturedAt: location.characterCapturedAt! } : {}),
    };
    chain.current = chain.current.catch(() => {}).then(async () => {
      if (latest.current.accountId !== accountId || generation.current !== version) return;
      if(!ready.current){apply(await api<CharacterIdentityResponse>('/characters/session',{sessionId}),accountId,version);ready.current=true;}
      apply(await api<CharacterIdentityResponse>('/characters/observe', input), accountId, version);
    }).catch((error) => { if (generation.current === version) latest.current.onError(error); });
  }, [apply]);
  useEffect(() => {
    const account = options.accountId;
    const version = ++generation.current;
    sequence.current = 0;
    ready.current=false;
    if (!account) return;
    chain.current = chain.current.catch(() => {}).then(async () => {
      if (generation.current !== version) return;
      apply(await api<CharacterIdentityResponse>('/characters/session', { sessionId: options.sessionId }), account, version);
      ready.current=true;
    }).catch((error) => { if (generation.current === version) latest.current.onError(error); });
    const timer = setInterval(observe, 10_000);
    return () => { clearInterval(timer); ++generation.current; };
  }, [options.accountId, options.sessionId, apply, observe]);
  // Frequent native frames stay local. Only semantic changes and a 10-second
  // freshness heartbeat touch PostgreSQL; map transitions are independent.
  useEffect(observe, [options.accountId, options.location.characterName, options.location.characterState, options.location.nativeConnection, options.world, observe]);
  const confirm = useCallback(async (observationId: string) => {
    const account = latest.current.accountId;
    if (!account || confirming) return;
    const version = generation.current;
    setConfirming(true);
    try {
      await chain.current;
      apply(await api<CharacterIdentityResponse>('/characters/confirm', { sessionId: latest.current.sessionId, observationId }), account, version);
    } catch (error) { latest.current.onError(error); }
    finally { setConfirming(false); }
  }, [apply, confirming]);
  return { confirm, confirming };
}
