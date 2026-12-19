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
