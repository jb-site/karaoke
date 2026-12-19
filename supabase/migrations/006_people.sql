-- People: everyone who has said who they are, with a colour and an avatar.
-- No passwords by design. "Jon" is the owner. Safe to run more than once.

create table if not exists public.people (
  id bigint generated always as identity primary key,
  name text not null check (char_length(trim(name)) between 1 and 40),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  avatar text not null check (char_length(avatar) between 1 and 16),
  created_at timestamptz not null default now()
);
create unique index if not exists people_name_key on public.people (lower(trim(name)));

alter table public.people enable row level security;
revoke all on public.people from anon, authenticated;
grant select on public.people to anon, authenticated;
drop policy if exists "anyone can read people" on public.people;
create policy "anyone can read people" on public.people for select using (true);

-- Palettes live here so every device auto-assigns the same way.
create or replace function public.people_colors() returns text[]
language sql immutable as $$
  select array['#ffcc33','#a78bfa','#22d3ee','#fb7185','#4ade80','#fb923c','#60a5fa','#f472b6',
               '#facc15','#2dd4bf','#c084fc','#f87171','#a3e635','#38bdf8','#fbbf24','#e879f9'];
$$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$
  select array['🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬',
               '🐱','🐶','🐰','🐻','🐲','👽','🤖','👻','🎸','🎷','🥁','🎺','🌟','🔥','🌈','🍕'];
$$;

-- Find someone by name, or register them with the least-used colour and a free avatar.
create or replace function public.get_or_create_person(p_name text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
declare n text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
declare c text; a text;
begin
  if n = '' then raise exception 'name required'; end if;
  if not exists (select 1 from people where lower(trim(name)) = lower(n)) then
    select x into c from unnest(people_colors()) with ordinality u(x, i)
      order by (select count(*) from people where color = x), i limit 1;
    select x into a from unnest(people_avatars()) x
      order by (select count(*) from people where avatar = x), random() limit 1;
    insert into people (name, color, avatar) values (n, c, a) on conflict do nothing;
  end if;
  return query select * from people where lower(trim(name)) = lower(n);
end;
$$;

create or replace function public.set_person_look(p_id bigint, p_color text, p_avatar text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  update people set color = coalesce(p_color, color), avatar = coalesce(p_avatar, avatar) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;

revoke all on function public.get_or_create_person(text) from public;
revoke all on function public.set_person_look(bigint, text, text) from public;
grant execute on function public.get_or_create_person(text) to anon, authenticated;
grant execute on function public.set_person_look(bigint, text, text) to anon, authenticated;

-- Jon first, then everyone already named on a song.
select public.get_or_create_person('Jon');
select public.get_or_create_person(n) from (
  select distinct on (lower(trim(n))) trim(n) n
  from (select requested_by n from public.songs union all select unnest(singers) from public.songs) s
  where trim(n) <> '') q;

do $$ begin
  alter publication supabase_realtime add table public.people;
exception when duplicate_object or undefined_object then null;
end $$;
