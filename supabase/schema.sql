-- Karaoke playlist app: database setup.
-- Paste all of this into Supabase > SQL Editor > New query, then click Run.

create extension if not exists pgcrypto;

-- A party is one shared playlist. The host_key is the secret in the host link.
create table if not exists public.parties (
  id text primary key default substr(md5(gen_random_uuid()::text), 1, 8),
  name text not null check (char_length(name) between 1 and 80),
  host_key text not null default encode(gen_random_bytes(16), 'hex'),
  spotify_playlist_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.songs (
  id bigint generated always as identity primary key,
  party_id text not null references public.parties(id) on delete cascade,
  track_id text not null check (track_id ~ '^[A-Za-z0-9]{22}$'),
  title text not null check (char_length(title) <= 300),
  artist text not null check (char_length(artist) <= 300),
  album text check (char_length(album) <= 300),
  year text check (char_length(year) <= 10),
  image text check (image is null or image like 'https://i.scdn.co/%'),
  requested_by text not null check (char_length(trim(requested_by)) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (party_id, track_id)
);

create index if not exists songs_party_idx on public.songs (party_id, created_at);

alter table public.parties enable row level security;
alter table public.songs enable row level security;

-- Guests can see a party's name, never its host_key.
revoke all on public.parties from anon, authenticated;
grant select (id, name, spotify_playlist_id, created_at) on public.parties to anon, authenticated;
drop policy if exists "anyone can read parties" on public.parties;
create policy "anyone can read parties" on public.parties for select using (true);

-- Guests can read and add songs. Only the host can remove them (via remove_song).
revoke all on public.songs from anon, authenticated;
grant select on public.songs to anon, authenticated;
grant insert (party_id, track_id, title, artist, album, year, image, requested_by)
  on public.songs to anon, authenticated;
drop policy if exists "anyone can read songs" on public.songs;
create policy "anyone can read songs" on public.songs for select using (true);
drop policy if exists "anyone can add songs" on public.songs;
create policy "anyone can add songs" on public.songs for insert
  with check ((select count(*) from public.songs s where s.party_id = songs.party_id) < 500);

-- Host actions. Each checks the host_key.
create or replace function public.create_party(p_name text)
returns table (id text, host_key text)
language sql security definer set search_path = public as $$
  insert into parties (name) values (trim(p_name))
  returning parties.id, parties.host_key;
$$;

create or replace function public.is_host(p_party text, p_host_key text)
returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from parties where id = p_party and host_key = p_host_key);
$$;

create or replace function public.remove_song(p_song_id bigint, p_host_key text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from songs s using parties p
  where s.id = p_song_id and p.id = s.party_id and p.host_key = p_host_key;
  if not found then raise exception 'not allowed'; end if;
end;
$$;

create or replace function public.set_playlist(p_party text, p_host_key text, p_playlist text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update parties set spotify_playlist_id = p_playlist
  where id = p_party and host_key = p_host_key;
  if not found then raise exception 'not allowed'; end if;
end;
$$;

revoke all on function public.create_party(text) from public;
revoke all on function public.is_host(text, text) from public;
revoke all on function public.remove_song(bigint, text) from public;
revoke all on function public.set_playlist(text, text, text) from public;
grant execute on function public.create_party(text) to anon, authenticated;
grant execute on function public.is_host(text, text) to anon, authenticated;
grant execute on function public.remove_song(bigint, text) to anon, authenticated;
grant execute on function public.set_playlist(text, text, text) to anon, authenticated;

-- Live updates: everyone sees new songs as they're added.
do $$ begin
  alter publication supabase_realtime add table public.songs;
exception when duplicate_object or undefined_object then null;
end $$;

-- ===== 002: party list (also in migrations/002_manage_parties.sql) =====
alter table public.parties add column if not exists archived boolean not null default false;
grant select (archived) on public.parties to anon, authenticated;

-- No owner security by design: anyone on the landing page can manage parties.
create or replace function public.list_parties()
returns table (id text, name text, host_key text, archived boolean, created_at timestamptz, song_count bigint)
language sql security definer set search_path = public as $$
  select p.id, p.name, p.host_key, p.archived, p.created_at,
         (select count(*) from songs s where s.party_id = p.id)
  from parties p
  order by p.created_at desc;
$$;

create or replace function public.rename_party(p_party text, p_name text)
returns void
language sql security definer set search_path = public as $$
  update parties set name = trim(p_name) where id = p_party;
$$;

create or replace function public.archive_party(p_party text, p_archived boolean)
returns void
language sql security definer set search_path = public as $$
  update parties set archived = p_archived where id = p_party;
$$;

create or replace function public.delete_party(p_party text)
returns void
language sql security definer set search_path = public as $$
  delete from parties where id = p_party and archived;
$$;

revoke all on function public.list_parties() from public;
revoke all on function public.rename_party(text, text) from public;
revoke all on function public.archive_party(text, boolean) from public;
revoke all on function public.delete_party(text) from public;
grant execute on function public.list_parties() to anon, authenticated;
grant execute on function public.rename_party(text, text) to anon, authenticated;
grant execute on function public.archive_party(text, boolean) to anon, authenticated;
grant execute on function public.delete_party(text) to anon, authenticated;

-- ===== 003: singers (also in migrations/003_singers.sql) =====
alter table public.songs add column if not exists singers text[] not null default '{}';

alter table public.songs drop constraint if exists songs_singers_check;
alter table public.songs add constraint songs_singers_check
  check (coalesce(array_length(singers, 1), 0) <= 10
         and char_length(array_to_string(singers, ',')) <= 450);

grant insert (singers) on public.songs to anon, authenticated;

-- ===== 004: soft delete (also in migrations/004_soft_delete.sql) =====

alter table public.songs add column if not exists deleted_at timestamptz;
alter table public.songs add column if not exists deleted_by text
  check (deleted_by is null or char_length(deleted_by) <= 40);

-- Delete: the person who added it, anyone singing it, or the host. Restore: anyone.
drop function if exists public.set_song_deleted(bigint, boolean, text);
create or replace function public.set_song_deleted(p_song_id bigint, p_deleted boolean, p_by text default null, p_host_key text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare who text := lower(trim(coalesce(p_by, '')));
begin
  update songs s
     set deleted_at = case when p_deleted then now() end,
         deleted_by = case when p_deleted then nullif(left(trim(coalesce(p_by, '')), 40), '') end
   where s.id = p_song_id
     and (not p_deleted
          or exists (select 1 from parties p where p.id = s.party_id and p.host_key = p_host_key)
          or (who <> '' and (lower(trim(s.requested_by)) = who
                             or who = any (select lower(trim(x)) from unnest(s.singers) x))));
  if not found then raise exception 'not allowed'; end if;
end;
$$;

revoke all on function public.set_song_deleted(bigint, boolean, text, text) from public;
grant execute on function public.set_song_deleted(bigint, boolean, text, text) to anon, authenticated;

-- Party list counts only songs that aren't deleted.
create or replace function public.list_parties()
returns table (id text, name text, host_key text, archived boolean, created_at timestamptz, song_count bigint)
language sql security definer set search_path = public as $$
  select p.id, p.name, p.host_key, p.archived, p.created_at,
         (select count(*) from songs s where s.party_id = p.id and s.deleted_at is null)
  from parties p
  order by p.created_at desc;
$$;

-- 005: Apple Music search
-- Apple Music: guests search Apple's catalogue. track_id is now "am:<Apple id>"
-- (old rows keep their Spotify id). spotify_id holds the matching Spotify track for the playlist.
alter table public.songs drop constraint if exists songs_track_id_check;
alter table public.songs add constraint songs_track_id_check
  check (track_id ~ '^(am:[0-9]{1,15}|[A-Za-z0-9]{22})$');
alter table public.songs add column if not exists spotify_id text
  check (spotify_id is null or spotify_id ~ '^[A-Za-z0-9]{22}$');
update public.songs set spotify_id = track_id
  where spotify_id is null and track_id ~ '^[A-Za-z0-9]{22}$';
grant insert (spotify_id) on public.songs to anon, authenticated;
-- Allow Apple Music cover art as well as Spotify's.
alter table public.songs drop constraint if exists songs_image_check;
alter table public.songs add constraint songs_image_check
  check (image is null or image like 'https://i.scdn.co/%' or image ~ '^https://is[0-9]+-ssl\.mzstatic\.com/');

-- ===== 006: people (also in migrations/006_people.sql) =====

create table if not exists public.people (
  id bigint generated always as identity primary key,
  name text not null check (char_length(trim(name)) between 1 and 40),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  avatar text not null check (char_length(avatar) between 1 and 16),
  created_at timestamptz not null default now()
);
create unique index if not exists people_name_key on public.people (lower(trim(name)));

alter table public.people enable row level security;
revoke all on public.people from anon, authenticated;
grant select on public.people to anon, authenticated;
drop policy if exists "anyone can read people" on public.people;
create policy "anyone can read people" on public.people for select using (true);

-- Palettes live here so every device auto-assigns the same way.
create or replace function public.people_colors() returns text[]
language sql immutable as $$
  select array['#ffcc33','#a78bfa','#22d3ee','#fb7185','#4ade80','#fb923c','#60a5fa','#f472b6',
               '#facc15','#2dd4bf','#c084fc','#f87171','#a3e635','#38bdf8','#fbbf24','#e879f9'];
$$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$
  select array['🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬',
               '🐱','🐶','🐰','🐻','🐲','👽','🤖','👻','🎸','🎷','🥁','🎺','🌟','🔥','🌈','🍕'];
$$;

-- Find someone by name, or register them with the least-used colour and a free avatar.
create or replace function public.get_or_create_person(p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare c text; a text;
begin
  if n = '' then raise exception 'name required'; end if;
  if not exists (select 1 from people where lower(trim(name)) = lower(n)) then
    select x into c from unnest(people_colors()) with ordinality u(x, i)
      order by (select count(*) from people where color = x), i limit 1;
    select x into a from unnest(people_avatars()) x
      order by (select count(*) from people where avatar = x), random() limit 1;
    insert into people (name, color, avatar) values (n, c, a) on conflict do nothing;
  end if;
  return query select * from people where lower(trim(name)) = lower(n);
end;
$$;

create or replace function public.set_person_look(p_id bigint, p_color text, p_avatar text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  update people set color = coalesce(p_color, color), avatar = coalesce(p_avatar, avatar) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;

revoke all on function public.get_or_create_person(text) from public;
revoke all on function public.set_person_look(bigint, text, text) from public;
grant execute on function public.get_or_create_person(text) to anon, authenticated;
grant execute on function public.set_person_look(bigint, text, text) to anon, authenticated;

-- Jon first, then everyone already named on a song.
select public.get_or_create_person('Jon');
select public.get_or_create_person(n) from (
  select distinct on (lower(trim(n))) trim(n) n
  from (select requested_by n from public.songs union all select unnest(singers) from public.songs) s
  where trim(n) <> '') q;

do $$ begin
  alter publication supabase_realtime add table public.people;
exception when duplicate_object or undefined_object then null;
end $$;

-- ===== 007: rename and delete people (also in migrations/007_manage_people.sql) =====

create or replace function public.rename_person(p_id bigint, p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare old text;
begin
  if n = '' or lower(n) = 'anyone' then raise exception 'bad name'; end if;
  select name into old from people where id = p_id;
  if old is null then raise exception 'not found'; end if;
  if exists (select 1 from people where lower(trim(name)) = lower(n) and id <> p_id) then
    raise exception 'name taken' using errcode = '23505';
  end if;
  update people set name = n where id = p_id;
  update songs set requested_by = n where lower(trim(requested_by)) = lower(trim(old));
  update songs set deleted_by = n where lower(trim(deleted_by)) = lower(trim(old));
  update songs set singers = array(select case when lower(trim(x)) = lower(trim(old)) then n else x end from unnest(singers) x)
    where exists (select 1 from unnest(singers) x where lower(trim(x)) = lower(trim(old)));
  return query select * from people where id = p_id;
end;
$$;

create or replace function public.delete_person(p_id bigint)
returns void
language sql security definer set search_path = public as $$
  delete from people where id = p_id;
$$;

revoke all on function public.rename_person(bigint, text) from public;
revoke all on function public.delete_person(bigint) from public;
grant execute on function public.rename_person(bigint, text) to anon, authenticated;
grant execute on function public.delete_person(bigint) to anon, authenticated;

-- ===== 008: clearer colours, more avatars, no sharing (also in migrations/008_clearer_looks.sql) =====

create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#ffd43b','#ff922b','#fa5252','#f783ac','#d6336c','#be4bdb','#9775fa','#4c6ef5','#74c0fc','#15aabf','#38d9a9','#40c057','#a9e34b','#c69c6d','#f8f9fa']; $$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$ select array['🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬','🐱','🐶','🐰','🐻','🐲','🐷','🐮','🐔','🦆','🦩','🦜','🐳','🦈','🦀','🦔','🦥','🦦','🦘','🐺','🐗','🦓','🦒','🐘','👽','🤖','👻','🤠','😎','🥳','🧙','🧛','🧜','🦸','🥷','👑','💎','🎸','🎷','🥁','🎺','🎹','🎻','🪩','🎤','🌟','🔥','🌈','🍕','🍩','🌮','🍉','🌵','🌻','🍄','🚀','⚡']; $$;

create or replace function public.set_person_look(p_id bigint, p_color text, p_avatar text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  if p_color is distinct from (select color from people where id = p_id) and exists (select 1 from people where color = p_color and id <> p_id) then
    raise exception 'colour taken' using errcode = '23505';
  end if;
  if p_avatar is distinct from (select avatar from people where id = p_id) and exists (select 1 from people where avatar = p_avatar and id <> p_id) then
    raise exception 'avatar taken' using errcode = '23505';
  end if;
  update people set color = coalesce(p_color, color), avatar = coalesce(p_avatar, avatar) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;

-- Move everyone off the old colours, keeping each one close to what they had.
update people p set color = m.new from (values
  ('#ffcc33','#ffd43b'),('#facc15','#ffd43b'),('#fbbf24','#c69c6d'),('#a78bfa','#9775fa'),('#c084fc','#be4bdb'),
  ('#e879f9','#be4bdb'),('#22d3ee','#15aabf'),('#2dd4bf','#38d9a9'),('#38bdf8','#74c0fc'),('#60a5fa','#4c6ef5'),
  ('#fb7185','#f783ac'),('#f472b6','#d6336c'),('#f87171','#fa5252'),('#fb923c','#ff922b'),('#4ade80','#40c057'),
  ('#a3e635','#a9e34b')) m(old, new)
where p.color = m.old;

-- ===== 009: guest list per party (also in migrations/009_party_guests.sql) =====

create table if not exists public.party_guests (
  party_id text not null references public.parties(id) on delete cascade,
  person_id bigint not null references public.people(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (party_id, person_id)
);
alter table public.party_guests enable row level security;
revoke all on public.party_guests from anon, authenticated;
grant select on public.party_guests to anon, authenticated;
drop policy if exists "anyone can read guests" on public.party_guests;
create policy "anyone can read guests" on public.party_guests for select using (true);

-- Join or leave (no owner check in the database, by design).
create or replace function public.set_guest(p_party text, p_person bigint, p_here boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_here then
    insert into party_guests (party_id, person_id) values (p_party, p_person) on conflict do nothing;
  else
    delete from party_guests where party_id = p_party and person_id = p_person;
  end if;
end;
$$;
revoke all on function public.set_guest(text, bigint, boolean) from public;
grant execute on function public.set_guest(text, bigint, boolean) to anon, authenticated;

-- Everyone already named on a party's songs is on its guest list.
insert into party_guests (party_id, person_id)
select distinct s.party_id, p.id
from songs s
cross join lateral (select s.requested_by n union all select unnest(s.singers)) names
join people p on lower(trim(p.name)) = lower(trim(names.n))
on conflict do nothing;

do $$ begin
  alter publication supabase_realtime add table public.party_guests;
exception when duplicate_object or undefined_object then null;
end $$;

-- ===== 010: spectrum colours, music avatars first (also in migrations/010_music_avatars.sql) =====

create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#fa5252','#15aabf','#ffd43b','#9775fa','#40c057','#f783ac','#4c6ef5','#ff922b','#38d9a9','#be4bdb','#a9e34b','#74c0fc','#d6336c','#c69c6d','#f8f9fa']; $$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$ select array['🎤','🎧','🎸','🎷','🎺','🎻','🎹','🥁','🪕','🪗','🪘','🪇','🪈','🎼','🎵','🎶','📻','💿','📀','🪩','🔊','🕺','💃','🎙️','🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬','🐱','🐶','🐰','🐻','🐲','🐷','🐮','🐔','🦆','🦩','🦜','🐳','🦈','🦀','🦔','🦥','🦦','🦘','🐺','🐗','🦓','🦒','🐘','👽','🤖','👻','🤠','😎','🥳','🧙','🧛','🧜','🦸','🥷','👑','💎','🌟','🔥','🌈','🍕','🍩','🌮','🍉','🌵','🌻','🍄','🚀','⚡']; $$;

-- ===== 011: vivid colours (also in migrations/011_vivid_colours.sql) =====
create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#ff1744','#00e5ff','#ffea00','#7c4dff','#00e676','#ff80ab','#2979ff','#ff6d00','#1de9b6','#d500f9','#c6ff00','#40c4ff','#f50057','#c69c6d','#ffffff']; $$;

update people p set color = m.new from (values ('#fa5252','#ff1744'),('#ff922b','#ff6d00'),('#ffd43b','#ffea00'),('#a9e34b','#c6ff00'),('#40c057','#00e676'),('#38d9a9','#1de9b6'),('#15aabf','#00e5ff'),('#74c0fc','#40c4ff'),('#4c6ef5','#2979ff'),('#9775fa','#7c4dff'),('#be4bdb','#d500f9'),('#d6336c','#f50057'),('#f783ac','#ff80ab'),('#f8f9fa','#ffffff')) m(old, new) where p.color = m.old;

-- ===== 012: permanently remove deleted songs (also in migrations/012_purge_songs.sql) =====
create or replace function public.purge_song(p_song_id bigint, p_by text default null, p_host_key text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare who text := lower(trim(coalesce(p_by, '')));
begin
  delete from songs s
   where s.id = p_song_id
     and s.deleted_at is not null
     and (exists (select 1 from parties p where p.id = s.party_id and p.host_key = p_host_key)
          or (who <> '' and (lower(trim(s.requested_by)) = who
                             or who = any (select lower(trim(x)) from unnest(s.singers) x))));
  if not found then raise exception 'not allowed'; end if;
end;
$$;

revoke all on function public.purge_song(bigint, text, text) from public;
grant execute on function public.purge_song(bigint, text, text) to anon, authenticated;

-- ===== 013: Apple Music sync (also in migrations/013_apple_music_sync.sql) =====
-- Apple Music sync: each party can have a library playlist in the owner's Apple Music.
-- The apple-music edge function (service role) does all the writing; the site only reads
-- the playlist id. Apple's API can add tracks to a playlist but not remove or reorder them.

alter table public.parties add column if not exists apple_playlist_id text;
alter table public.parties add column if not exists apple_playlist_url text;
alter table public.parties add column if not exists apple_synced_at timestamptz;
alter table public.parties add column if not exists apple_sync_lock timestamptz;
grant select (apple_playlist_id, apple_playlist_url, apple_synced_at) on public.parties to anon, authenticated;

-- The owner's Music User Token. Never readable from the site.
create table if not exists public.apple_auth (
  id int primary key default 1 check (id = 1),
  user_token text not null,
  updated_at timestamptz not null default now()
);
alter table public.apple_auth enable row level security;
revoke all on public.apple_auth from anon, authenticated;

-- Every track we know is in a party's Apple playlist (one row per copy).
-- Used to spot songs added on the iPad, and to avoid adding a song twice.
create table if not exists public.apple_playlist_items (
  id bigint generated always as identity primary key,
  party_id text not null references public.parties(id) on delete cascade,
  playlist_id text not null,
  catalog_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists apple_items_party_idx on public.apple_playlist_items (party_id, playlist_id);
alter table public.apple_playlist_items enable row level security;
revoke all on public.apple_playlist_items from anon, authenticated;

-- Take the sync lock for a party, so two syncs never run at once.
-- Returns false if another sync is running, or one finished less than p_gap seconds ago.
create or replace function public.apple_take_lock(p_party text, p_gap int)
returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  update parties set apple_sync_lock = now()
   where id = p_party
     and (apple_sync_lock is null or apple_sync_lock < now() - interval '60 seconds')
     and (apple_synced_at is null or apple_synced_at < now() - make_interval(secs => p_gap))
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.apple_take_lock(text, int) from public, anon, authenticated;
grant all on public.apple_auth, public.apple_playlist_items to service_role;
grant execute on function public.apple_take_lock(text, int) to service_role;
grant select, insert, update on public.songs, public.parties to service_role;

-- ===== 014: sung songs (also in migrations/014_sung_songs.sql) =====
-- Sung songs: marked from Apple Music's recently played list during the night, or by hand.
alter table public.songs add column if not exists played_at timestamptz;

-- Tracking runs from "Start the night" for 12 hours. The snapshot is the account's
-- recently played list at the last check, so plays from before the party are ignored.
alter table public.parties add column if not exists apple_tracking_until timestamptz;
alter table public.parties add column if not exists apple_recent_snapshot text[];
grant select (apple_tracking_until) on public.parties to anon, authenticated;

-- Anyone at the party can tick or untick a song as sung.
create or replace function public.set_song_played(p_song_id bigint, p_played boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update songs set played_at = case when p_played then coalesce(played_at, now()) end where id = p_song_id;
  if not found then raise exception 'no such song'; end if;
end $$;
revoke all on function public.set_song_played(bigint, boolean) from public;
grant execute on function public.set_song_played(bigint, boolean) to anon, authenticated;

-- ===== 015: who added Apple Music songs (also in migrations/015_apple_added_songs.sql) =====
-- Songs added straight to the Apple Music playlist (Apple TV, iPad) come in as "Apple Music".
-- Anyone can then say who really added one; that person becomes its singer too.
update public.songs set requested_by = 'Apple Music' where requested_by = 'iPad';
create or replace function public.set_song_adder(p_song_id bigint, p_name text)
returns void
language plpgsql security definer set search_path = public as $$
declare n text := left(trim(coalesce(p_name, '')), 40);
begin
  if n = '' then raise exception 'name needed'; end if;
  update songs set requested_by = n, singers = '{}'
   where id = p_song_id and requested_by = 'Apple Music';
  if not found then raise exception 'not allowed'; end if;
end $$;
revoke all on function public.set_song_adder(bigint, text) from public;
grant execute on function public.set_song_adder(bigint, text) to anon, authenticated;

-- ===== 016: scores and singers (also in migrations/016_scores.sql) =====
-- Scores out of 5 for sung songs, and putting the singer right afterwards.
-- One score per person per song. Safe to run more than once.
create table if not exists public.scores (
  song_id bigint not null references public.songs(id) on delete cascade,
  person_id bigint not null references public.people(id) on delete cascade,
  party_id text not null references public.parties(id) on delete cascade,
  score smallint not null check (score between 1 and 5),
  scored_at timestamptz not null default now(),
  primary key (song_id, person_id)
);
create index if not exists scores_party_idx on public.scores (party_id);
create index if not exists scores_person_idx on public.scores (person_id);
alter table public.scores enable row level security;
revoke all on public.scores from anon, authenticated;
grant select on public.scores to anon, authenticated;
drop policy if exists "anyone can read scores" on public.scores;
create policy "anyone can read scores" on public.scores for select using (true);

-- Give, change or (with null) remove a score. Only sung songs, and not your own.
create or replace function public.set_song_score(p_song_id bigint, p_person bigint, p_score int)
returns void
language plpgsql security definer set search_path = public as $$
declare s songs; who text;
begin
  if p_score is null then
    delete from scores where song_id = p_song_id and person_id = p_person;
    return;
  end if;
  if p_score not between 1 and 5 then raise exception 'score must be 1 to 5'; end if;
  select * into s from songs where id = p_song_id and deleted_at is null and played_at is not null;
  if not found then raise exception 'not sung yet'; end if;
  select lower(trim(name)) into who from people where id = p_person;
  if who is null then raise exception 'no such person'; end if;
  if who in (select lower(trim(x)) from unnest(case when cardinality(s.singers) > 0 then s.singers else array[s.requested_by] end) x) then
    raise exception 'singers cannot score their own song';
  end if;
  insert into scores (song_id, person_id, party_id, score) values (s.id, p_person, s.party_id, p_score)
  on conflict (song_id, person_id) do update set score = excluded.score, scored_at = now();
end $$;
revoke all on function public.set_song_score(bigint, bigint, int) from public;
grant execute on function public.set_song_score(bigint, bigint, int) to anon, authenticated;

-- Who really sang it: one person or several. Anyone at the party can put this right.
-- Scores from someone who turns out to have sung are kept, but the site leaves them out.
create or replace function public.set_song_singers(p_song_id bigint, p_names text[])
returns void
language plpgsql security definer set search_path = public as $$
declare names text[];
begin
  select array_agg(n order by i) into names from (
    select distinct on (lower(n)) n, i
    from (select left(regexp_replace(trim(x), '\s+', ' ', 'g'), 40) n, i from unnest(p_names) with ordinality t(x, i)) a
    where n <> '' and lower(n) not in ('anyone', 'apple music')
    order by lower(n), i) b;
  if names is null or cardinality(names) > 10 then raise exception 'one to ten names needed'; end if;
  -- Just whoever added it: that's what an empty list already means.
  update songs set singers = case when cardinality(names) = 1 and lower(names[1]) = lower(trim(requested_by)) then '{}' else names end
   where id = p_song_id and played_at is not null;
  if not found then raise exception 'not sung yet'; end if;
end $$;
revoke all on function public.set_song_singers(bigint, text[]) from public;
grant execute on function public.set_song_singers(bigint, text[]) to anon, authenticated;

-- Saying who added an Apple Music song no longer wipes singers that were already put right.
create or replace function public.set_song_adder(p_song_id bigint, p_name text)
returns void
language plpgsql security definer set search_path = public as $$
declare n text := left(trim(coalesce(p_name, '')), 40);
begin
  if n = '' then raise exception 'name needed'; end if;
  update songs set requested_by = n,
         singers = case when lower(trim(singers[1])) = 'anyone' then '{}' else singers end
   where id = p_song_id and requested_by = 'Apple Music';
  if not found then raise exception 'not allowed'; end if;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.scores;
exception when duplicate_object or undefined_object then null;
end $$;

-- ===== 017: kids' parties (also in migrations/017_kids_party.sql) =====
-- Kids' parties: explicit songs are hidden and guests get simpler screens.
-- Set when the party is made and never changed, so the site can remember it.
alter table public.parties add column if not exists kids boolean not null default false;
grant select (kids) on public.parties to anon, authenticated;

create or replace function public.create_party(p_name text, p_kids boolean)
returns table (id text, host_key text)
language sql security definer set search_path = public as $$
  insert into parties (name, kids) values (trim(p_name), coalesce(p_kids, false))
  returning parties.id, parties.host_key;
$$;
revoke all on function public.create_party(text, boolean) from public;
grant execute on function public.create_party(text, boolean) to anon, authenticated;

-- ===== 018: kids (also in migrations/018_kid_people.sql) =====
-- Mark a person as a kid, so "Who are you?" can show adults or kids first.
alter table public.people add column if not exists kid boolean not null default false;
grant select (kid) on public.people to anon, authenticated;

create or replace function public.set_person_kid(p_id bigint, p_kid boolean)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  update people set kid = coalesce(p_kid, false) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;
revoke all on function public.set_person_kid(bigint, boolean) from public;
grant execute on function public.set_person_kid(bigint, boolean) to anon, authenticated;

-- ===== 019: test people don't use up guests' colours (also in migrations/019_test_people.sql) =====
-- Test people (a word starting "test" in the name) get colours and avatars from their own
-- small set, so they don't use up the ones real guests can pick. Safe to run more than once.
create or replace function public.get_or_create_person(p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare c text; a text;
declare colors text[] := people_colors(); avatars text[] := people_avatars();
begin
  if n = '' then raise exception 'name required'; end if;
  if not exists (select 1 from people where lower(trim(name)) = lower(n)) then
    if n ~* '\mtest' then
      colors := array['#9fb3c8','#e0b0a0','#a8c7a0','#c9b6e4','#e6d690','#8fd0c8'];
      avatars := array['🧪','🔬','🧬','🔭','🧲','🧫','🥽','🔋'];
    end if;
    select x into c from unnest(colors) with ordinality u(x, i)
      order by (select count(*) from people where color = x), i limit 1;
    select x into a from unnest(avatars) x
      order by (select count(*) from people where avatar = x), random() limit 1;
    insert into people (name, color, avatar) values (n, c, a) on conflict do nothing;
  end if;
  return query select * from people where lower(trim(name)) = lower(n);
end;
$$;

-- ===== 020: reuse a playlist (also in migrations/020_reuse_playlist.sql) =====
-- Start a new party with the songs from an old one. The old party isn't changed.

-- The songs that make up a party's playlist, sung or not. Left out: deleted songs, and songs
-- that Apple Music played but nobody chose. Those came in as "Apple Music", are played, have no
-- known singer, and were never in the party's Apple playlist (songs added there in the Music app were).
create or replace function public.playlist_songs(p_party text)
returns setof public.songs
language sql stable security definer set search_path = public as $$
  select s.* from songs s
   where s.party_id = p_party
     and s.deleted_at is null
     and not (s.requested_by = 'Apple Music'
              and s.played_at is not null
              and not exists (select 1 from unnest(s.singers) x where lower(trim(x)) not in ('anyone', 'apple music'))
              and not exists (select 1 from apple_playlist_items i
                               where i.party_id = s.party_id and 'am:' || i.catalog_id = s.track_id));
$$;
revoke all on function public.playlist_songs(text) from public, anon, authenticated;

-- Parties with a playlist to reuse, newest first.
create or replace function public.reusable_parties()
returns table (id text, name text, kids boolean, archived boolean, songs bigint)
language sql stable security definer set search_path = public as $$
  select * from (
    select p.id, p.name, p.kids, p.archived, (select count(*) from playlist_songs(p.id)) as songs
      from parties p order by p.created_at desc) x
   where x.songs > 0;
$$;
revoke all on function public.reusable_parties() from public;
grant execute on function public.reusable_parties() to anon, authenticated;

-- p_from: the party to copy songs from, or null for an empty playlist.
-- Songs keep who added them, who sings them and their order, and start unsung with no scores.
-- The new party has no Apple or Spotify playlist yet, so it gets its own.
create or replace function public.create_party(p_name text, p_kids boolean, p_from text)
returns table (id text, host_key text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare made parties;
begin
  -- Nothing at a grown-ups' party has been through the kids' song filter.
  if p_from is not null and not exists (
    select 1 from parties p where p.id = p_from and (p.kids or not coalesce(p_kids, false))) then
    raise exception 'cannot reuse that party';
  end if;

  insert into parties (name, kids) values (trim(p_name), coalesce(p_kids, false)) returning * into made;

  if p_from is not null then
    insert into songs (party_id, track_id, title, artist, album, year, image, requested_by, singers, spotify_id, created_at)
    select made.id, s.track_id, s.title, s.artist, s.album, s.year, s.image, s.requested_by, s.singers, s.spotify_id,
           -- a millisecond apart, to keep the order
           now() - (count(*) over () - row_number() over (order by s.created_at, s.id)) * interval '1 millisecond'
      from playlist_songs(p_from) s
     order by s.created_at, s.id;

    -- As when adding a song: whoever is named on one is on the guest list.
    insert into party_guests (party_id, person_id)
    select distinct made.id, p.id
      from songs s
      cross join lateral (select s.requested_by n union all select unnest(s.singers)) names
      join people p on lower(trim(p.name)) = lower(trim(names.n))
     where s.party_id = made.id
    on conflict do nothing;
  end if;

  return query select made.id, made.host_key;
end;
$$;
revoke all on function public.create_party(text, boolean, text) from public;
grant execute on function public.create_party(text, boolean, text) to anon, authenticated;
