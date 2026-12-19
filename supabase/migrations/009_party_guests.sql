-- Guest list per party. People join a party (or Jon/the host adds them).
-- The singer picker and roulette draw from the guest list. Safe to run more than once.

create table if not exists public.party_guests (
  party_id text not null references public.parties(id) on delete cascade,
  person_id bigint not null references public.people(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (party_id, person_id)
);
alter table public.party_guests enable row level security;
revoke all on public.party_guests from anon, authenticated;
grant select on public.party_guests to anon, authenticated;
drop policy if exists "anyone can read guests" on public.party_guests;
create policy "anyone can read guests" on public.party_guests for select using (true);

-- Join or leave (no owner check in the database, by design).
create or replace function public.set_guest(p_party text, p_person bigint, p_here boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_here then
    insert into party_guests (party_id, person_id) values (p_party, p_person) on conflict do nothing;
  else
    delete from party_guests where party_id = p_party and person_id = p_person;
  end if;
end;
$$;
revoke all on function public.set_guest(text, bigint, boolean) from public;
grant execute on function public.set_guest(text, bigint, boolean) to anon, authenticated;

-- Everyone already named on a party's songs is on its guest list.
insert into party_guests (party_id, person_id)
select distinct s.party_id, p.id
from songs s
cross join lateral (select s.requested_by n union all select unnest(s.singers)) names
join people p on lower(trim(p.name)) = lower(trim(names.n))
on conflict do nothing;

do $$ begin
  alter publication supabase_realtime add table public.party_guests;
exception when duplicate_object or undefined_object then null;
end $$;
