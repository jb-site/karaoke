-- Let a song be sung more than once. Each time is its own row, so the first singer, when they sang
-- it and their score all stay as they were. take = 1 for songs added the normal way, so adding the
-- same song twice is still refused.
alter table public.songs add column if not exists take int not null default 1;
grant select (take) on public.songs to anon, authenticated;
create unique index if not exists songs_party_track_take_key on public.songs (party_id, track_id, take);
alter table public.songs drop constraint if exists songs_party_id_track_id_key;

-- Host only. Gives back the id of an unsung copy of a sung song, for p_name to sing.
create or replace function public.sing_again(p_party text, p_host_key text, p_song_id bigint, p_name text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare old songs; made bigint;
begin
  if not is_host(p_party, p_host_key) then raise exception 'host only'; end if;
  perform 1 from parties where id = p_party for update; -- two taps at once still make one copy
  select * into old from songs where id = p_song_id and party_id = p_party and deleted_at is null;
  if not found then raise exception 'no such song'; end if;

  -- Already waiting to be sung.
  select id into made from songs
   where party_id = p_party and track_id = old.track_id and deleted_at is null and played_at is null limit 1;
  if found then return made; end if;

  -- A copy that was made earlier and not used.
  update songs set deleted_at = null, deleted_by = null, requested_by = trim(p_name), singers = '{}', created_at = now()
   where id = (select id from songs where party_id = p_party and track_id = old.track_id
                and take > 1 and deleted_at is not null and played_at is null limit 1)
  returning id into made;
  if found then return made; end if;

  insert into songs (party_id, track_id, title, artist, album, year, image, requested_by, spotify_id, take)
  select p_party, old.track_id, old.title, old.artist, old.album, old.year, old.image, trim(p_name), old.spotify_id,
         (select max(take) + 1 from songs where party_id = p_party and track_id = old.track_id)
  returning id into made;
  return made;
end;
$$;
revoke all on function public.sing_again(text, text, bigint, text) from public;
grant execute on function public.sing_again(text, text, bigint, text) to anon, authenticated;

-- A playlist reused for a new party has each song once, as first added.
create or replace function public.playlist_songs(p_party text)
returns setof public.songs
language sql stable security definer set search_path = public as $$
  select s.* from songs s
   where s.party_id = p_party
     and s.deleted_at is null
     and not exists (select 1 from songs f where f.party_id = s.party_id and f.track_id = s.track_id
                      and f.deleted_at is null and f.take < s.take)
     and not (s.requested_by = 'Apple Music'
              and s.played_at is not null
              and not exists (select 1 from unnest(s.singers) x where lower(trim(x)) not in ('anyone', 'apple music'))
              and not exists (select 1 from apple_playlist_items i
                               where i.party_id = s.party_id and 'am:' || i.catalog_id = s.track_id));
$$;
