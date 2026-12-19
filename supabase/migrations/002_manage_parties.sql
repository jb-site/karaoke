-- Party list on the landing page: list, rename, archive, delete.
-- Paste into Supabase > SQL Editor > New query, then click Run. Safe to run more than once.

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
