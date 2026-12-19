-- Clearer colours (no near-duplicates), more avatars, and no sharing:
-- set_person_look refuses an avatar or colour someone else already has. Safe to run more than once.

create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#ffd43b','#ff922b','#fa5252','#f783ac','#d6336c','#be4bdb','#9775fa','#4c6ef5','#74c0fc','#15aabf','#38d9a9','#40c057','#a9e34b','#c69c6d','#f8f9fa']; $$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$ select array['🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬','🐱','🐶','🐰','🐻','🐲','🐷','🐮','🐔','🦆','🦩','🦜','🐳','🦈','🦀','🦔','🦥','🦦','🦘','🐺','🐗','🦓','🦒','🐘','👽','🤖','👻','🤠','😎','🥳','🧙','🧛','🧜','🦸','🥷','👑','💎','🎸','🎷','🥁','🎺','🎹','🎻','🪩','🎤','🌟','🔥','🌈','🍕','🍩','🌮','🍉','🌵','🌻','🍄','🚀','⚡']; $$;

create or replace function public.set_person_look(p_id bigint, p_color text, p_avatar text)
returns setof public.people
language plpgsql security definer set search_path = public as $$
begin
  if p_color is distinct from (select color from people where id = p_id) and exists (select 1 from people where color = p_color and id <> p_id) then
    raise exception 'colour taken' using errcode = '23505';
  end if;
  if p_avatar is distinct from (select avatar from people where id = p_id) and exists (select 1 from people where avatar = p_avatar and id <> p_id) then
    raise exception 'avatar taken' using errcode = '23505';
  end if;
  update people set color = coalesce(p_color, color), avatar = coalesce(p_avatar, avatar) where id = p_id;
  if not found then raise exception 'not found'; end if;
  return query select * from people where id = p_id;
end;
$$;

-- Move everyone off the old colours, keeping each one close to what they had.
update people p set color = m.new from (values
  ('#ffcc33','#ffd43b'),('#facc15','#ffd43b'),('#fbbf24','#c69c6d'),('#a78bfa','#9775fa'),('#c084fc','#be4bdb'),
  ('#e879f9','#be4bdb'),('#22d3ee','#15aabf'),('#2dd4bf','#38d9a9'),('#38bdf8','#74c0fc'),('#60a5fa','#4c6ef5'),
  ('#fb7185','#f783ac'),('#f472b6','#d6336c'),('#f87171','#fa5252'),('#fb923c','#ff922b'),('#4ade80','#40c057'),
  ('#a3e635','#a9e34b')) m(old, new)
where p.color = m.old;
