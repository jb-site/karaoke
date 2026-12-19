-- Singers: who a song is assigned to. Empty means the person who added it sings.
-- Paste into Supabase > SQL Editor > New query, then click Run. Safe to run more than once.

alter table public.songs add column if not exists singers text[] not null default '{}';

alter table public.songs drop constraint if exists songs_singers_check;
alter table public.songs add constraint songs_singers_check
  check (coalesce(array_length(singers, 1), 0) <= 10
         and char_length(array_to_string(singers, ',')) <= 450);

grant insert (singers) on public.songs to anon, authenticated;
