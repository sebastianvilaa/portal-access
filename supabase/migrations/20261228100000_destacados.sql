-- Los destacados de cada ciudad: un registro por lugar en la tabla guides. Con ficha propia, o citando la actividad o la alternativa que ya lo explica.
alter table public.guides drop constraint guides_kind_check,
  add constraint guides_kind_check check (kind in ('pais','frases','contacto','curiosidad','preparativo','dia','idea','comer','destacado'));
do $m$
declare f text := pg_get_functiondef('private.guia_check()'::regprocedure); n text;
begin
  n := replace(f, $a$comer boolean := new.kind = 'comer';$a$, $b$comer boolean := new.kind = 'comer'; destacado boolean := new.kind = 'destacado'; cita boolean := new.kind = 'destacado' and new.body ?| array['evento','idea'];$b$);
  n := replace(n, $a$not in ('dia','idea','comer') then$a$, $b$not in ('dia','idea','comer','destacado') then$b$);
  n := replace(n, $a$    when idea then array[$a$, $b$    when cita then array['ciudad','resumen','evento','idea','oculto']
    when destacado then array['ciudad','resumen','especial','ver','duracion','lugar','lat','lng','fotos','enlace','oculto']
    when idea then array[$b$);
  n := replace(n, $a$if coalesce(trim(b->>'resumen'), '') = '' then$a$, $b$if not cita and coalesce(trim(b->>'resumen'), '') = '' then$b$);
  n := replace(n, $a$  if comer then$a$, $b$  if destacado then
    if b ? 'evento' and b ? 'idea' then raise exception 'Un destacado cita un evento o una alternativa, no los dos'; end if;
    if b ? 'evento' and not exists (select 1 from public.events e where e.id::text = b->>'evento' and e.scope = new.scope) then raise exception 'No existe el evento % en este tramo', b->>'evento'; end if;
    if b ? 'idea' and not exists (select 1 from public.guides g where g.id = b->>'idea' and g.kind = 'idea' and g.scope = new.scope and g.body->>'ciudad' = c.id) then raise exception 'No existe la alternativa % en %', b->>'idea', c.name; end if;
    if not cita and coalesce(trim(b->>'especial'), '') = '' then raise exception 'Falta especial: qué es y por qué vale la pena'; end if;
    if jsonb_typeof(coalesce(b->'ver', '[]')) <> 'array' then raise exception 'ver es una lista'; end if;
  elsif comer then$b$);
  if n not like '%cita boolean%' or n not like '%''comer'',''destacado'') then%' or n not like '%when cita then%' or n not like '%if not cita and coalesce(trim(b->>''resumen'')%' or n not like '%elsif comer then%' then raise exception 'guia_check cambió: revisar esta migración'; end if;
  execute n;
end $m$;
