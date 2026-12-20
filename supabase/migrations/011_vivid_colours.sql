-- Brighter, more vivid colours (same spectrum idea, one-for-one swap), and everyone
-- moved to the vivid version of the colour they had. Safe to run more than once.

create or replace function public.people_colors() returns text[]
language sql immutable as $$ select array['#ff1744','#00e5ff','#ffea00','#7c4dff','#00e676','#ff80ab','#2979ff','#ff6d00','#1de9b6','#d500f9','#c6ff00','#40c4ff','#f50057','#c69c6d','#ffffff']; $$;

update people p set color = m.new from (values ('#fa5252','#ff1744'),('#ff922b','#ff6d00'),('#ffd43b','#ffea00'),('#a9e34b','#c6ff00'),('#40c057','#00e676'),('#38d9a9','#1de9b6'),('#15aabf','#00e5ff'),('#74c0fc','#40c4ff'),('#4c6ef5','#2979ff'),('#9775fa','#7c4dff'),('#be4bdb','#d500f9'),('#d6336c','#f50057'),('#f783ac','#ff80ab'),('#f8f9fa','#ffffff')) m(old, new) where p.color = m.old;
