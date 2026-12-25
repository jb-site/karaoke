-- Mark a person as a kid, so "Who are you?" can show adults or kids first.
alter table public.people add column if not exists kid boolean not null default false;
grant select (kid) on public.people to anon, authenticated;

create or replace function public.set_person_kid(p_id bigint, p_kid boolean)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  update people set kid = coalesce(p_kid, false) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;
revoke all on function public.set_person_kid(bigint, boolean) from public;
grant execute on function public.set_person_kid(bigint, boolean) to anon, authenticated;
