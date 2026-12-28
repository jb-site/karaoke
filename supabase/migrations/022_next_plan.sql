-- Next up goes by singer. Turns are worked out on the site (turnsFor in nextup.js); this holds only
-- what the host has changed: { order: [{p, last}], songs: {person: {s, how, was}}, out: [person] }.
-- Replaces next_order and next_settled from 021, which are no longer read.
alter table public.parties add column if not exists next_plan jsonb not null default '{}';
grant select (next_plan) on public.parties to anon, authenticated;

-- Save the plan and, in the same go, who sings the songs it hands out. p_singers: { song id: [names] },
-- where an empty list means whoever added it. Songs already sung are left alone.
create or replace function public.set_next_plan(p_party text, p_host_key text, p_plan jsonb, p_singers jsonb default '{}')
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_host(p_party, p_host_key) then raise exception 'host only'; end if;
  if jsonb_typeof(p_plan) is distinct from 'object' or length(p_plan::text) > 50000 then raise exception 'bad plan'; end if;
  update parties set next_plan = p_plan where id = p_party;
  update songs s set singers = coalesce((
      select array_agg(left(trim(n), 40) order by i) from jsonb_array_elements_text(e.value) with ordinality t(n, i) where trim(n) <> '' and i <= 10), '{}')
    from jsonb_each(coalesce(p_singers, '{}')) e
   where s.id = e.key::bigint and s.party_id = p_party and s.played_at is null;
end $$;
revoke all on function public.set_next_plan(text, text, jsonb, jsonb) from public;
grant execute on function public.set_next_plan(text, text, jsonb, jsonb) to anon, authenticated;
