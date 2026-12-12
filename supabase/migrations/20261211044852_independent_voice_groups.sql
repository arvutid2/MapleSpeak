-- Service-only schema. Browser roles cannot read or mutate these tables directly.
create schema maple_voice;
revoke all on schema maple_voice from public, anon, authenticated;
create table maple_voice.mutation_lock (id boolean primary key default true check(id));
insert into maple_voice.mutation_lock values (true);
create table maple_voice.accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check(length(display_name) between 2 and 32),
  characters text[] not null default '{}',
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check(cardinality(characters) <= 5)
);
create table maple_voice.friend_requests (
  id uuid primary key,
  sender uuid not null references maple_voice.accounts on delete cascade,
  recipient uuid not null references maple_voice.accounts on delete cascade,
  created_at timestamptz not null default now(),
  check(sender <> recipient)
);
create unique index friend_request_pair on maple_voice.friend_requests(least(sender, recipient), greatest(sender, recipient));
create index friend_request_recipient on maple_voice.friend_requests(recipient);
create table maple_voice.friendships (
  a uuid not null references maple_voice.accounts on delete cascade,
  b uuid not null references maple_voice.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key(a,b), check(a < b)
);
create index friendship_b on maple_voice.friendships(b);
create table maple_voice.blocks (
  blocker uuid not null references maple_voice.accounts on delete cascade,
  blocked uuid not null references maple_voice.accounts on delete cascade,
  primary key(blocker,blocked), check(blocker <> blocked)
);
create index blocked_account on maple_voice.blocks(blocked);
create table maple_voice.rooms (
  id uuid primary key,
  kind text not null check(kind in ('party','guild','call')),
  name text not null check(length(name) between 2 and 48),
  owner_id uuid not null references maple_voice.accounts on delete cascade,
  last_active timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index room_expiry on maple_voice.rooms(last_active) where kind <> 'guild';
create table maple_voice.memberships (
  room_id uuid not null references maple_voice.rooms on delete cascade,
  account_id uuid not null references maple_voice.accounts on delete cascade,
  role text not null check(role in ('owner','moderator','member')),
  joined_at timestamptz not null default now(),
  primary key(room_id,account_id)
);
create index membership_account on maple_voice.memberships(account_id);
create unique index one_room_owner on maple_voice.memberships(room_id) where role='owner';
create table maple_voice.removals (
  room_id uuid not null references maple_voice.rooms on delete cascade,
  account_id uuid not null references maple_voice.accounts on delete cascade,
  primary key(room_id,account_id)
);
create table maple_voice.invitations (
  id uuid primary key,
  room_id uuid not null references maple_voice.rooms on delete cascade,
  issuer_id uuid not null references maple_voice.accounts on delete cascade,
  target_id uuid references maple_voice.accounts on delete cascade,
  token_hash text unique,
  expires_at timestamptz not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  check(target_id is not null or token_hash is not null)
);
create index invitation_room on maple_voice.invitations(room_id);
create index invitation_target on maple_voice.invitations(target_id);
create table maple_voice.voice_sessions (
  account_id uuid primary key references maple_voice.accounts on delete cascade,
  room_id uuid not null references maple_voice.rooms on delete cascade,
  session_id uuid not null,
  last_seen timestamptz not null default now()
);
create index voice_session_room on maple_voice.voice_sessions(room_id);
-- Durable removal queue: an API/network failure cannot lose a voice revocation.
create table maple_voice.voice_removals (
  room_id uuid not null,
  account_id uuid not null,
  created_at timestamptz not null default now(),
  primary key(room_id,account_id)
);
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='maple_voice' loop
    execute format('alter table maple_voice.%I enable row level security', t);
    execute format('revoke all on maple_voice.%I from public, anon, authenticated', t);
  end loop;
end $$;
-- No browser policies by design: all access goes through the verified-account API.
