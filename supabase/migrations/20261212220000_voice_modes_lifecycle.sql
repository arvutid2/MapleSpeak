alter table maple_voice.rooms
  add column party_activated_at timestamptz,
  add column party_expires_at timestamptz,
  add column call_caller uuid references maple_voice.accounts(id),
  add column call_recipient uuid references maple_voice.accounts(id),
  add column call_state text check(call_state in ('ringing','accepted','ended')),
  add column call_expires_at timestamptz,
  add column call_ended_reason text;
update maple_voice.rooms set party_expires_at=created_at+interval '30 minutes' where kind='party';
update maple_voice.rooms r set call_caller=owner_id,
  call_recipient=coalesce((select i.target_id from maple_voice.invitations i where i.room_id=r.id and i.target_id is not null order by i.expires_at desc limit 1),
    (select m.account_id from maple_voice.memberships m where m.room_id=r.id and m.account_id<>r.owner_id limit 1)),
  call_state=case when (select count(*) from maple_voice.memberships m where m.room_id=r.id)>=2 then 'accepted' else 'ringing' end,
  call_expires_at=now()+interval '60 seconds' where kind='call';
-- Historical calls are not exclusive identity claims; retain only the newest
-- still-open record for a pair before installing the concurrency constraint.
with duplicate as (select id,row_number() over(partition by least(call_caller,call_recipient),greatest(call_caller,call_recipient) order by created_at desc,id) n
  from maple_voice.rooms where kind='call' and call_recipient is not null)
update maple_voice.rooms r set call_state='ended',call_ended_reason='superseded',call_expires_at=now() from duplicate d where d.id=r.id and d.n>1;
create unique index active_call_pair on maple_voice.rooms(least(call_caller,call_recipient),greatest(call_caller,call_recipient))
  where kind='call' and call_state in ('ringing','accepted') and call_recipient is not null;
create index party_deadline on maple_voice.rooms(party_expires_at) where kind='party';
create index call_deadline on maple_voice.rooms(call_expires_at) where kind='call';
alter table maple_voice.rooms drop constraint rooms_name_check;
alter table maple_voice.rooms add constraint rooms_name_check check(length(name) between 2 and 160);
alter table maple_voice.accounts add column voice_session_id uuid, add column voice_generation bigint not null default 0;
alter table maple_voice.voice_sessions
  add column generation bigint not null default 0,
  add column issued_at timestamptz not null default now(),
  add column connected_at timestamptz,
  add column disconnected_at timestamptz,
  add column map_unavailable_at timestamptz;
-- Existing tables keep their service-only ACLs and account-ID authorization.
