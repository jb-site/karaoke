-- Rename and delete people. Renaming also updates their name on every song,
-- so their songs stay theirs. No owner check in the database, by design.

create or replace function public.rename_person(p_id bigint, p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare old text;
begin
  if n = '' or lower(n) = 'anyone' then raise exception 'bad name'; end if;
  select name into old from people where id = p_id;
  if old is null then raise exception 'not found'; end if;
  if exists (select 1 from people where lower(trim(name)) = lower(n) and id <> p_id) then
    raise exception 'name taken' using errcode = '23505';
  end if;
  update people set name = n where id = p_id;
  update songs set requested_by = n where lower(trim(requested_by)) = lower(trim(old));
  update songs set deleted_by = n where lower(trim(deleted_by)) = lower(trim(old));
  update songs set singers = array(select case when lower(trim(x)) = lower(trim(old)) then n else x end from unnest(singers) x)
    where exists (select 1 from unnest(singers) x where lower(trim(x)) = lower(trim(old)));
  return query select * from people where id = p_id;
end;
$$;

create or replace function public.delete_person(p_id bigint)
returns void
language sql security definer set search_path = public as $$
  delete from people where id = p_id;
$$;

revoke all on function public.rename_person(bigint, text) from public;
revoke all on function public.delete_person(bigint) from public;
grant execute on function public.rename_person(bigint, text) to anon, authenticated;
grant execute on function public.delete_person(bigint) to anon, authenticated;
