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
