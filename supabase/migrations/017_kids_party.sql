-- Kids' parties: explicit songs are hidden and guests get simpler screens.
-- Set when the party is made and never changed, so the site can remember it.
alter table public.parties add column if not exists kids boolean not null default false;
grant select (kids) on public.parties to anon, authenticated;

create or replace function public.create_party(p_name text, p_kids boolean)
returns table (id text, host_key text)
language sql security definer set search_path = public as $$
  insert into parties (name, kids) values (trim(p_name), coalesce(p_kids, false))
  returning parties.id, parties.host_key;
$$;
revoke all on function public.create_party(text, boolean) from public;
grant execute on function public.create_party(text, boolean) to anon, authenticated;
