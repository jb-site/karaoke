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
