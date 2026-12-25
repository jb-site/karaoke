-- Scores out of 10 for sung songs, and putting the singer right afterwards.
-- One score per person per song. Safe to run more than once.
create table if not exists public.scores (
  song_id bigint not null references public.songs(id) on delete cascade,
  person_id bigint not null references public.people(id) on delete cascade,
  party_id text not null references public.parties(id) on delete cascade,
  score smallint not null check (score between 1 and 10),
  scored_at timestamptz not null default now(),
  primary key (song_id, person_id)
);
create index if not exists scores_party_idx on public.scores (party_id);
create index if not exists scores_person_idx on public.scores (person_id);
alter table public.scores enable row level security;
revoke all on public.scores from anon, authenticated;
grant select on public.scores to anon, authenticated;
drop policy if exists "anyone can read scores" on public.scores;
create policy "anyone can read scores" on public.scores for select using (true);

-- Give, change or (with null) remove a score. Only sung songs, and not your own.
create or replace function public.set_song_score(p_song_id bigint, p_person bigint, p_score int)
returns void
language plpgsql security definer set search_path = public as $$
declare s songs; who text;
begin
  if p_score is null then
    delete from scores where song_id = p_song_id and person_id = p_person;
    return;
  end if;
  if p_score not between 1 and 10 then raise exception 'score must be 1 to 10'; end if;
  select * into s from songs where id = p_song_id and deleted_at is null and played_at is not null;
  if not found then raise exception 'not sung yet'; end if;
  select lower(trim(name)) into who from people where id = p_person;
  if who is null then raise exception 'no such person'; end if;
  if who in (select lower(trim(x)) from unnest(case when cardinality(s.singers) > 0 then s.singers else array[s.requested_by] end) x) then
    raise exception 'singers cannot score their own song';
  end if;
  insert into scores (song_id, person_id, party_id, score) values (s.id, p_person, s.party_id, p_score)
  on conflict (song_id, person_id) do update set score = excluded.score, scored_at = now();
end $$;
revoke all on function public.set_song_score(bigint, bigint, int) from public;
grant execute on function public.set_song_score(bigint, bigint, int) to anon, authenticated;

-- Who really sang it: one person or several. Anyone at the party can put this right.
-- Scores from someone who turns out to have sung are kept, but the site leaves them out.
create or replace function public.set_song_singers(p_song_id bigint, p_names text[])
returns void
language plpgsql security definer set search_path = public as $$
declare names text[];
begin
  select array_agg(n order by i) into names from (
    select distinct on (lower(n)) n, i
    from (select left(regexp_replace(trim(x), '\s+', ' ', 'g'), 40) n, i from unnest(p_names) with ordinality t(x, i)) a
    where n <> '' and lower(n) not in ('anyone', 'apple music')
    order by lower(n), i) b;
  if names is null or cardinality(names) > 10 then raise exception 'one to ten names needed'; end if;
  -- Just whoever added it: that's what an empty list already means.
  update songs set singers = case when cardinality(names) = 1 and lower(names[1]) = lower(trim(requested_by)) then '{}' else names end
   where id = p_song_id and played_at is not null;
  if not found then raise exception 'not sung yet'; end if;
end $$;
revoke all on function public.set_song_singers(bigint, text[]) from public;
grant execute on function public.set_song_singers(bigint, text[]) to anon, authenticated;

-- Saying who added an Apple Music song no longer wipes singers that were already put right.
create or replace function public.set_song_adder(p_song_id bigint, p_name text)
returns void
language plpgsql security definer set search_path = public as $$
declare n text := left(trim(coalesce(p_name, '')), 40);
begin
  if n = '' then raise exception 'name needed'; end if;
  update songs set requested_by = n,
         singers = case when lower(trim(singers[1])) = 'anyone' then '{}' else singers end
   where id = p_song_id and requested_by = 'Apple Music';
  if not found then raise exception 'not allowed'; end if;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.scores;
exception when duplicate_object or undefined_object then null;
end $$;
