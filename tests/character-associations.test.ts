import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { SocialService } from '../services/api/src/social.js';
import { createApp } from '../services/api/src/app.js';
import { noVoice } from '../services/api/src/voice.js';
import { accounts, seedAccounts, testDatabase } from './support/database.js';
import { associate } from './support/characters.js';

let fixture: Awaited<ReturnType<typeof testDatabase>>;
let service: SocialService;
const { alice, bob } = accounts;
beforeAll(async () => { fixture = await testDatabase(); service = new SocialService(fixture.db); });
beforeEach(async () => { await seedAccounts(fixture.db); });
afterAll(async () => fixture.db.close());

describe('saved OCR character associations (state fixtures, not OCR accuracy tests)', () => {
  it('creates a temporary identity for a new Google account and requires explicit observed-character confirmation', async () => {
    const user = randomUUID();
    await fixture.db.query('insert into auth.users values($1)', [user]);
    await service.ensureAccount(user, 'Private Google Full Name');
    const before = await service.state(user);
    expect(before.me.display_name).toBe(`Player ${user.slice(0, 8).toUpperCase()}`);
    expect(JSON.stringify(before)).not.toContain('Private Google');
    const sessionId = randomUUID();
    await service.characters.begin(user, sessionId);
    const seen = await service.characters.observe(user, { sessionId, sequence: 1, status: 'current', name: 'ProudGay', world: 'Windia', frameId: 10, capturedAt: 100 });
    expect(seen.identity.active).toBeNull();
    expect(seen.identity.pending).toMatchObject({ name: 'ProudGay', world: 'Windia' });
    const saved = await service.characters.confirm(user, sessionId, seen.identity.pending!.observationId);
    expect(saved.identity.active).toMatchObject({ name: 'ProudGay', world: 'Windia', detection: 'current', source: 'ocr' });
    expect(saved.person.id).toBe(user);
    expect(saved.person.display_name).toBe('ProudGay');
    expect((await service.characters.confirm(user, sessionId, seen.identity.pending!.observationId)).identity.active?.id).toBe(saved.identity.active!.id);
  });
  it('restores a saved character automatically, but never activates a previous character just by starting a new session', async () => {
    await associate(service, alice, 'ProudGay');
    const sessionId = randomUUID();
    const started = await service.characters.begin(alice, sessionId);
    expect(started.identity.active).toBeNull();
    expect(started.identity.lastActive?.name).toBe('ProudGay');
    const restored = await service.characters.observe(alice, { sessionId, sequence: 1, status: 'current', name: 'ProudGay', world: 'Windia', frameId: 20, capturedAt: 200 });
    expect(restored.identity.active?.name).toBe('ProudGay');
    expect(restored.identity.pending).toBeNull();
  });
  it('switches A → B → A among saved characters without changing account ID; an unknown name requires confirmation', async () => {
    const sessionId = randomUUID();
    await associate(service, alice, 'ProudGay', sessionId);
    await associate(service, alice, 'MasterPaint', sessionId);
    for (const [sequence, name] of [[1000, 'ProudGay'], [1001, 'MasterPaint'], [1002, 'ProudGay']] as const) {
      const result = await service.characters.observe(alice, { sessionId, sequence, status: 'current', name, world: 'Windia', frameId: sequence, capturedAt: sequence * 100 });
      expect(result.identity.active?.name).toBe(name);
      expect(result.person.id).toBe(alice);
      expect(result.identity.pending).toBeNull();
    }
    const unknown = await service.characters.observe(alice, { sessionId, sequence: 1003, status: 'current', name: 'NewAdventurer', world: 'Windia', frameId: 1003, capturedAt: 100300 });
    expect(unknown.identity.active).toBeNull();
    expect(unknown.identity.pending?.name).toBe('NewAdventurer');
    expect(unknown.person.identity_kind).toBe('temporary');
  });
  it('preserves the associated name during transient OCR errors and unavailability while labelling live detection', async () => {
    const sessionId = randomUUID();
    await associate(service, alice, 'ProudGay', sessionId);
    const pending = await service.characters.observe(alice, { sessionId, sequence: 1000, status: 'pending' });
    expect(pending.identity.active).toMatchObject({ name: 'ProudGay', detection: 'pending' });
    expect(pending.identity.pending).toBeNull();
    const unavailable = await service.characters.observe(alice, { sessionId, sequence: 1001, status: 'unavailable' });
    expect(unavailable.identity.active).toMatchObject({ name: 'ProudGay', detection: 'unavailable' });
    expect(unavailable.identity.associations.map((c) => c.name)).toContain('ProudGay');
    expect(unavailable.person.character_state).toBe('unavailable');
  });
  it('does not refresh old frames or allow old events or stale confirmations to override newer evidence', async () => {
    const sessionId = randomUUID();
    await service.characters.begin(alice, sessionId);
    const input = { sessionId, sequence: 1000, status: 'current' as const, name: 'ProudGay', world: 'Windia' as const, frameId: 1000, capturedAt: 100000 };
    const first = await service.characters.observe(alice, input);
    const duplicate = await service.characters.observe(alice, { ...input, sequence: 1001 });
    expect(duplicate.identity.revision).toBe(first.identity.revision);
    await service.characters.observe(alice, { ...input, sequence: 1002, frameId: 1002, capturedAt: 100200, name: 'MasterPaint' });
    await expect(service.characters.confirm(alice, sessionId, first.identity.pending!.observationId)).rejects.toMatchObject({ status: 409 });
    const old = await service.characters.observe(alice, { ...input, sequence: 1001 });
    expect(old.identity.pending?.name).toBe('MasterPaint');
    await fixture.db.query("update maple_voice.accounts set character_observed_at=now()-interval '1 minute' where id=$1", [alice]);
    await expect(service.characters.confirm(alice, sessionId, old.identity.pending!.observationId)).rejects.toMatchObject({ status: 409 });
  });
  it('allows a restarted helper with a fresh timestamp and reset frame counter', async () => {
    const sessionId = randomUUID();
    await associate(service, alice, 'ProudGay', sessionId);
    await service.characters.observe(alice, { sessionId, sequence: 1000, status: 'current', name: 'ProudGay', world: 'Windia', frameId: 100000, capturedAt: 10000000 });
    const result = await service.characters.observe(alice, { sessionId, sequence: 1001, status: 'current', name: 'ProudGay', world: 'Windia', frameId: 2, capturedAt: 10000001 });
    expect(result.identity.active?.name).toBe('ProudGay');
  });
  it('keeps duplicate claims separate and discloses a conflict without exclusive ownership claims', async () => {
    const first = await associate(service, alice, 'ProudGay');
    const second = await associate(service, bob, 'ProudGay');
    expect(second.identity.active?.conflict).toBe(true);
    expect((await service.characters.profile(alice)).identity.active?.conflict).toBe(true);
    expect(first.identity.active?.id).not.toBe(second.identity.active?.id);
    expect((await service.state(alice)).me.id).toBe(alice);
    expect((await service.state(bob)).me.id).toBe(bob);
    const separateWorld = await associate(service, bob, 'ProudGay', randomUUID(), 'Zenith');
    expect(separateWorld.identity.active?.conflict).toBe(false);
  });
  it('requires the current account and session nonce, and rejects typed nickname/identity overrides', async () => {
    const app = createApp({ social: service, voice: noVoice, origin: 'http://127.0.0.1:5173', config: { authConfigured: true, accountConfigured: true, voiceConfigured: true, supabaseUrl: '', supabaseKey: '' }, authenticate: async (token) => ({ id: token === 'bob' ? bob : alice, name: 'Private Google Name' }) });
    const sessionId = randomUUID();
    const result = await service.characters.begin(alice, sessionId);
    expect(result.person.id).toBe(alice);
    const seen = await service.characters.observe(alice, { sessionId, sequence: 1000, status: 'current', name: 'ProudGay', world: 'Windia', frameId: 1000, capturedAt: 100000 });
    await request(app).post('/api/characters/confirm').set('Authorization', 'Bearer bob').send({ sessionId, observationId: seen.identity.pending!.observationId }).expect(409);
    await request(app).post('/api/characters/confirm').set('Authorization', 'Bearer alice').send({ sessionId, observationId: seen.identity.pending!.observationId, name: 'ForgedNickname' }).expect(400);
    await request(app).post('/api/characters/observe').set('Authorization', 'Bearer alice').send({ sessionId, sequence: 1001, status: 'current', name: 'ForgedNickname', world: 'Windia', source: 'manual' }).expect(400);
    await request(app).post('/api/commands').set('Authorization', 'Bearer alice').send({ type: 'profile.save', displayName: 'ForgedNickname', characters: [] }).expect(400);
    const room = (await service.command(alice, { type: 'room.create', kind: 'party', name: 'Test' })).roomId;
    await request(app).post('/api/voice/join').set('Authorization', 'Bearer alice').send({ roomId: room, sessionId, character: { name: 'ForgedNickname', source: 'manual' } }).expect(400);
  });
  it('enforces association and block ownership with real PostgreSQL RLS even if grants are extended', async () => {
    const own = (await service.characters.profile(alice)).identity.associations[0];
    const other = (await service.characters.profile(bob)).identity.associations[0];
    await service.command(bob, { type: 'block.set', target: alice, blocked: true });
    await fixture.db.transaction(async (q) => {
      // Temporarily extend grants to exercise policies themselves, not just ACL
      // denial. Production deliberately keeps these tables service-only.
      await q.query('grant usage on schema maple_voice to authenticated');
      await q.query('grant select,update,insert,delete on maple_voice.character_associations,maple_voice.blocks to authenticated');
      await q.query(`set local role authenticated`);
      await q.query("select set_config('request.jwt.claim.sub',$1,true)", [alice]);
      const visible = await q.query<{ id: string }>('select id from maple_voice.character_associations');
      expect(visible.rows.map((r) => r.id)).toContain(own.id);
      expect(visible.rows.map((r) => r.id)).not.toContain(other.id);
      expect((await q.query('update maple_voice.character_associations set name=$2 where id=$1 returning id', [other.id, 'Hijacked'])).rows).toHaveLength(0);
      expect((await q.query('delete from maple_voice.blocks where blocker=$1 returning blocker', [bob])).rows).toHaveLength(0);
      await q.query('reset role');
      await q.query('revoke all on maple_voice.character_associations,maple_voice.blocks from authenticated');
      await q.query('revoke usage on schema maple_voice from authenticated');
    });
    await expect(fixture.db.transaction(async (q) => {
      await q.query('grant usage on schema maple_voice to authenticated');
      await q.query('grant insert on maple_voice.character_associations to authenticated');
      await q.query('set local role authenticated');
      await q.query("select set_config('request.jwt.claim.sub',$1,true)", [alice]);
      await q.query("insert into maple_voice.character_associations(account_id,name,world) values($1,'Hijacked','Windia')", [bob]);
    })).rejects.toThrow(/row-level security/);
    expect((await service.characters.profile(bob)).identity.associations.some((c) => c.name === 'Hijacked')).toBe(false);
  });
  it('cannot attach another account’s saved character as the active association', async () => {
    const other = (await service.characters.profile(bob)).identity.associations[0];
    await expect(fixture.db.query('update maple_voice.accounts set active_character_id=$2 where id=$1', [alice, other.id])).rejects.toThrow(/foreign key/);
    expect((await service.characters.profile(alice)).identity.active?.name).toBe('Alice');
  });
});
