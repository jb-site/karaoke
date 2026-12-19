-- Soft delete: deleted songs move to a "Deleted" section, and anyone can restore them.
-- Safe to run more than once.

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
