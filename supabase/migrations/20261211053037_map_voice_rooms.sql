alter table maple_voice.rooms drop constraint rooms_kind_check;
alter table maple_voice.rooms add constraint rooms_kind_check check(kind in ('map','party','guild','call'));
alter table maple_voice.rooms add column map_key text;
create unique index map_room_key on maple_voice.rooms(map_key) where kind='map';
create index map_room_expiry on maple_voice.rooms(last_active) where kind='map';
