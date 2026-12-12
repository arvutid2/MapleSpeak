import type { Queryable } from './db.js';
import { AppError } from './errors.js';

export async function removeVoiceLease(q: Queryable, room: string, account: string) {
  await q.query('insert into maple_voice.voice_removals(room_id,account_id) values($1,$2) on conflict do nothing', [room, account]);
  await q.query('delete from maple_voice.voice_sessions where account_id=$1 and room_id=$2', [account, room]);
}
export async function endCall(q: Queryable, room: string, reason: string) {
  await q.query("update maple_voice.rooms set call_state='ended',call_ended_reason=$2,call_expires_at=now()+interval '5 minutes' where id=$1 and kind='call' and call_state<>'ended'", [room, reason]);
  await q.query('insert into maple_voice.voice_removals(room_id,account_id) select room_id,account_id from maple_voice.memberships where room_id=$1 on conflict do nothing', [room]);
  await q.query('delete from maple_voice.voice_sessions where room_id=$1', [room]);
  await q.query('update maple_voice.invitations set revoked=true where room_id=$1', [room]);
}
export async function refreshParty(q: Queryable, room: string) {
  // A LiveKit disconnect retains membership and counts through the reconnect
  // grace. A microphone change does not affect either membership or this count.
  const { rows } = await q.query<{ voices: number; live: number; members: number }>(`select
    (select count(*)::int from maple_voice.voice_sessions where room_id=$1 and connected_at is not null and (disconnected_at is null or disconnected_at>now()-interval '20 seconds')) as voices,
    (select count(*)::int from maple_voice.voice_sessions where room_id=$1 and connected_at is not null and disconnected_at is null) as live,
    (select count(*)::int from maple_voice.memberships where room_id=$1) as members`, [room]);
  const { voices, members, live } = rows[0];
  await q.query(`update maple_voice.rooms set
    party_activated_at=case when $4::int>=2 then coalesce(party_activated_at,now()) else party_activated_at end,
    party_expires_at=case when $4::int>=2 or (party_activated_at is not null and $2::int>=2) then null
      when $3::int=0 then least(coalesce(party_expires_at,now()+interval '20 seconds'),now()+interval '20 seconds')
      when party_activated_at is null then coalesce(party_expires_at,created_at+interval '30 minutes')
      when $2::int=0 then least(coalesce(party_expires_at,now()+interval '20 seconds'),now()+interval '20 seconds')
      else coalesce(party_expires_at,now()+interval '60 seconds') end
    where id=$1 and kind='party'`, [room, voices, members, live]);
}
export async function voiceFence(q: Queryable, actor: string, session: string, generation?: number) {
  if (generation == null) return; // Legacy service consumers; the browser controller always supplies a fence.
  const row = (await q.query<{ voice_session_id: string | null; voice_generation: string | number }>('select voice_session_id,voice_generation from maple_voice.accounts where id=$1', [actor])).rows[0];
  if (row.voice_session_id === session && generation <= Number(row.voice_generation)) throw new AppError(409, 'This voice action was superseded by a newer action.');
  if (row.voice_session_id !== session) {
    const active = await q.query("select 1 from maple_voice.voice_sessions where account_id=$1 and session_id<>$2 and last_seen>now()-interval '90 seconds'", [actor, session]);
    if (active.rows.length) throw new AppError(409, 'Voice is active in another tab. Leave it before joining here.');
  }
  await q.query('update maple_voice.accounts set voice_session_id=$2,voice_generation=$3 where id=$1', [actor, session, generation]);
}
