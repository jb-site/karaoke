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
