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
