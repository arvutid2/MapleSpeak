import { randomUUID } from 'node:crypto';
import { temporaryAccountName, type ActiveCharacter, type CharacterAssociation, type CharacterIdentityResponse, type CharacterObservation, type Person } from '@maple-voice/shared';
import type { Database, Queryable } from './db.js';
import { AppError } from './errors.js';

type Observation = CharacterObservation & { observationId?: string; establishedCharacterId?: string | null };
type Account = { active_character_id: string | null; character_state: 'current' | 'pending' | 'needs_confirmation' | 'unavailable'; fresh: boolean; character_observation: Observation | null; character_revision: string | number };

export class CharacterService {
  constructor(private readonly db: Database) {}
  private async locked<T>(actor: string, work: (q: Queryable, row: Account) => Promise<T>) {
    return this.db.transaction(async (q) => {
      // Same lock/order as existing social mutations; never lock other users by name.
      await q.query('select id from maple_voice.mutation_lock for update');
      const { rows } = await q.query<Account>(`select active_character_id,character_state,character_observation,character_revision,
        character_observed_at>now()-interval '45 seconds' as fresh from maple_voice.accounts where id=$1 for update`, [actor]);
      if (!rows[0]) throw new AppError(404, 'Account unavailable.');
      return work(q, rows[0]);
    });
  }
  async profile(actor: string, q: Queryable = this.db): Promise<CharacterIdentityResponse> {
    const account = (await q.query<Account>(`select active_character_id,character_state,character_observation,character_revision,
      character_observed_at>now()-interval '45 seconds' as fresh from maple_voice.accounts where id=$1`, [actor])).rows[0];
    const associations = (await q.query<CharacterAssociation>(`select c.id,c.name,c.world,c.confirmed_at as "confirmedAt",
      exists(select 1 from maple_voice.character_associations other where other.account_id<>c.account_id and other.world=c.world and lower(other.name)=lower(c.name)) as conflict
      from maple_voice.character_associations c where c.account_id=$1 order by c.confirmed_at,c.id`, [actor])).rows;
    const lastActive = associations.find((c) => c.id === account?.active_character_id) ?? null;
    const detection = account?.fresh ? account.character_state : 'unavailable';
    const observation = account?.character_observation;
    const conflict = observation?.name && observation?.world ? (await q.query(`select 1 from maple_voice.character_associations where account_id<>$1 and world=$2 and lower(name)=lower($3) limit 1`, [actor, observation.world, observation.name])).rows.length > 0 : false;
    const person = (await q.query<Person>('select * from maple_voice.public_people where id=$1', [actor])).rows[0];
    return { person, identity: {
      revision: Number(account?.character_revision ?? 0), associations, lastActive, detection,
      active: detection !== 'needs_confirmation' && lastActive && observation?.establishedCharacterId === lastActive.id ? { ...lastActive, source: 'ocr', detection } : null,
      pending: detection === 'needs_confirmation' && observation?.observationId && observation.name && observation.world
        ? { observationId: observation.observationId, name: observation.name, world: observation.world, conflict } : null,
    } };
  }
  async begin(actor: string, sessionId: string) {
    await this.locked(actor, async (q, account) => {
      if (account.character_observation?.sessionId === sessionId) return;
      const voice = await q.query<{ session_id: string }>("select session_id from maple_voice.voice_sessions where account_id=$1 and last_seen>now()-interval '90 seconds'", [actor]);
      if (voice.rows[0] && voice.rows[0].session_id !== sessionId) throw new AppError(409, 'Leave voice in the other tab before activating this character session.');
      await q.query(`update maple_voice.accounts set character_state='unavailable',character_observed_at=null,character_observation=$2,character_revision=character_revision+1 where id=$1`, [actor, JSON.stringify({ sessionId, sequence: 0, status: 'unavailable' })]);
    });
    return this.profile(actor);
  }
  async observe(actor: string, input: CharacterObservation) {
    await this.locked(actor, async (q, account) => {
      const previous = account.character_observation;
      if (!previous || previous.sessionId !== input.sessionId) throw new AppError(409, 'Start this character detection session again.');
      if (input.sequence <= previous.sequence) return; // late responses cannot roll identity back
      if (input.status !== 'current') {
        // A transient pending spelling may not erase the association or rename
        // the player. It is labelled pending; no new association is activated.
        await q.query('update maple_voice.accounts set character_state=$2,character_observation=$3,character_observed_at=now(),character_revision=character_revision+1 where id=$1', [actor, input.status, JSON.stringify({ ...input, establishedCharacterId: previous.establishedCharacterId })]);
        return;
      }
      if (!input.name || !input.world || input.frameId == null || input.capturedAt == null)
        throw new AppError(400, 'A stable native reading and its World are required.');
      if (previous.status === 'current' && previous.world === input.world && previous.capturedAt != null && input.capturedAt < previous.capturedAt) return;
      // An unchanged cached frame must not refresh old OCR indefinitely.
      if (previous.status === 'current' && input.frameId === previous.frameId && input.capturedAt === previous.capturedAt) return;
      const association = (await q.query<{ id: string }>('select id from maple_voice.character_associations where account_id=$1 and world=$2 and lower(name)=lower($3)', [actor, input.world, input.name])).rows[0];
      const observationId = previous.status === 'current' && previous.name === input.name && previous.world === input.world ? previous.observationId ?? randomUUID() : randomUUID();
      await q.query(`update maple_voice.accounts set character_state=$2,character_observed_at=now(),character_observation=$3,character_revision=character_revision+1,
        active_character_id=coalesce($4,active_character_id) where id=$1`, [actor, association ? 'current' : 'needs_confirmation', JSON.stringify({ ...input, observationId, establishedCharacterId: association?.id ?? null }), association?.id ?? null]);
    });
    return this.profile(actor);
  }
  async confirm(actor: string, sessionId: string, observationId: string) {
    await this.locked(actor, async (q, account) => {
      const observed = account.character_observation;
      if (account.fresh && account.character_state === 'current' && observed?.sessionId === sessionId && observed.observationId === observationId) return;
      if (!account.fresh || account.character_state !== 'needs_confirmation' || !observed || observed.sessionId !== sessionId || observed.observationId !== observationId || observed.status !== 'current' || !observed.name || !observed.world)
        throw new AppError(409, 'That reading is no longer current. Rescan the character.');
      const count = await q.query<{ count: number }>('select count(*)::int as count from maple_voice.character_associations where account_id=$1', [actor]);
      if (count.rows[0].count >= 30) throw new AppError(409, 'This account has reached its character association limit.');
      // There is deliberately no global uniqueness constraint: OCR is not
      // exclusive ownership proof. Duplicates are disclosed, never overwritten.
      const { rows } = await q.query<{ id: string }>(`insert into maple_voice.character_associations(account_id,name,world) values($1,$2,$3)
        on conflict(account_id,world,lower(name)) do update set name=excluded.name returning id`, [actor, observed.name, observed.world]);
      await q.query("update maple_voice.accounts set active_character_id=$2::uuid,character_state='current',character_revision=character_revision+1,character_observation=character_observation || jsonb_build_object('establishedCharacterId',$2::uuid::text) where id=$1", [actor, rows[0].id]);
    });
    return this.profile(actor);
  }
  async voiceIdentity(actor: string): Promise<{ accountName: string; character: ActiveCharacter | null }> {
    const { identity } = await this.profile(actor);
    return { accountName: temporaryAccountName(actor), character: identity.active };
  }
}
