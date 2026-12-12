-- Existing accounts/social/voice tables remain authoritative. Legacy character
-- aliases are not migrated as confirmations: they were freely typed nicknames.
create table maple_voice.character_associations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references maple_voice.accounts(id) on delete cascade,
  name text not null check(length(name) between 2 and 24),
  world text not null check(world in ('Windia','Zenith')),
  confirmed_at timestamptz not null default now(),
  unique(account_id,id)
);
create unique index character_account_name_world on maple_voice.character_associations(account_id,world,lower(name));
create index character_claim_lookup on maple_voice.character_associations(world,lower(name));
alter table maple_voice.character_associations enable row level security;
revoke all on maple_voice.character_associations from public,anon,authenticated;
-- Confirmation writes go through the authenticated API's observed-name flow.
-- Owner RLS is also a defence if grants are extended in future.
create policy character_owner on maple_voice.character_associations for all to authenticated
  using (account_id=(select auth.uid())) with check (account_id=(select auth.uid()));
create policy block_owner on maple_voice.blocks for all to authenticated
  using (blocker=(select auth.uid())) with check (blocker=(select auth.uid()));
alter table maple_voice.accounts
  add column active_character_id uuid,
  add column character_state text not null default 'unavailable' check(character_state in ('current','pending','needs_confirmation','unavailable')),
  add column character_observed_at timestamptz,
  add column character_observation jsonb,
  add column character_revision bigint not null default 0,
  add constraint active_character_owner foreign key(id,active_character_id)
    references maple_voice.character_associations(account_id,id) deferrable initially deferred;
-- No writes to old profile nickname/alias fields are exposed by the API.
-- This service-only view is the sole public person projection. Never transmit
-- accounts.display_name, which can contain historical Google profile names.
create view maple_voice.public_people as
select a.id,
  case when c.id is not null and a.character_state<>'needs_confirmation' and a.character_observation->>'establishedCharacterId'=c.id::text
    then c.name else 'Player ' || upper(left(a.id::text,8)) end as display_name,
  array(select ca.name from maple_voice.character_associations ca where ca.account_id=a.id order by ca.confirmed_at,ca.id) as characters,
  a.last_seen>now()-interval '90 seconds' as online,
  case when c.id is not null and a.character_state<>'needs_confirmation' and a.character_observation->>'establishedCharacterId'=c.id::text
    then 'character' else 'temporary' end as identity_kind,
  c.world as character_world,
  case when a.character_observed_at is null or a.character_observed_at<=now()-interval '45 seconds'
    then 'unavailable' else a.character_state end as character_state,
  exists(select 1 from maple_voice.character_associations other where other.account_id<>a.id and other.world=c.world and lower(other.name)=lower(c.name)) as character_conflict
from maple_voice.accounts a left join maple_voice.character_associations c on c.id=a.active_character_id and c.account_id=a.id;
revoke all on maple_voice.public_people from public,anon,authenticated;
update maple_voice.voice_sessions set character_name=null,character_source=null;
