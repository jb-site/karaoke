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
