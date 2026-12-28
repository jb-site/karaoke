-- Test people (a word starting "test" in the name) get colours and avatars from their own
-- small set, so they don't use up the ones real guests can pick. Safe to run more than once.
create or replace function public.get_or_create_person(p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare c text; a text;
declare colors text[] := people_colors(); avatars text[] := people_avatars();
begin
  if n = '' then raise exception 'name required'; end if;
  if not exists (select 1 from people where lower(trim(name)) = lower(n)) then
    if n ~* '\mtest' then
      colors := array['#9fb3c8','#e0b0a0','#a8c7a0','#c9b6e4','#e6d690','#8fd0c8'];
      avatars := array['🧪','🔬','🧬','🔭','🧲','🧫','🥽','🔋'];
    end if;
    select x into c from unnest(colors) with ordinality u(x, i)
      order by (select count(*) from people where color = x), i limit 1;
    select x into a from unnest(avatars) x
      order by (select count(*) from people where avatar = x), random() limit 1;
    insert into people (name, color, avatar) values (n, c, a) on conflict do nothing;
  end if;
  return query select * from people where lower(trim(name)) = lower(n);
end;
$$;
