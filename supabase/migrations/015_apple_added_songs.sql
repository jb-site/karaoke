-- Songs added straight to the Apple Music playlist (Apple TV, iPad) come in as "Apple Music".
-- Anyone can then say who really added one; that person becomes its singer too.
update public.songs set requested_by = 'Apple Music' where requested_by = 'iPad';
create or replace function public.set_song_adder(p_song_id bigint, p_name text)
returns void
language plpgsql security definer set search_path = public as $$
declare n text := left(trim(coalesce(p_name, '')), 40);
begin
  if n = '' then raise exception 'name needed'; end if;
  update songs set requested_by = n, singers = '{}'
   where id = p_song_id and requested_by = 'Apple Music';
  if not found then raise exception 'not allowed'; end if;
end $$;
revoke all on function public.set_song_adder(bigint, text) from public;
grant execute on function public.set_song_adder(bigint, text) to anon, authenticated;
