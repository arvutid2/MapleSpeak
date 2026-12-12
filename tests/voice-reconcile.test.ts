import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerError } from 'livekit-server-sdk';
import { livekit } from '../services/api/src/voice.js';
import type { SocialService } from '../services/api/src/social.js';
const rpc=vi.hoisted(()=>({listRooms:vi.fn(),listParticipants:vi.fn(),removeParticipant:vi.fn()}));
vi.mock('livekit-server-sdk',async(importOriginal)=>({ ...await importOriginal<typeof import('livekit-server-sdk')>(),RoomServiceClient:class {listRooms=rpc.listRooms;listParticipants=rpc.listParticipants;removeParticipant=rpc.removeParticipant;} }));
const id='11111111-1111-4111-8111-111111111111',account='account-a';
beforeEach(()=>{vi.clearAllMocks();rpc.listRooms.mockResolvedValue([{name:'mv-'+id}]);rpc.listParticipants.mockResolvedValue([{identity:account}]);rpc.removeParticipant.mockResolvedValue(undefined);});
describe('LiveKit reconciliation races',()=>{
  it('treats a room removed after enumeration as empty but preserves genuine service errors',async()=>{
    const voice=livekit('ws://local','key','secret');
    rpc.listParticipants.mockRejectedValue(new ServerError('Not found','Room disappeared',404,'not_found'));
    expect(await voice.isConnected!(account,id)).toBe(false);
    const service={db:{query:vi.fn(async()=>({rows:[]}))},reconcilePresence:vi.fn(async()=>{})}as unknown as SocialService;
    await voice.reconcile(service);expect(service.reconcilePresence).toHaveBeenCalledWith([]);
    rpc.listParticipants.mockRejectedValue(new ServerError('Unavailable','Network outage',503,'unavailable'));
    await expect(voice.reconcile(service)).rejects.toMatchObject({code:'unavailable'});
  });
  it('does not remove a renewed authorized lease from an already-read removal queue',async()=>{
    const service={db:{query:vi.fn(async(sql:string)=>({rows:sql.includes('select room_id,account_id from maple_voice.voice_removals')?[{room_id:id,account_id:account}]:sql.includes('join maple_voice.memberships')?[{account_id:account}]:[]}))},reconcilePresence:vi.fn(async()=>{})}as unknown as SocialService;
    await livekit('ws://local','key','secret').reconcile(service);
    expect(service.reconcilePresence).toHaveBeenCalledWith([{roomId:id,accountId:account}]);
    expect(rpc.removeParticipant).not.toHaveBeenCalled();
  });
});
