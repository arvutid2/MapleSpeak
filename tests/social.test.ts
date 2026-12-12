import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { SocialService } from '../services/api/src/social.js';
import { createApp } from '../services/api/src/app.js';
import { noVoice, livekit, type VoiceProvider } from '../services/api/src/voice.js';
import { accounts, testDatabase, seedAccounts } from './support/database.js';
import { associate } from './support/characters.js';
const { alice, bob, cara, drew } = accounts;
let fixture: Awaited<ReturnType<typeof testDatabase>>;
let service: SocialService;
beforeAll(async () => {
  fixture = await testDatabase();
  service = new SocialService(fixture.db);
});
beforeEach(async () => {
  await seedAccounts(fixture.db);
  await fixture.db.query('delete from maple_voice.voice_removals');
});
afterAll(async () => {
  await fixture.db.close();
});
async function friends(a = alice, b = bob) {
  await service.command(a, { type: 'friend.request', target: b });
  const state = await service.state(b);
  await service.command(b, {
    type: 'friend.respond',
    requestId: state.requests[0].id,
    accept: true,
  });
}
async function guild() {
  return (await service.command(alice, { type: 'room.create', kind: 'guild', name: 'Maple Grove' }))
    .roomId!;
}
async function invite(roomId: string) {
  return (await service.command(alice, { type: 'room.invite', roomId })).code!;
}
async function join(roomId: string, actor = bob) {
  await service.command(actor, { type: 'room.join', code: await invite(roomId) });
}

describe('authenticated social permissions on PostgreSQL', () => {
  it('searches display names and optional character aliases, without wildcard expansion', async () => {
    expect((await service.search(alice, 'starm')).map((x) => x.id)).toEqual([bob]);
    expect((await service.search(alice, 'BOB')).map((x) => x.id)).toEqual([bob]);
    expect(await service.search(alice, '%_')).toEqual([]);
    await associate(service, bob, 'NewCharacter');
    expect((await service.search(alice, 'NewCharacter'))[0].id).toBe(bob);
  });
  it('only the recipient can accept; friendship survives renaming', async () => {
    await service.command(alice, { type: 'friend.request', target: bob });
    const id = (await service.state(bob)).requests[0].id;
    await expect(
      service.command(cara, { type: 'friend.respond', requestId: id, accept: true }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.command(alice, { type: 'friend.respond', requestId: id, accept: true }),
    ).rejects.toMatchObject({ status: 403 });
    await service.command(bob, { type: 'friend.respond', requestId: id, accept: true });
    await associate(service, bob, 'Alice');
    expect((await service.state(alice)).friends[0].id).toBe(bob);
    expect((await service.state(alice)).friends[0].display_name).toBe('Alice');
  });
  it('deduplicates simultaneous crossed friend requests and permits cancellation', async () => {
    const results = await Promise.allSettled([
      service.command(alice, { type: 'friend.request', target: bob }),
      service.command(bob, { type: 'friend.request', target: alice }),
    ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const s = await service.state(alice);
    expect(s.requests).toHaveLength(1);
    await service.command(s.requests[0].sender, {
      type: 'friend.respond',
      requestId: s.requests[0].id,
      accept: false,
    });
    expect((await service.state(alice)).requests).toHaveLength(0);
  });
  it('blocks both directions of requests, search and direct calls using IDs', async () => {
    await friends();
    await service.command(alice, { type: 'block.set', target: bob, blocked: true });
    expect((await service.state(alice)).friends).toHaveLength(0);
    expect(await service.search(bob, 'Alice')).toHaveLength(0);
    await expect(
      service.command(bob, { type: 'friend.request', target: alice }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.command(alice, { type: 'call.start', target: bob })).rejects.toMatchObject(
      { status: 403 },
    );
    expect((await service.state(alice)).blocks[0].id).toBe(bob);
    await service.command(alice, { type: 'block.set', target: bob, blocked: false });
    expect((await service.state(alice)).friends).toHaveLength(0);
  });
  it('private calls require friendship and recipient acceptance', async () => {
    await expect(service.command(alice, { type: 'call.start', target: bob })).rejects.toMatchObject(
      { status: 403 },
    );
    await friends();
    const { roomId } = await service.command(alice, { type: 'call.start', target: bob });
    expect((await service.command(alice, { type: 'call.start', target: bob })).roomId).toBe(roomId);
    await expect(service.voiceJoin(bob, roomId!, randomUUID())).rejects.toMatchObject({
      status: 403,
    });
    const invitation = (await service.state(bob)).invitations[0];
    await expect(
      service.command(cara, { type: 'room.accept', invitationId: invitation.id }),
    ).rejects.toMatchObject({ status: 404 });
    await service.command(bob, { type: 'room.accept', invitationId: invitation.id });
    await expect(service.voiceJoin(bob, roomId!, randomUUID())).resolves.toBe('Bob');
  });
  it('creates a persistent guild for any authenticated account with no characters', async () => {
    await fixture.db.query("update maple_voice.accounts set active_character_id=null,character_observation=null,character_state='unavailable' where id=$1", [alice]);
    const room = await guild();
    await join(room);
    await fixture.db.query(
      "update maple_voice.rooms set last_active=now()-interval '30 days' where id=$1",
      [room],
    );
    await service.cleanup();
    expect((await new SocialService(fixture.db).state(bob)).rooms[0].id).toBe(room);
    await expect(service.voiceJoin(bob, room, randomUUID())).resolves.toBe('Bob');
  });
  it('reuses an active map room for the same map key and expires it after inactivity', async () => {
    const first = await service.mapRoom(alice, 'maple:windia:henesys:5', 'Windia · Henesys · CH 5');
    const second = await service.mapRoom(bob, 'maple:windia:henesys:5', 'Windia · Henesys · CH 5');
    expect(second.roomId).toBe(first.roomId);
    expect((await service.state(bob)).rooms.map((room) => room.id)).toContain(first.roomId);
    await fixture.db.query(
      "update maple_voice.rooms set last_active=now()-interval '11 minutes' where id=$1",
      [first.roomId],
    );
    expect(await service.cleanup()).toBe(1);
    const renewed = await service.mapRoom(alice, 'maple:windia:henesys:5', 'Henesys');
    expect(renewed.roomId).not.toBe(first.roomId);
  });
  it('keeps otherwise identical map rooms separate by channel', async () => {
    const channelFive = await service.mapRoom(
      alice,
      'maple:windia:henesys:5',
      'Windia · Henesys · CH 5',
    );
    const channelSix = await service.mapRoom(
      bob,
      'maple:windia:henesys:6',
      'Windia · Henesys · CH 6',
    );
    expect(channelSix.roomId).not.toBe(channelFive.roomId);
  });
  it('hashes invitation secrets; revocation blocks new joins but preserves members', async () => {
    const room = await guild();
    const code = await invite(room);
    const saved = await fixture.db.query<{ token_hash: string }>(
      'select token_hash from maple_voice.invitations',
    );
    expect(saved.rows[0].token_hash).not.toContain(code);
    expect(saved.rows[0].token_hash).toHaveLength(64);
    await service.command(bob, { type: 'room.join', code: code.toLowerCase() });
    const id = (await service.details(alice, room)).invitations[0].id;
    await service.command(alice, { type: 'invite.revoke', invitationId: id });
    await expect(service.command(cara, { type: 'room.join', code })).rejects.toMatchObject({
      status: 404,
    });
    expect((await service.state(bob)).rooms).toHaveLength(1);
  });
  it('rejects expired links, nonmember details, guessed room IDs and member invites', async () => {
    const room = await guild();
    const code = await invite(room);
    await join(room);
    await expect(service.details(cara, room)).rejects.toMatchObject({ status: 403 });
    await expect(service.voiceJoin(cara, room, randomUUID())).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.command(bob, { type: 'room.invite', roomId: room })).rejects.toMatchObject(
      { status: 403 },
    );
    await fixture.db.query(
      "update maple_voice.invitations set expires_at=now()-interval '1 second'",
    );
    await expect(service.command(cara, { type: 'room.join', code })).rejects.toMatchObject({
      status: 404,
    });
  });
  it('moderators cannot promote, demote or remove peers or owner', async () => {
    const room = await guild();
    await join(room, bob);
    await join(room, cara);
    await join(room, drew);
    for (const target of [bob, cara])
      await service.command(alice, {
        type: 'member.update',
        roomId: room,
        target,
        action: 'promote',
      });
    for (const [target, action] of [
      [alice, 'remove'],
      [cara, 'remove'],
      [drew, 'promote'],
      [cara, 'demote'],
    ] as const)
      await expect(
        service.command(bob, { type: 'member.update', roomId: room, target, action }),
      ).rejects.toMatchObject({ status: 403 });
    await service.command(bob, {
      type: 'member.update',
      roomId: room,
      target: drew,
      action: 'remove',
    });
    expect((await service.details(alice, room)).members).toHaveLength(3);
  });
  it('removal revokes member access, issued invites and active voice; old links cannot restore membership', async () => {
    const room = await guild();
    const oldCode = await invite(room);
    await service.command(bob, { type: 'room.join', code: oldCode });
    await service.command(alice, {
      type: 'member.update',
      roomId: room,
      target: bob,
      action: 'promote',
    });
    const issued = (await service.command(bob, { type: 'room.invite', roomId: room })).code!;
    const session = randomUUID();
    await service.voiceJoin(bob, room, session);
    await service.command(alice, {
      type: 'member.update',
      roomId: room,
      target: bob,
      action: 'remove',
    });
    await expect(service.voiceHeartbeat(bob, room, session)).rejects.toMatchObject({ status: 403 });
    await expect(service.voiceJoin(bob, room, randomUUID())).rejects.toMatchObject({ status: 403 });
    await expect(service.command(bob, { type: 'room.join', code: oldCode })).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.command(cara, { type: 'room.join', code: issued })).rejects.toMatchObject({
      status: 404,
    });
    expect(
      (
        await fixture.db.query('select * from maple_voice.voice_removals where account_id=$1', [
          bob,
        ])
      ).rows,
    ).toHaveLength(1);
  });
  it('concurrent removal and invite acceptance cannot restore removed membership', async () => {
    const room = await guild();
    const code = await invite(room);
    await service.command(bob, { type: 'room.join', code });
    await Promise.allSettled([
      service.command(alice, {
        type: 'member.update',
        roomId: room,
        target: bob,
        action: 'remove',
      }),
      service.command(bob, { type: 'room.join', code }),
    ]);
    expect((await service.state(bob)).rooms).toHaveLength(0);
  });
  it('expires inactive party rooms and cascades membership and invitations', async () => {
    const { roomId } = await service.command(alice, {
      type: 'room.create',
      kind: 'party',
      name: 'One evening',
    });
    const code = await invite(roomId!);
    await join(roomId!);
    await fixture.db.query("update maple_voice.rooms set party_expires_at=now()-interval '1 second' where kind='party'");
    await expect(service.command(cara, { type: 'room.join', code })).rejects.toMatchObject({
      status: 404,
    });
    expect(await service.cleanup()).toBe(1);
    expect((await fixture.db.query('select * from maple_voice.memberships')).rows).toHaveLength(0);
    expect((await fixture.db.query('select * from maple_voice.invitations')).rows).toHaveLength(0);
  });
  it('voice activity extends temporary room lifetime and only one session can join', async () => {
    const { roomId } = await service.command(alice, {
      type: 'room.create',
      kind: 'party',
      name: 'Night owls',
    });
    const session = randomUUID();
    await service.voiceJoin(alice, roomId!, session);
    await expect(service.voiceJoin(alice, roomId!, randomUUID())).rejects.toMatchObject({
      status: 409,
    });
    await fixture.db.query("update maple_voice.rooms set last_active=now()-interval '23 hours'");
    await service.voiceHeartbeat(alice, roomId!, session);
    expect(await service.cleanup()).toBe(0);
    await service.voiceLeave(alice, session);
    await expect(service.voiceHeartbeat(alice, roomId!, session)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('blocks a user from accepting links issued by a blocked owner', async () => {
    const room = await guild();
    const code = await invite(room);
    await service.command(bob, { type: 'block.set', target: alice, blocked: true });
    await expect(service.command(bob, { type: 'room.join', code })).rejects.toMatchObject({
      status: 403,
    });
  });
  it('RLS is enabled on every domain table; browser roles cannot access service schema', async () => {
    const tables = await fixture.db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='maple_voice' and c.relkind='r'",
    );
    expect(tables.rows.length).toBeGreaterThan(8);
    expect(tables.rows.every((t) => t.relrowsecurity)).toBe(true);
    await expect(
      fixture.db.transaction(async (q) => {
        await q.query('set local role authenticated');
        await q.query('select * from maple_voice.accounts');
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(
      fixture.db.transaction(async (q) => {
        await q.query('set local role anon');
        await q.query(
          "insert into maple_voice.rooms values(gen_random_uuid(),'guild','Hacked',$1,now(),now())",
          [alice],
        );
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('API and signed voice grants', () => {
  function app(voiceConfigured = false, voice: VoiceProvider = noVoice) {
    return createApp({
      social: service,
      voice,
      origin: 'http://127.0.0.1:5173',
      config: {
        authConfigured: true,
        accountConfigured: true,
        voiceConfigured,
        supabaseKey: 'test',
        supabaseUrl: 'http://localhost',
      },
      authenticate: async (token) =>
        token === 'alice-token' ? { id: alice, name: 'Alice' } : null,
    });
  }
  it('rejects unauthenticated, forged and cross-origin requests', async () => {
    await request(app()).get('/api/state').expect(401);
    await request(app()).get('/api/state').set('Authorization', 'Bearer forged').expect(401);
    await request(app())
      .post('/api/commands')
      .set('Authorization', 'Bearer alice-token')
      .set('Origin', 'https://evil.example')
      .send({ type: 'room.create', kind: 'guild', name: 'No' })
      .expect(403);
  });
  it('exposes only public auth configuration and updates only the verified profile', async () => {
    const response = await request(app()).get('/api/config').expect(200);
    expect(response.body).toMatchObject({ authConfigured: true, supabaseKey: 'test' });
    expect(response.body).not.toHaveProperty('serviceRoleKey');
    expect(response.body).not.toHaveProperty('databaseUrl');

    await request(app())
      .post('/api/commands')
      .set('Authorization', 'Bearer alice-token')
      .send({ type: 'profile.save', displayName: 'Alice Updated', characters: ['MapleAlice'] })
      .expect(400);
    expect((await service.state(alice)).me.display_name).toBe('Alice');
    expect((await service.state(bob)).me.display_name).toBe('Bob');
  });
  it('uses the verified identity, never actor IDs from the request', async () => {
    await request(app())
      .post('/api/commands')
      .set('Authorization', 'Bearer alice-token')
      .send({
        type: 'room.create',
        kind: 'guild',
        name: 'Good company',
        actorId: bob,
        owner_id: bob,
      })
      .expect(200);
    expect((await service.state(alice)).rooms[0].role).toBe('owner');
    expect((await service.state(bob)).rooms).toHaveLength(0);
  });
  it('validates input and fails honestly when voice is unconfigured', async () => {
    await request(app())
      .post('/api/commands')
      .set('Authorization', 'Bearer alice-token')
      .send({ type: 'friend.request', target: 'OCR_NAME' })
      .expect(400);
    const room = await guild();
    await request(app())
      .post('/api/voice/join')
      .set('Authorization', 'Bearer alice-token')
      .send({ roomId: room, sessionId: randomUUID() })
      .expect(503);
    expect((await fixture.db.query('select * from maple_voice.voice_sessions')).rows).toHaveLength(
      0,
    );
  });
  it('issues short-lived microphone-only grants with account identity and no admin privileges', async () => {
    const provider = livekit(
      'ws://127.0.0.1:7880',
      'test-key',
      'test-secret-with-more-than-32-characters',
    );
    const { token } = await provider.token(alice, 'Different character', bob);
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    expect(payload.sub).toBe(alice);
    expect(payload.exp - payload.nbf).toBeLessThanOrEqual(60);
    expect(payload.video).toMatchObject({
      room: `mv-${bob}`,
      roomJoin: true,
      canPublishSources: ['microphone'],
      canPublishData: false,
      roomAdmin: false,
      roomRecord: false,
    });
  });
  it('uses the active character in voice grants while retaining the authenticated account', async () => {
    const provider = livekit('ws://127.0.0.1:7880', 'test-key', 'test-secret-with-more-than-32-characters');
    const room = await guild();
    await associate(service, alice, 'ProudGay');
    const response = await request(app(true, provider)).post('/api/voice/join')
      .set('Authorization', 'Bearer alice-token')
      .send({ roomId: room, sessionId: randomUUID() }).expect(200);
    const payload = JSON.parse(Buffer.from(response.body.token.split('.')[1], 'base64url').toString());
    expect(payload).toMatchObject({ sub: alice, name: 'ProudGay' });
    expect(JSON.parse(payload.metadata)).toMatchObject({ accountName: 'Player 11111111', characterName: 'ProudGay', characterSource: 'ocr', characterWorld: 'Windia', characterDetection: 'current' });
    expect(payload.video.canUpdateOwnMetadata).toBe(false);
    expect((await service.state(alice)).me.display_name).toBe('ProudGay');
  });
  it('updates only the current authenticated voice session and rejects target/account spoofing', async () => {
    const calls: unknown[][] = [];
    const provider: VoiceProvider = { ...noVoice, async updateCharacter(...args) { calls.push(args); } };
    const room = await guild();
    await join(room);
    const session = randomUUID();
    const bobSession = randomUUID();
    await associate(service, alice, 'ProudGay', session);
    await associate(service, bob, 'StarMage', bobSession);
    await service.voiceJoin(alice, room, session);
    await service.voiceJoin(bob, room, bobSession, (await service.characters.voiceIdentity(bob)).character);
    const endpoint = app(true, provider);
    const update = (body: object) => request(endpoint).post('/api/voice/character').set('Authorization', 'Bearer alice-token').send(body);
    await update({ roomId: room, sessionId: bobSession }).expect(409);
    await update({ roomId: room, sessionId: session, accountId: bob, character: { name: 'ProudGay', source: 'manual' } }).expect(400);
    await update({ roomId: room, sessionId: session, character: { name: 'ProudGay', source: 'manual' } }).expect(400);
    await update({ roomId: room, sessionId: session }).expect(200);
    expect(calls).toEqual([[alice, 'Player 11111111', room, expect.objectContaining({ name: 'ProudGay', source: 'ocr', world: 'Windia' })]]);
    const sessions = (await fixture.db.query<{ account_id: string; character_name: string }>('select account_id,character_name from maple_voice.voice_sessions')).rows;
    expect(sessions.find((s) => s.account_id === bob)?.character_name).toBe('StarMage');
    expect(sessions.find((s) => s.account_id === alice)?.character_name).toBe('ProudGay');
    await service.characters.observe(alice, { sessionId: session, sequence: 9999, status: 'unavailable' });
    await update({ roomId: room, sessionId: session }).expect(200);
    expect(calls.at(-1)).toEqual([alice, 'Player 11111111', room, expect.objectContaining({ name: 'ProudGay', detection: 'unavailable' })]);
  });
  it('keeps blocking attached to an account after its character changes', async () => {
    const room = await guild();
    await join(room);
    const session = randomUUID();
    await associate(service, bob, 'ProudGay', session);
    await service.voiceJoin(bob, room, session, (await service.characters.voiceIdentity(bob)).character);
    await associate(service, bob, 'AnotherCharacter', session);
    await service.voiceCharacter(bob, room, session, (await service.characters.voiceIdentity(bob)).character);
    await service.command(alice, { type: 'block.set', target: bob, blocked: true });
    expect((await service.state(alice)).blocks.map((person) => person.id)).toContain(bob);
    await associate(service, bob, 'DifferentAgain', session);
    await service.voiceCharacter(bob, room, session, (await service.characters.voiceIdentity(bob)).character);
    expect((await service.state(alice)).blocks.map((person) => person.id)).toContain(bob);
  });
});
