-- «Viaja», en singular, cuando el vuelo es de una sola persona. Los avisos ya programados se reescriben.
do $$ declare f constant regprocedure := 'private.avisos_vuelo(uuid)'; src text := pg_get_functiondef(f); fixed text; v uuid;
begin
  fixed := replace(src, $a$coalesce('Viajan ' || nullif($a$, $b$coalesce(case when jsonb_typeof(e.details->'viajan') = 'array' and jsonb_array_length(e.details->'viajan') = 1 then 'Viaja ' else 'Viajan ' end || nullif($b$);
  if fixed = src then raise exception 'No se encontró el texto a cambiar'; end if;
  execute fixed;
  for v in select e.id from public.events e where e.kind = 'vuelo' and e.day >= current_date - 1 loop perform private.avisos_vuelo(v); end loop;
end $$;
