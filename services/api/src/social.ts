import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  commandSchema,
  temporaryAccountName,
  mapScopeKey,
  type MapVoiceScope,
  type ActiveCharacter,
  type AppState,
  type CommandResult,
  type Person,
  type RoomDetails,
  type VoiceRoom,
} from '@maple-voice/shared';
import type { Database, Queryable } from './db.js';
import { CharacterService } from './characters.js';
import { AppError } from './errors.js';
import { removeVoiceLease, endCall, refreshParty, voiceFence } from './roomLifecycle.js';
export { AppError } from './errors.js';
const deny = (message = 'You do not have permission to do that.') => new AppError(403, message);
const digest = (value: string) => createHash('sha256').update(value.toUpperCase()).digest('hex');
type Membership = {
  role: 'owner' | 'moderator' | 'member';
  kind: 'map' | 'party' | 'guild' | 'call';
  owner_id: string;
  name: string;
  call_state: string | null;
  party_activated_at: string | null;
  party_expires_at: string | null;
};
export class SocialService {
  readonly characters: CharacterService;
  constructor(readonly db: Database) { this.characters = new CharacterService(db); }
  private async locked<T>(work: (q: Queryable) => Promise<T>) {
    return this.db.transaction(async (q) => {
      await q.query('select id from maple_voice.mutation_lock for update');
      return work(q);
    });
  }
  async ensureAccount(id: string, _suggestedName: string) {
    await this.db.query(
      `insert into maple_voice.accounts(id,display_name) values($1,$2)
      on conflict(id) do update set last_seen=now()`,
      [id, temporaryAccountName(id)],
    );
  }
  private async member(q: Queryable, actor: string, room: string): Promise<Membership> {
    const { rows } = await q.query<Membership>(
      `select m.role,r.kind,r.owner_id,r.name,r.call_state,r.party_activated_at,r.party_expires_at from maple_voice.memberships m
      join maple_voice.rooms r on r.id=m.room_id where m.account_id=$1 and m.room_id=$2
      and (r.kind='guild' or (r.kind='map' and r.last_active > now()-interval '10 minutes') or (r.kind='party' and (r.party_expires_at is null or r.party_expires_at>now())) or (r.kind='call' and r.call_state<>'ended' and (r.call_expires_at is null or r.call_expires_at>now())))`,
      [actor, room],
    );
    if (!rows[0]) throw deny('This room is unavailable, expired, or you are no longer a member.');
    return rows[0];
  }
  private async blocked(q: Queryable, a: string, b: string) {
    const { rows } = await q.query(
      'select 1 from maple_voice.blocks where (blocker=$1 and blocked=$2) or (blocker=$2 and blocked=$1)',
      [a, b],
    );
    return rows.length > 0;
  }
  private async friend(q: Queryable, a: string, b: string) {
    if (a === b || (await this.blocked(q, a, b))) throw deny('That account is unavailable.');
    const { rows } = await q.query(
      'select 1 from maple_voice.friendships where a=least($1::uuid,$2::uuid) and b=greatest($1::uuid,$2::uuid)',
      [a, b],
    );
    if (!rows.length) throw deny('Add this person as a friend first.');
  }
  private async removeVoice(q: Queryable, room: string, account: string) {
    await removeVoiceLease(q, room, account);
    await refreshParty(q, room);
  }
  private async deleteRoom(q: Queryable, room: string) {
    await q.query(
      `insert into maple_voice.voice_removals(room_id,account_id) select room_id,account_id from maple_voice.memberships where room_id=$1 on conflict do nothing`,
      [room],
    );
    await q.query('delete from maple_voice.rooms where id=$1', [room]);
  }
  private async createRoom(q: Queryable, actor: string, name: string, kind: string) {
    const count = await q.query<{ count: number }>(
      'select count(*)::int as count from maple_voice.rooms where owner_id=$1',
      [actor],
    );
    if (count.rows[0].count >= 20)
      throw new AppError(409, 'You can own up to 20 rooms. Close an unused room first.');
    const roomId = randomUUID();
    await q.query('insert into maple_voice.rooms(id,kind,name,owner_id) values($1,$2,$3,$4)', [
      roomId,
      kind,
      name,
      actor,
    ]);
    await q.query("insert into maple_voice.memberships values($1,$2,'owner',now())", [
      roomId,
      actor,
    ]);
    if (kind === 'party') await q.query("update maple_voice.rooms set party_expires_at=now()+interval '30 minutes' where id=$1", [roomId]);
    return roomId;
  }
  async mapRoom(actor: string, scope: MapVoiceScope | string, legacyName?: string) {
    // The HTTP route accepts only structured scope; the string overload keeps
    // existing internal regression fixtures compatible, never client map keys.
    const key = typeof scope === 'string' ? scope : mapScopeKey(scope);
    const display = typeof scope === 'string' ? legacyName! : `${scope.world} · ${scope.mapName} · CH ${scope.channel}`;
    if (key.length < 3 || display.length < 2) throw new AppError(400, 'Map name is not readable yet.');
    return this.locked(async q => {
      const existing = await q.query<{ id: string }>(
        `select id from maple_voice.rooms where kind='map' and map_key=$1`,
        [key],
      );
      const roomId = existing.rows[0]?.id ?? randomUUID();
      if (!existing.rows[0])
        await q.query(
          `insert into maple_voice.rooms(id,kind,name,owner_id,map_key) values($1,'map',$2,$3,$4)`,
          [roomId, display, actor, key],
        );
      await q.query(
        `insert into maple_voice.memberships(room_id,account_id,role) values($1,$2,'member') on conflict do nothing`,
        [roomId, actor],
      );
      await q.query('update maple_voice.rooms set name=$2,last_active=now() where id=$1', [roomId, display]);
      return { roomId, name: display };
    });
  }
  async command(actor: string, input: unknown): Promise<CommandResult> {
    const c = commandSchema.parse(input);
    return this.locked(async (q) => {
      switch (c.type) {
        case 'friend.request': {
          if (actor === c.target || (await this.blocked(q, actor, c.target)))
            throw deny('That account is unavailable.');
          const target = await q.query('select id from maple_voice.accounts where id=$1', [
            c.target,
          ]);
          if (!target.rows.length) throw new AppError(404, 'Player not found.');
          const friends = await q.query(
            'select 1 from maple_voice.friendships where a=least($1::uuid,$2::uuid) and b=greatest($1::uuid,$2::uuid)',
            [actor, c.target],
          );
          if (friends.rows.length) throw new AppError(409, 'You are already friends.');
          const request = await q.query(
            'select 1 from maple_voice.friend_requests where least(sender,recipient)=least($1::uuid,$2::uuid) and greatest(sender,recipient)=greatest($1::uuid,$2::uuid)',
            [actor, c.target],
          );
          if (request.rows.length)
            throw new AppError(409, 'A friend request is already waiting. Check your requests.');
          await q.query(
            'insert into maple_voice.friend_requests(id,sender,recipient) values($1,$2,$3)',
            [randomUUID(), actor, c.target],
          );
          break;
        }
        case 'friend.respond': {
          const { rows } = await q.query<{ sender: string; recipient: string }>(
            'select sender,recipient from maple_voice.friend_requests where id=$1',
            [c.requestId],
          );
          const request = rows[0];
          if (!request || (request.recipient !== actor && (c.accept || request.sender !== actor)))
            throw deny();
          if (c.accept) {
            if (await this.blocked(q, actor, request.sender))
              throw deny('That account is unavailable.');
            await q.query(
              'insert into maple_voice.friendships(a,b) values(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid)) on conflict do nothing',
              [actor, request.sender],
            );
          }
          await q.query('delete from maple_voice.friend_requests where id=$1', [c.requestId]);
          break;
        }
        case 'friend.remove':
          await q.query(
            'delete from maple_voice.friendships where a=least($1::uuid,$2::uuid) and b=greatest($1::uuid,$2::uuid)',
            [actor, c.target],
          );
          break;
        case 'block.set': {
          if (actor === c.target) throw new AppError(400, 'You cannot block yourself.');
          if (!c.blocked) {
            await q.query('delete from maple_voice.blocks where blocker=$1 and blocked=$2', [
              actor,
              c.target,
            ]);
            break;
          }
          await q.query('insert into maple_voice.blocks values($1,$2) on conflict do nothing', [
            actor,
            c.target,
          ]);
          await q.query(
            'delete from maple_voice.friendships where a=least($1::uuid,$2::uuid) and b=greatest($1::uuid,$2::uuid)',
            [actor, c.target],
          );
          await q.query(
            'delete from maple_voice.friend_requests where (sender=$1 and recipient=$2) or (sender=$2 and recipient=$1)',
            [actor, c.target],
          );
          await q.query(
            'update maple_voice.invitations set revoked=true where (issuer_id=$1 and target_id=$2) or (issuer_id=$2 and target_id=$1)',
            [actor, c.target],
          );
          const calls = await q.query<{ id: string }>(
            `select r.id from maple_voice.rooms r where r.kind='call' and least(r.call_caller,r.call_recipient)=least($1::uuid,$2::uuid) and greatest(r.call_caller,r.call_recipient)=greatest($1::uuid,$2::uuid)`,
            [actor, c.target],
          );
          for (const call of calls.rows) await endCall(q, call.id, 'blocked');
          break;
        }
        case 'room.create':
          return { roomId: await this.createRoom(q, actor, c.name, c.kind) };
        case 'room.invite': {
          const m = await this.member(q, actor, c.roomId);
          if (m.kind === 'call' || (m.kind === 'guild' && m.role === 'member'))
            throw deny('Only the guild owner or a moderator can create invitations.');
          if (c.target) await this.friend(q, actor, c.target);
          const code = c.target ? null : randomBytes(10).toString('hex').toUpperCase();
          const count = await q.query<{ count: number }>(
            'select count(*)::int as count from maple_voice.invitations where room_id=$1 and not revoked and expires_at>now()',
            [c.roomId],
          );
          if (count.rows[0].count >= 30)
            throw new AppError(409, 'Revoke an old invitation before creating another.');
          await q.query(
            `insert into maple_voice.invitations(id,room_id,issuer_id,target_id,token_hash,expires_at) values($1,$2,$3,$4,$5,now()+interval '7 days')`,
            [randomUUID(), c.roomId, actor, c.target ?? null, code ? digest(code) : null],
          );
          return { code: code ?? undefined };
        }
        case 'room.join':
        case 'room.accept': {
          const condition =
            c.type === 'room.join'
              ? 'i.token_hash=$1 and i.target_id is null'
              : 'i.id=$1 and i.target_id=$2';
          const args =
            c.type === 'room.join'
              ? [digest(c.code.replace(/[\s-]/g, ''))]
              : [c.invitationId, actor];
          const { rows } = await q.query<{
            room_id: string;
            issuer_id: string;
            owner_id: string;
            kind: string;
          }>(
            `select i.room_id,i.issuer_id,r.owner_id,r.kind from maple_voice.invitations i
            join maple_voice.rooms r on r.id=i.room_id where ${condition} and not i.revoked and i.expires_at>now()
            and (r.kind='guild' or (r.kind='party' and (r.party_expires_at is null or r.party_expires_at>now())) or (r.kind='call' and r.call_state='ringing' and r.call_expires_at>now()))`,
            args,
          );
          const invite = rows[0];
          if (!invite)
            throw new AppError(
              404,
              'This invitation is invalid, revoked, or expired. Ask for a new one.',
            );
          if (
            (await this.blocked(q, actor, invite.issuer_id)) ||
            (await this.blocked(q, actor, invite.owner_id))
          )
            throw deny('This invitation is unavailable.');
          const removed = await q.query(
            'select 1 from maple_voice.removals where room_id=$1 and account_id=$2',
            [invite.room_id, actor],
          );
          if (removed.rows.length) throw deny('You have been removed from this community.');
          const members = await q.query<{ count: number }>(
            'select count(*)::int as count from maple_voice.memberships where room_id=$1',
            [invite.room_id],
          );
          if (members.rows[0].count >= 200)
            throw new AppError(409, 'This community has reached its 200-member limit.');
          await q.query(
            "insert into maple_voice.memberships(room_id,account_id,role) values($1,$2,'member') on conflict do nothing",
            [invite.room_id, actor],
          );
          await q.query('update maple_voice.rooms set last_active=now() where id=$1', [
            invite.room_id,
          ]);
          if (c.type === 'room.accept')
            await q.query('update maple_voice.invitations set revoked=true where id=$1', [
              c.invitationId,
            ]);
          if (invite.kind === 'call') {
            await q.query("update maple_voice.rooms set call_state='accepted',call_expires_at=now()+interval '30 seconds' where id=$1", [invite.room_id]);
          }
          await refreshParty(q, invite.room_id);
          return { roomId: invite.room_id };
        }
        case 'room.decline': {
          const call = (await q.query<{ room_id: string }>("select i.room_id from maple_voice.invitations i join maple_voice.rooms r on r.id=i.room_id where i.id=$1 and i.target_id=$2 and r.kind='call'", [c.invitationId, actor])).rows[0];
          if (call) await endCall(q, call.room_id, 'declined');
          await q.query(
            'update maple_voice.invitations set revoked=true where id=$1 and target_id=$2',
            [c.invitationId, actor],
          );
          break;
        }
        case 'invite.revoke': {
          const { rows } = await q.query<{ room_id: string; issuer_id: string }>(
            'select room_id,issuer_id from maple_voice.invitations where id=$1',
            [c.invitationId],
          );
          if (!rows[0]) throw new AppError(404, 'Invitation not found.');
          const m = await this.member(q, actor, rows[0].room_id);
          if (m.role === 'member' && (m.kind === 'guild' || rows[0].issuer_id !== actor))
            throw deny();
          await q.query('update maple_voice.invitations set revoked=true where id=$1', [
            c.invitationId,
          ]);
          break;
        }
        case 'member.update': {
          const m = await this.member(q, actor, c.roomId);
          if (m.kind === 'call') throw deny('End the private call instead.');
          const target = await this.member(q, c.target, c.roomId);
          if (c.target === actor || target.role === 'owner' || m.role === 'member') throw deny();
          if (c.action === 'remove') {
            if (m.role === 'moderator' && target.role !== 'member')
              throw deny('Moderators can only remove regular members.');
            await q.query('insert into maple_voice.removals values($1,$2) on conflict do nothing', [
              c.roomId,
              c.target,
            ]);
            await q.query(
              'delete from maple_voice.memberships where room_id=$1 and account_id=$2',
              [c.roomId, c.target],
            );
            await q.query(
              'update maple_voice.invitations set revoked=true where room_id=$1 and (issuer_id=$2 or target_id=$2)',
              [c.roomId, c.target],
            );
            await this.removeVoice(q, c.roomId, c.target);
          } else {
            if (m.role !== 'owner' || m.kind !== 'guild')
              throw deny('Only the guild owner can change moderator permissions.');
            await q.query(
              'update maple_voice.memberships set role=$3 where room_id=$1 and account_id=$2',
              [c.roomId, c.target, c.action === 'promote' ? 'moderator' : 'member'],
            );
            if (c.action === 'demote')
              await q.query(
                'update maple_voice.invitations set revoked=true where room_id=$1 and issuer_id=$2',
                [c.roomId, c.target],
              );
          }
          break;
        }
        case 'room.leave': {
          const m = await this.member(q, actor, c.roomId);
          if (m.kind === 'call') { await endCall(q, c.roomId, 'ended'); break; }
          if (m.role === 'owner' && m.kind !== 'party') throw new AppError(409, 'As the owner, close the room instead.');
          await q.query('delete from maple_voice.memberships where room_id=$1 and account_id=$2', [
            c.roomId,
            actor,
          ]);
          if (m.role === 'owner' && m.kind === 'party') {
            const next = (await q.query<{ account_id: string }>('select account_id from maple_voice.memberships where room_id=$1 order by joined_at,account_id limit 1', [c.roomId])).rows[0];
            if (next) {
              await q.query("update maple_voice.memberships set role='owner' where room_id=$1 and account_id=$2", [c.roomId, next.account_id]);
              await q.query('update maple_voice.rooms set owner_id=$2 where id=$1', [c.roomId, next.account_id]);
            }
          }
          await q.query(
            'update maple_voice.invitations set revoked=true where room_id=$1 and issuer_id=$2',
            [c.roomId, actor],
          );
          await this.removeVoice(q, c.roomId, actor);
          break;
        }
        case 'room.delete': {
          const m = await this.member(q, actor, c.roomId);
          if (m.role !== 'owner') throw deny();
          await this.deleteRoom(q, c.roomId);
          break;
        }
        case 'call.start': {
          await this.friend(q, actor, c.target);
          const expired = (await q.query<{ id: string }>("select id from maple_voice.rooms where kind='call' and call_state in ('ringing','accepted') and call_expires_at<=now() and (call_caller=any($1::uuid[]) or call_recipient=any($1::uuid[]))", [[actor,c.target]])).rows;
          for (const call of expired) await endCall(q, call.id, 'missed');
          if (!(await q.query("select 1 from maple_voice.accounts where id=$1 and last_seen>now()-interval '90 seconds'", [c.target])).rows.length) throw new AppError(409, 'This friend is offline. Try again when they return.');
          const existing = await q.query<{ id: string }>(
            `select r.id from maple_voice.rooms r where r.kind='call' and r.call_state in ('ringing','accepted') and (r.call_expires_at is null or r.call_expires_at>now())
             and least(r.call_caller,r.call_recipient)=least($1::uuid,$2::uuid) and greatest(r.call_caller,r.call_recipient)=greatest($1::uuid,$2::uuid) limit 1`,
            [actor, c.target],
          );
          if (existing.rows[0]) return { roomId: existing.rows[0].id };
          if ((await q.query("select 1 from maple_voice.rooms where kind='call' and call_state in ('ringing','accepted') and (call_expires_at is null or call_expires_at>now()) and (call_caller=any($1::uuid[]) or call_recipient=any($1::uuid[]))", [[actor, c.target]])).rows.length) throw new AppError(409, 'One of these accounts already has an active call.');
          const roomId = await this.createRoom(q, actor, 'Private call', 'call');
          await q.query("update maple_voice.rooms set call_caller=$2,call_recipient=$3,call_state='ringing',call_expires_at=now()+interval '60 seconds' where id=$1", [roomId, actor, c.target]);
          await q.query(
            `insert into maple_voice.invitations(id,room_id,issuer_id,target_id,expires_at) values($1,$2,$3,$4,now()+interval '60 seconds')`,
            [randomUUID(), roomId, actor, c.target],
          );
          return { roomId };
        }
        case 'call.end': {
          const call = await q.query("select 1 from maple_voice.rooms where id=$1 and kind='call' and (call_caller=$2 or call_recipient=$2)", [c.roomId, actor]);
          if (!call.rows.length) throw deny();
          await endCall(q, c.roomId, 'ended');
          break;
        }
      }
      return {};
    });
  }
  async search(actor: string, query: string): Promise<Person[]> {
    const term = query.trim();
    if (term.length < 2 || term.length > 64) return [];
    // strpos treats %, _ and backslashes literally, unlike unescaped LIKE patterns.
    return (
      await this.db.query<Person>(
        `select a.* from maple_voice.public_people a where a.id<>$1 and (strpos(lower(a.display_name),lower($2))>0
        or exists(select 1 from unnest(a.characters) c where strpos(lower(c),lower($2))>0))
      and not exists(select 1 from maple_voice.blocks b where (b.blocker=$1 and b.blocked=a.id) or (b.blocker=a.id and b.blocked=$1))
      order by lower(a.display_name),a.id limit 20`,
        [actor, term],
      )
    ).rows;
  }
  async state(actor: string): Promise<AppState> {
    const q = this.db;
    const me = (
      await q.query<Person>(
        'select * from maple_voice.public_people where id=$1',
        [actor],
      )
    ).rows[0];
    const friends = (
      await q.query<Person>(
        `select a.* from maple_voice.friendships f
      join maple_voice.public_people a on a.id=case when f.a=$1 then f.b else f.a end where f.a=$1 or f.b=$1 order by a.display_name`,
        [actor],
      )
    ).rows;
    const requests = (
      await q.query<AppState['requests'][number]>(
        `select f.id,f.sender,f.recipient,a.display_name,a.characters from maple_voice.friend_requests f
      join maple_voice.public_people a on a.id=case when f.sender=$1 then f.recipient else f.sender end where f.sender=$1 or f.recipient=$1 order by f.created_at desc`,
        [actor],
      )
    ).rows;
    const rooms = (
      await q.query<VoiceRoom>(
        `select r.id,r.kind,r.name,m.role,r.party_activated_at,r.party_expires_at,(select count(*)::int from maple_voice.memberships x where x.room_id=r.id) as member_count
      from maple_voice.rooms r join maple_voice.memberships m on m.room_id=r.id where m.account_id=$1 and (r.kind='guild' or (r.kind='map' and r.last_active>now()-interval '10 minutes') or (r.kind='party' and (r.party_expires_at is null or r.party_expires_at>now())) or (r.kind='call' and r.call_state in ('ringing','accepted') and (r.call_expires_at is null or r.call_expires_at>now()))) order by r.created_at`,
        [actor],
      )
    ).rows;
    const invitations = (
      await q.query<AppState['invitations'][number]>(
        `select i.id,i.room_id,r.name,r.kind,a.display_name,i.expires_at from maple_voice.invitations i
      join maple_voice.rooms r on r.id=i.room_id join maple_voice.public_people a on a.id=i.issuer_id where i.target_id=$1 and not i.revoked and i.expires_at>now()
      and (r.kind='guild' or r.last_active>now()-interval '24 hours') order by i.created_at desc`,
        [actor],
      )
    ).rows;
    const blocks = (
      await q.query<Person>(
        'select a.* from maple_voice.public_people a join maple_voice.blocks b on b.blocked=a.id where b.blocker=$1',
        [actor],
      )
    ).rows;
    const calls = (await q.query<AppState['calls'][number]>(`select r.id,r.call_caller as caller_id,r.call_recipient as recipient_id,p.display_name,
      r.call_state as state,r.call_expires_at as expires_at,r.call_ended_reason as ended_reason,
      (select i.id from maple_voice.invitations i where i.room_id=r.id and i.target_id=$1 and not i.revoked limit 1) as invitation_id
      from maple_voice.rooms r join maple_voice.public_people p on p.id=case when r.call_caller=$1 then r.call_recipient else r.call_caller end
      where r.kind='call' and (r.call_caller=$1 or r.call_recipient=$1) order by r.created_at desc limit 10`, [actor])).rows;
    return { me, friends, requests, rooms, invitations, blocks, calls, characterIdentity: (await this.characters.profile(actor)).identity };
  }
  async details(actor: string, room: string): Promise<RoomDetails> {
    return this.locked(async (q) => {
      const m = await this.member(q, actor, room);
      const members = (
        await q.query<RoomDetails['members'][number]>(
          `select a.*,m.role from maple_voice.memberships m join maple_voice.public_people a on a.id=m.account_id where m.room_id=$1 order by m.joined_at`,
          [room],
        )
      ).rows;
      const invitations = (
        await q.query<RoomDetails['invitations'][number]>(
          `select id,target_id,expires_at,revoked from maple_voice.invitations where room_id=$1
        and (issuer_id=$2 or $3) and not revoked and expires_at>now() order by created_at desc`,
          [room, actor, m.role !== 'member'],
        )
      ).rows;
      return {
        room: { id: room, name: m.name, kind: m.kind, role: m.role, member_count: members.length,party_activated_at:m.party_activated_at,party_expires_at:m.party_expires_at },
        members,
        invitations,
      };
    });
  }
  async voiceJoin(actor: string, room: string, session: string, character: ActiveCharacter | null = null, generation?: number) {
    return this.locked(async (q) => {
      const membership = await this.member(q, actor, room);
      if (membership.kind === 'call' && membership.call_state !== 'accepted') throw deny('Wait for your friend to accept the call.');
      await voiceFence(q, actor, session, generation);
      const active = await q.query<{ room_id: string; session_id: string }>(
        "select room_id,session_id from maple_voice.voice_sessions where account_id=$1 and last_seen>now()-interval '90 seconds'",
        [actor],
      );
      if (
        active.rows[0] &&
        (active.rows[0].session_id !== session || (generation == null && active.rows[0].room_id !== room))
      )
        throw new AppError(
          409,
          'You are already in voice in another room or tab. Leave that call first.',
        );
      if (active.rows[0] && active.rows[0].room_id !== room) {
        const old = active.rows[0].room_id;
        const kind = (await q.query<{ kind: string }>('select kind from maple_voice.rooms where id=$1', [old])).rows[0]?.kind;
        if (kind === 'call') await endCall(q, old, 'switched');
        else await this.removeVoice(q, old, actor);
      }
      await q.query('delete from maple_voice.voice_removals where account_id=$1 and room_id=$2', [
        actor,
        room,
      ]);
      await q.query(
        `insert into maple_voice.voice_sessions(account_id,room_id,session_id,character_name,character_source,generation) values($1,$2,$3,$4,$5,$6)
         on conflict(account_id) do update set room_id=$2,session_id=$3,character_name=$4,character_source=$5,generation=$6,last_seen=now(),issued_at=now(),connected_at=null,disconnected_at=null,map_unavailable_at=null`,
        [actor, room, session, character?.name ?? null, character?.source ?? null, generation ?? 0],
      );
      await q.query('update maple_voice.rooms set last_active=now() where id=$1', [room]);
      return (
        await q.query<{ display_name: string }>(
          'select display_name from maple_voice.public_people where id=$1',
          [actor],
        )
      ).rows[0].display_name;
    });
  }
  async voiceHeartbeat(actor: string, room: string, session: string) {
    return this.locked(async (q) => {
      await this.member(q, actor, room);
      const { rows } = await q.query(
        'update maple_voice.voice_sessions set last_seen=now() where account_id=$1 and room_id=$2 and session_id=$3 returning account_id',
        [actor, room, session],
      );
      if (!rows.length) throw new AppError(409, 'Your voice session has ended. Rejoin the room.');
      await q.query('update maple_voice.rooms set last_active=now() where id=$1', [room]);
    });
  }
  async voiceCharacter(actor: string, room: string, session: string, character: ActiveCharacter | null) {
    return this.locked(async (q) => {
      await this.member(q, actor, room);
      const { rows } = await q.query<{ display_name: string }>(
        `update maple_voice.voice_sessions v set character_name=$4,character_source=$5
         from maple_voice.public_people a where v.account_id=$1 and v.room_id=$2 and v.session_id=$3
         and a.id=v.account_id returning a.display_name`,
        [actor, room, session, character?.name ?? null, character?.source ?? null],
      );
      if (!rows.length) throw new AppError(409, 'Your voice session has ended. Rejoin the room.');
      return rows[0].display_name;
    });
  }
  async voiceLeave(actor: string, session: string, generation?: number, room?: string) {
    await this.locked(async (q) => {
      await voiceFence(q, actor, session, generation);
      const { rows } = await q.query<{ room_id: string }>(
        'select room_id from maple_voice.voice_sessions where account_id=$1 and session_id=$2',
        [actor, session],
      );
      if (rows[0] && (!room || rows[0].room_id === room)) {
        const id = rows[0].room_id;
        const kind = (await q.query<{ kind: string }>('select kind from maple_voice.rooms where id=$1', [id])).rows[0]?.kind;
        if (kind === 'call') await endCall(q, id, 'ended');
        else await this.removeVoice(q, id, actor);
      }
    });
  }
  async adoptDisconnectedSession(actor: string, previous: string, next: string) {
    await this.locked(async(q)=>{
      const adopted=await q.query('update maple_voice.voice_sessions set session_id=$3,generation=0 where account_id=$1 and session_id=$2 returning account_id',[actor,previous,next]);
      if(adopted.rows.length)await q.query('update maple_voice.accounts set voice_session_id=$2,voice_generation=0 where id=$1',[actor,next]);
    });
  }
  async abortVoiceJoin(actor: string, session: string, room: string, generation?: number) {
    await this.locked(async(q)=>{
      const active=await q.query('select 1 from maple_voice.voice_sessions where account_id=$1 and session_id=$2 and room_id=$3 and ($4::bigint is null or generation=$4)',[actor,session,room,generation??null]);
      if(active.rows.length)await this.removeVoice(q,room,actor);
    });
  }
  async mapAvailability(actor: string, room: string, session: string, available: boolean, generation?: number) {
    await this.db.query(`update maple_voice.voice_sessions v set map_unavailable_at=case when $4 then null else coalesce(map_unavailable_at,now()) end
      from maple_voice.rooms r where r.id=v.room_id and r.kind='map' and v.account_id=$1 and v.room_id=$2 and v.session_id=$3 and ($5::bigint is null or v.generation=$5)`, [actor, room, session, available,generation ?? null]);
  }
  async reconcilePresence(present: Array<{ roomId: string; accountId: string }>) {
    await this.locked(async (q) => {
      const leases = (await q.query<{ account_id: string; room_id: string }>('select account_id,room_id from maple_voice.voice_sessions')).rows;
      const actual = new Set(present.map((p) => `${p.roomId}:${p.accountId}`));
      for (const lease of leases) {
        if (actual.has(`${lease.room_id}:${lease.account_id}`)) await q.query('update maple_voice.voice_sessions set connected_at=coalesce(connected_at,now()),disconnected_at=null,last_seen=now() where account_id=$1 and room_id=$2', [lease.account_id, lease.room_id]);
        else await q.query('update maple_voice.voice_sessions set disconnected_at=coalesce(disconnected_at,now()) where account_id=$1 and room_id=$2', [lease.account_id, lease.room_id]);
      }
      const expired = (await q.query<{ account_id: string; room_id: string; kind: string }>(`select v.account_id,v.room_id,r.kind from maple_voice.voice_sessions v join maple_voice.rooms r on r.id=v.room_id
        where (v.disconnected_at<=now()-interval '20 seconds') or (v.map_unavailable_at<=now()-interval '3 seconds')`)).rows;
      for (const lease of expired) {
        if (lease.kind === 'call') await endCall(q, lease.room_id, 'disconnected');
        else await this.removeVoice(q, lease.room_id, lease.account_id);
      }
      await q.query(`update maple_voice.rooms r set call_expires_at=null where kind='call' and call_state='accepted'
        and (select count(*) from maple_voice.voice_sessions v where v.room_id=r.id and v.connected_at is not null and v.disconnected_at is null)=2`);
      const parties = (await q.query<{ id: string }>("select id from maple_voice.rooms where kind='party'")).rows;
      for (const party of parties) await refreshParty(q, party.id);
    });
  }
  async cleanup() {
    return this.locked(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        "select id from maple_voice.rooms where (kind='map' and last_active<=now()-interval '10 minutes') or (kind='party' and party_expires_at<=now()) or (kind='call' and call_state='ended' and call_expires_at<=now())",
      );
      for (const row of rows) await this.deleteRoom(q, row.id);
      const calls = (await q.query<{ id: string; call_state: string }>("select id,call_state from maple_voice.rooms where kind='call' and call_state in ('ringing','accepted') and call_expires_at<=now()")).rows;
      for (const call of calls) await endCall(q, call.id, call.call_state === 'ringing' ? 'missed' : 'unavailable');
      await q.query("delete from maple_voice.invitations where expires_at<now()-interval '7 days'");
      return rows.length;
    });
  }
}
