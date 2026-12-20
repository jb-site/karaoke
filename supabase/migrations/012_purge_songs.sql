-- Permanently remove a song that is already in Deleted.
-- Same people as delete: who added it, anyone singing it, or the host. Safe to run more than once.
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
