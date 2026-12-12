import { AccessToken, RoomServiceClient, ServerError } from 'livekit-server-sdk';
import { TrackSource } from '@livekit/protocol';
import type { SocialService } from './social.js';
import { AppError } from './social.js';
import { temporaryAccountName, type ActiveCharacter } from '@maple-voice/shared';

function displayIdentity(accountName: string, character: ActiveCharacter | null) {
  return {
    name: character?.name ?? accountName,
    metadata: JSON.stringify({ accountName, characterName: character?.name ?? null, characterSource: character?.source ?? null,
      characterWorld: character?.world ?? null, characterConflict: character?.conflict ?? false,
      characterDetection: character?.detection ?? 'unavailable' }),
  };
}

export interface VoiceProvider {
  token(account: string, name: string, room: string, character?: ActiveCharacter | null): Promise<{ token: string; url: string }>;
  updateCharacter(account: string, accountName: string, room: string, character: ActiveCharacter | null): Promise<void>;
  reconcile(service: SocialService): Promise<void>;
  isConnected?(account: string, room: string): Promise<boolean>;
}
export function livekit(url: string, key: string, secret: string): VoiceProvider {
  const client = new RoomServiceClient(url.replace(/^ws/, 'http'), key, secret);
  async function participants(room: string) {
    try { return await client.listParticipants(room); }
    catch (error) { if (error instanceof ServerError && error.code === 'not_found') return []; throw error; }
  }
  async function remove(room: string, account: string) {
    try { await client.removeParticipant(room,account); }
    catch (error) { if (!(error instanceof ServerError && error.code === 'not_found')) throw error; }
  }
  const updates = new Map<string, Promise<void>>();
  return {
    async isConnected(account,room) {
      const rooms=await client.listRooms([`mv-${room}`]);
      if (!rooms.length) return false;
      return (await participants(`mv-${room}`)).some((p)=>p.identity===account);
    },
    async token(account, _name, room, character = null) {
      const token = new AccessToken(key, secret, { identity: account, ...displayIdentity(temporaryAccountName(account), character), ttl: 60 });
      token.addGrant({
        roomJoin: true,
        room: `mv-${room}`,
        canPublish: true,
        canPublishSources: [TrackSource.MICROPHONE],
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
        roomAdmin: false,
        roomRecord: false,
      });
      return { url, token: await token.toJwt() };
    },
    async updateCharacter(account, _accountName, room, character) {
      const update = (updates.get(account) ?? Promise.resolve()).catch(() => {}).then(async () => {
        await client.updateParticipant(`mv-${room}`, account, displayIdentity(temporaryAccountName(account), character));
      });
      updates.set(account, update);
      try { await update; }
      finally { if (updates.get(account) === update) updates.delete(account); }
    },
    async reconcile(service) {
      // Check the actual voice server, independent of browser timers/background throttling.
      // Self-hosted LiveKit may accept an old token until TTL: recheck on every pass.
      const rooms = await client.listRooms();
      const present: Array<{ roomId: string; accountId: string }> = [];
      for (const room of rooms) {
        if (!/^mv-[0-9a-f-]{36}$/.test(room.name)) continue;
        const id = room.name.slice(3);
        const allowed = await service.db.query<{ account_id: string }>(
          `select v.account_id from maple_voice.voice_sessions v
          join maple_voice.memberships m on m.room_id=v.room_id and m.account_id=v.account_id where v.room_id=$1`,
          [id],
        );
        const ids = new Set(allowed.rows.map((x) => x.account_id));
        const people = await participants(room.name);
        for (const person of people) {
          // The local map-voice smoke bot publishes a real audio track but is
          // deliberately not an account or database membership. Never allow
          // this bypass outside development; production keeps the strict
          // account-ID reconciliation path below.
          if (process.env.NODE_ENV !== 'production' && person.identity.startsWith('map-test-bot-'))
            continue;
          if (!ids.has(person.identity)) await remove(room.name, person.identity);
          else {
            present.push({ roomId: id, accountId: person.identity });
            await service.db.query(
              'update maple_voice.voice_sessions set last_seen=now() where account_id=$1 and room_id=$2',
              [person.identity, id],
            );
            await service.db.query('update maple_voice.rooms set last_active=now() where id=$1', [
              id,
            ]);
          }
        }
      }
      await service.reconcilePresence(present);
      const queue = await service.db.query<{ room_id: string; account_id: string }>(
        'select room_id,account_id from maple_voice.voice_removals',
      );
      for (const item of queue.rows) {
        // A new authorized join can supersede an item read from the queue
        // before that join removed it. Never revoke the new same-room lease.
        const renewed = await service.db.query(`select 1 from maple_voice.voice_sessions v
          join maple_voice.memberships m on m.account_id=v.account_id and m.room_id=v.room_id
          where v.account_id=$1 and v.room_id=$2`, [item.account_id,item.room_id]);
        if (renewed.rows.length) continue;
        // listParticipants above already removes unauthorized identities. Keep the queue
        // for longer than initial token TTL to cover a late connection attempt.
        if (rooms.some((r) => r.name === `mv-${item.room_id}`)) {
          const people = await participants(`mv-${item.room_id}`);
          if (people.some((p) => p.identity === item.account_id))
            await remove(`mv-${item.room_id}`, item.account_id);
        }
      }
      await service.db.query(
        "delete from maple_voice.voice_removals where created_at<now()-interval '10 minutes'",
      );
    },
  };
}
export const noVoice: VoiceProvider = {
  async updateCharacter() { throw new AppError(503, 'Voice is not configured yet.'); },
  async token() {
    throw new AppError(503, 'Voice is not configured yet. Ask the host to connect LiveKit.');
  },
  async reconcile() {},
};
