-- Ephemeral display labels belong to the authenticated voice session, not a
-- claimed character-ownership record. Existing account RLS/ACLs stay in force.
alter table maple_voice.voice_sessions
  add column character_name text,
  add column character_source text,
  add constraint voice_character_display check (
    (character_name is null and character_source is null) or
    (character_name is not null and length(character_name) between 2 and 24
     and character_source is not null and character_source in ('ocr', 'manual'))
  );
