-- Colours: the picker shows them in spectrum order; new people get the free colour
-- that stands out most from those already taken (this list's order). Music avatars first.
-- Safe to run more than once.

create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#fa5252','#15aabf','#ffd43b','#9775fa','#40c057','#f783ac','#4c6ef5','#ff922b','#38d9a9','#be4bdb','#a9e34b','#74c0fc','#d6336c','#c69c6d','#f8f9fa']; $$;
create or replace function public.people_avatars() returns text[]
language sql immutable as $$ select array['🎤','🎧','🎸','🎷','🎺','🎻','🎹','🥁','🪕','🪗','🪘','🪇','🪈','🎼','🎵','🎶','📻','💿','📀','🪩','🔊','🕺','💃','🎙️','🦊','🐼','🐸','🦁','🐯','🐨','🐵','🐙','🦄','🐧','🦉','🐢','🦖','🐝','🦋','🐬','🐱','🐶','🐰','🐻','🐲','🐷','🐮','🐔','🦆','🦩','🦜','🐳','🦈','🦀','🦔','🦥','🦦','🦘','🐺','🐗','🦓','🦒','🐘','👽','🤖','👻','🤠','😎','🥳','🧙','🧛','🧜','🦸','🥷','👑','💎','🌟','🔥','🌈','🍕','🍩','🌮','🍉','🌵','🌻','🍄','🚀','⚡']; $$;
