-- Next up: the host can choose which songs go first.
-- next_order: song ids the host put at the front, first to last. Sung ones are ignored by the site.
-- next_settled: the Apple playlist has been put in that order too, so it can be followed again.
alter table public.parties add column if not exists next_order bigint[] not null default '{}';
alter table public.parties add column if not exists next_settled boolean not null default true;
grant select (next_order, next_settled) on public.parties to anon, authenticated;

create or replace function public.set_next_order(p_party text, p_host_key text, p_order bigint[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_order), 0) > 500 then raise exception 'too many songs'; end if;
  update parties set next_order = coalesce(p_order, '{}'), next_settled = coalesce(cardinality(p_order), 0) = 0
   where id = p_party and host_key = p_host_key;
  if not found then raise exception 'host only'; end if;
end $$;
revoke all on function public.set_next_order(text, text, bigint[]) from public;
grant execute on function public.set_next_order(text, text, bigint[]) to anon, authenticated;

-- The Apple playlist now matches. Only for the order that was checked, in case it has just changed.
create or replace function public.settle_next_order(p_party text, p_host_key text, p_order bigint[])
returns void
language sql security definer set search_path = public as $$
  update parties set next_settled = true
   where id = p_party and host_key = p_host_key and next_order = p_order;
$$;
revoke all on function public.settle_next_order(text, text, bigint[]) from public;
grant execute on function public.settle_next_order(text, text, bigint[]) to anon, authenticated;

-- Who's going to sing a song that hasn't been sung yet (set_song_singers is for sung ones).
create or replace function public.set_next_singers(p_party text, p_host_key text, p_song_id bigint, p_names text[])
returns void
language plpgsql security definer set search_path = public as $$
declare names text[];
begin
  if not is_host(p_party, p_host_key) then raise exception 'host only'; end if;
  select array_agg(n order by i) into names from (
    select distinct on (lower(n)) n, i
    from (select left(regexp_replace(trim(x), '\s+', ' ', 'g'), 40) n, i from unnest(p_names) with ordinality t(x, i)) a
    where n <> '' and lower(n) not in ('anyone', 'apple music')
    order by lower(n), i) b;
  if names is null or cardinality(names) > 10 then raise exception 'one to ten names needed'; end if;
  update songs set singers = case when cardinality(names) = 1 and lower(names[1]) = lower(trim(requested_by)) then '{}' else names end
   where id = p_song_id and party_id = p_party and played_at is null and deleted_at is null;
  if not found then raise exception 'no such song to sing'; end if;
end $$;
revoke all on function public.set_next_singers(text, text, bigint, text[]) from public;
grant execute on function public.set_next_singers(text, text, bigint, text[]) to anon, authenticated;
