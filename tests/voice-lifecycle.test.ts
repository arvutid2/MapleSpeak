import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SocialService } from '../services/api/src/social.js';
import { accounts, seedAccounts, testDatabase } from './support/database.js';
const { alice, bob, cara } = accounts;
let fixture: Awaited<ReturnType<typeof testDatabase>>; let service: SocialService;
beforeAll(async () => { fixture = await testDatabase(); service = new SocialService(fixture.db); });
beforeEach(async () => seedAccounts(fixture.db));
afterAll(async () => fixture.db.close());
async function party() { return (await service.command(alice, { type: 'room.create', kind: 'party', name: 'Temporary party' })).roomId!; }
async function invite(roomId: string, actor = bob) { const result = await service.command(alice, { type: 'room.invite', roomId }); await service.command(actor, { type: 'room.join', code: result.code! }); }
async function row(room: string) { return (await fixture.db.query<Record<string, any>>('select * from maple_voice.rooms where id=$1', [room])).rows[0]; }
async function call() {
  await service.command(alice, { type: 'friend.request', target: bob });
  const request = (await service.state(bob)).requests[0]; await service.command(bob, { type: 'friend.respond', requestId: request.id, accept: true });
  return (await service.command(alice, { type: 'call.start', target: bob })).roomId!;
}
async function accept() { const invitation = (await service.state(bob)).invitations[0]; await service.command(bob, { type: 'room.accept', invitationId: invitation.id }); }
const present = (roomId: string, ids: string[]) => ids.map((accountId) => ({ roomId, accountId }));
describe('server-authoritative MVP room lifecycle', () => {
  it('derives map scope on the server and isolates World, Channel and map, not OCR region text', async () => {
    const scope = { world: 'Windia' as const, channel: 5, mapName: 'Rocky Road II', region: 'Victoria Road' };
    const a = await service.mapRoom(alice, scope); expect((await service.mapRoom(bob, scope)).roomId).toBe(a.roomId);
    expect((await service.mapRoom(cara, { ...scope, region: 'BL Victoria Road' })).roomId).toBe(a.roomId);
    for (const change of [{ world: 'Zenith' as const }, { channel: 6 }, { mapName: 'Rocky Road III' }]) expect((await service.mapRoom(cara, { ...scope, ...change })).roomId).not.toBe(a.roomId);
    expect((await row(a.roomId)).map_key).toBe('maple:windia:rocky road ii:5');
  });
  it('fences old joins and leaves, including a join arriving after deliberate leave', async () => {
    const a = await party(); const b = (await service.command(alice, { type: 'room.create', kind: 'guild', name: 'Guild' })).roomId!;
    const session = randomUUID();
    await service.voiceJoin(alice, a, session, null, 1);
    await service.voiceJoin(alice, b, session, null, 3);
    await expect(service.voiceJoin(alice, a, session, null, 2)).rejects.toMatchObject({ status: 409 });
    await expect(service.voiceLeave(alice, session, 2, a)).rejects.toMatchObject({ status: 409 });
    expect((await fixture.db.query<{ room_id: string }>('select room_id from maple_voice.voice_sessions where account_id=$1', [alice])).rows[0].room_id).toBe(b);
    await service.voiceLeave(alice, session, 4, b);
    await expect(service.voiceJoin(alice, a, session, null, 3)).rejects.toMatchObject({ status: 409 });
    expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(0);
  });
  it('keeps a new singleton party available for invitations and expires abandoned creation after 30 minutes', async () => {
    const room = await party(); await service.voiceJoin(alice, room, randomUUID());
    await service.reconcilePresence(present(room,[alice]));
    const state = await row(room); expect(state.party_activated_at).toBeNull();
    expect(new Date(state.party_expires_at).getTime()-Date.now()).toBeGreaterThan(25*60_000);
    await service.cleanup(); expect(await row(room)).toBeTruthy();
    await fixture.db.query("update maple_voice.rooms set party_expires_at=now()-interval '1 second' where id=$1", [room]);
    await service.cleanup(); expect(await row(room)).toBeUndefined();
  });
  it('activates only after two actual voice participants, preserves creator departure and cancels one-person grace on return', async () => {
    const room = await party(); await invite(room); await invite(room,cara);
    expect((await row(room)).party_activated_at).toBeNull();
    const sessions = new Map<string,string>();
    for (const id of [alice,bob,cara]) { const session=randomUUID(); sessions.set(id,session); await service.voiceJoin(id,room,session); }
    await service.reconcilePresence(present(room,[alice,bob,cara]));
    expect((await row(room)).party_activated_at).not.toBeNull();
    await service.command(alice,{type:'room.leave',roomId:room});
    expect((await row(room)).owner_id).toBe(bob);
    expect((await row(room)).party_expires_at).toBeNull();
    await service.voiceLeave(cara,sessions.get(cara)!);
    const deadline = new Date((await row(room)).party_expires_at).getTime()-Date.now();
    expect(deadline).toBeGreaterThan(55_000); expect(deadline).toBeLessThanOrEqual(60_000);
    expect((await service.details(cara,room)).members).toHaveLength(2); // voice leave is not membership leave
    await service.voiceJoin(cara,room,randomUUID()); await service.reconcilePresence(present(room,[bob,cara]));
    expect((await row(room)).party_expires_at).toBeNull();
    await service.voiceLeave(cara,(await fixture.db.query<{session_id:string}>('select session_id from maple_voice.voice_sessions where account_id=$1',[cara])).rows[0].session_id);
    await fixture.db.query("update maple_voice.rooms set party_expires_at=now()-interval '1 second' where id=$1",[room]);
    await service.cleanup(); expect(await row(room)).toBeUndefined();
  });
  it('tolerates temporary network loss without deleting membership and applies empty-party grace after activity', async () => {
    const room=await party(); await invite(room);
    const a=randomUUID(),b=randomUUID(); await service.voiceJoin(alice,room,a);await service.voiceJoin(bob,room,b);
    await service.reconcilePresence(present(room,[alice,bob])); await service.reconcilePresence(present(room,[alice]));
    expect((await row(room)).party_expires_at).toBeNull();
    expect((await service.details(bob,room)).members).toHaveLength(2);
    await service.reconcilePresence(present(room,[alice,bob])); expect((await row(room)).party_expires_at).toBeNull();
    await service.voiceLeave(alice,a); await service.voiceLeave(bob,b);
    expect(new Date((await row(room)).party_expires_at).getTime()-Date.now()).toBeLessThanOrEqual(20_000);
  });
  it('does not connect a caller before acceptance, deduplicates crossed calls and ends both leases', async () => {
    const room=await call();expect((await service.command(bob,{type:'call.start',target:alice})).roomId).toBe(room);
    await expect(service.voiceJoin(alice,room,randomUUID())).rejects.toMatchObject({status:403});
    await accept();const a=randomUUID(),b=randomUUID();await service.voiceJoin(alice,room,a);await service.voiceJoin(bob,room,b);
    await service.reconcilePresence(present(room,[alice,bob]));expect((await row(room)).call_expires_at).toBeNull();
    await service.voiceLeave(alice,a);
    expect((await row(room)).call_state).toBe('ended');expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(0);
    await expect(service.voiceJoin(bob,room,b)).rejects.toMatchObject({status:403});
  });
  it('declines, cancels and times out calls without granting voice membership', async () => {
    let room=await call();let invitation=(await service.state(bob)).invitations[0];
    await service.command(bob,{type:'room.decline',invitationId:invitation.id});expect((await row(room)).call_ended_reason).toBe('declined');
    room=(await service.command(alice,{type:'call.start',target:bob})).roomId!;
    await service.command(alice,{type:'call.end',roomId:room});expect((await row(room)).call_state).toBe('ended');
    room=(await service.command(alice,{type:'call.start',target:bob})).roomId!;
    await fixture.db.query("update maple_voice.rooms set call_expires_at=now()-interval '1 second' where id=$1",[room]);await service.cleanup();
    expect((await row(room)).call_ended_reason).toBe('missed');expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(0);
  });
  it('reconnects a call within grace, then closes both sides after a sustained actual disconnect', async () => {
    const room=await call();await accept();await service.voiceJoin(alice,room,randomUUID());await service.voiceJoin(bob,room,randomUUID());
    await service.reconcilePresence(present(room,[alice,bob]));await service.reconcilePresence(present(room,[alice]));expect((await row(room)).call_state).toBe('accepted');
    await service.reconcilePresence(present(room,[alice,bob]));expect((await row(room)).call_state).toBe('accepted');
    await fixture.db.query("update maple_voice.voice_sessions set disconnected_at=now()-interval '21 seconds' where account_id=$1",[bob]);
    await service.reconcilePresence(present(room,[alice]));expect((await row(room)).call_ended_reason).toBe('disconnected');
  });
  it('does not activate a new party when its first participants were never concurrently connected',async()=>{
    const room=await party();await invite(room);await service.voiceJoin(alice,room,randomUUID());
    await service.reconcilePresence(present(room,[alice]));await service.reconcilePresence([]);
    await service.voiceJoin(bob,room,randomUUID());await service.reconcilePresence(present(room,[bob]));
    expect((await row(room)).party_activated_at).toBeNull();
    expect(new Date((await row(room)).party_expires_at).getTime()-Date.now()).toBeGreaterThan(25*60_000);
  });
  it('cannot clean up a newer token lease when an older signing request fails',async()=>{
    const room=await party(),session=randomUUID();
    await service.voiceJoin(alice,room,session,null,1);await service.voiceJoin(alice,room,session,null,2);
    await service.abortVoiceJoin(alice,session,room,1);
    expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(1);
    await service.abortVoiceJoin(alice,session,room,2);
    expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(0);
  });
  it('hands a disconnected call lease to a refreshed browser without ending it',async()=>{
    const room=await call();await accept();const old=randomUUID(),next=randomUUID();
    await service.voiceJoin(alice,room,old,null,8);await service.voiceJoin(bob,room,randomUUID());
    await service.reconcilePresence(present(room,[alice,bob]));await service.reconcilePresence(present(room,[bob]));
    await service.adoptDisconnectedSession(alice,old,next);
    await service.voiceJoin(alice,room,next,null,1);expect((await row(room)).call_state).toBe('accepted');
    await expect(service.voiceLeave(alice,old,10,room)).rejects.toMatchObject({status:409});
    await service.adoptDisconnectedSession(alice,old,randomUUID());
    await service.voiceHeartbeat(alice,room,next);
    expect((await fixture.db.query<{voice_session_id:string}>('select voice_session_id from maple_voice.accounts where id=$1',[alice])).rows[0].voice_session_id).toBe(next);
  });
});
