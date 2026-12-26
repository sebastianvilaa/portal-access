-- Un lugar de la guía puede llevar a las indicaciones de un transporte: traslado (id del evento) y parte (ida, viaje o llegada).
do $m$
declare f text := pg_get_functiondef('private.guia_check()'::regprocedure); n text;
begin
  n := replace(f, $a$'enlace','foto','tipo']$a$, $b$'enlace','foto','tipo','traslado','parte']$b$);
  n := replace(n, $a$      if x ? 'evento' and not exists$a$, $b$      if x ? 'traslado' and not exists (select 1 from public.events e where e.id::text = x->>'traslado' and e.scope = new.scope) then raise exception 'No existe el traslado % en este tramo', x->>'traslado'; end if;
      if x ? 'parte' and (x->>'parte' not in ('ida','viaje','llegada') or not x ? 'traslado') then raise exception 'parte es ida, viaje o llegada, y acompaña a traslado'; end if;
      if x ? 'evento' and not exists$b$);
  if n not like '%''traslado'',''parte'']%' or n not like '%No existe el traslado%' then raise exception 'guia_check cambió: revisar esta migración'; end if;
  execute n;
end $m$;
