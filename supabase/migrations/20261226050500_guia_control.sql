-- Controles de la guía, vengan los datos de la app o del conector. El formato está explicado en js/plan.js.
-- Un dato que no se pueda sostener no entra: fotos sin crédito, referencias a otro ámbito, algo «confirmado» sin su reserva o importes sueltos.
create function private.guia_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b jsonb := new.body; c public.cities; x jsonb; k text; allowed text[]; idea boolean := new.kind = 'idea';
begin
  if new.kind not in ('dia','idea') then return new; end if;
  allowed := case when idea then array['ciudad','resumen','especial','ver','duracion','lugar','lat','lng','precio','verificado','encaja','cambio','fotos','enlace','oculto']
    else array['ciudad','dia','resumen','foto','estado','recorrido','bloques','oculto'] end;
  select j into k from jsonb_object_keys(b) j where j <> all (allowed) limit 1;
  if k is not null then raise exception 'Clave no admitida en %: %', new.kind, k; end if;
  select * into c from public.cities where id = b->>'ciudad';
  if c.id is null then raise exception 'No existe la ciudad %', coalesce(b->>'ciudad', '(vacía)'); end if;
  if c.scope <> new.scope then raise exception 'El ámbito tiene que ser el de la ciudad: %', c.scope; end if;
  if coalesce(trim(b->>'resumen'), '') = '' then raise exception 'Falta el resumen'; end if;

  if idea then
    if coalesce(b->>'cambio', '') not in ('libre','reemplaza') then raise exception 'cambio es libre o reemplaza'; end if;
    if coalesce(trim(b->>'encaja'), '') = '' then raise exception 'Falta encaja: cuándo entraría en el itinerario'; end if;
    if b ? 'precio' and private.fecha_o_nada(b->>'verificado') is null then raise exception 'Un precio orientativo lleva verificado, con la fecha en que se revisó'; end if;
  else
    if private.fecha_o_nada(b->>'dia') is null or (b->>'dia')::date not between c.arrives and c.departs then raise exception 'El día tiene que estar entre % y %', c.arrives, c.departs; end if;
    if exists (select 1 from public.guides g where g.kind = 'dia' and g.id <> new.id and g.body->>'ciudad' = c.id and g.body->>'dia' = b->>'dia' and not coalesce((g.body->>'oculto')::boolean, false)) and not coalesce((b->>'oculto')::boolean, false) then
      raise exception 'Ese día ya tiene su guía en %: se edita esa', c.name; end if;
    if b ? 'estado' and b->>'estado' not in ('definido','propuesta') then raise exception 'estado es definido o propuesta'; end if;
    if jsonb_typeof(coalesce(b->'bloques', '[]')) <> 'array' then raise exception 'bloques es una lista'; end if;
    for x in select * from jsonb_array_elements(coalesce(b->'bloques', '[]')) loop
      if coalesce(x->>'momento', '') not in ('manana','mediodia','tarde','atardecer','noche') then raise exception 'momento es manana, mediodia, tarde, atardecer o noche'; end if;
      select j into k from jsonb_object_keys(x) j where j <> all (array['momento','titulo','nota','lugares','cerca','opciones','consejos','practico']) limit 1;
      if k is not null then raise exception 'Clave no admitida en un bloque: %', k; end if;
    end loop;
    for x in select * from jsonb_path_query(b, '$.bloques[*].*[*] ? (@.type() == "object")') loop
      select j into k from jsonb_object_keys(x) j where j <> all (array['evento','alojamiento','idea','nombre','texto','ver','duracion','lugar','estado','enlace','foto','tipo']) limit 1;
      if k is not null then raise exception 'Clave no admitida en un lugar: %', k; end if;
      if not x ?| array['evento','alojamiento','idea','nombre','tipo'] then raise exception 'Cada lugar lleva nombre, evento, alojamiento o idea'; end if;
      if x ? 'evento' and not exists (select 1 from public.events e where e.id::text = x->>'evento' and e.scope = new.scope) then raise exception 'No existe el evento % en este tramo', x->>'evento'; end if;
      if x ? 'idea' and not exists (select 1 from public.guides g where g.id = x->>'idea' and g.kind = 'idea' and g.scope = new.scope) then raise exception 'No existe la alternativa % en este tramo', x->>'idea'; end if;
      if x ? 'alojamiento' and x->>'alojamiento' not in ('ingreso','salida') then raise exception 'alojamiento es ingreso o salida'; end if;
      if x ? 'estado' and x->>'estado' not in ('planificado','opcional','pendiente') then raise exception 'Solo un evento cargado puede figurar como confirmado'; end if;
    end loop;
  end if;

  if new.scope = 'family' and concat_ws(' ', new.title, (b - 'precio')::text) ~* '(£|€|\$|\m(usd|eur|gbp|chf|ars)\M)\s?\d|\d\s?(£|€|\$|\m(usd|eur|gbp|chf|ars|euros?|libras?|d[oó]lares|francos)\M)' then
    raise exception 'Los importes van solo en precio, dentro de una alternativa'; end if;
  if exists (select 1 from jsonb_path_query(b, '$.**.enlace') e where e #>> '{}' !~ '^https://') then raise exception 'El enlace tiene que empezar con https'; end if;
  for x in select * from jsonb_path_query(b, '$.**{0 to 4}.foto') union select * from jsonb_path_query(b, '$.fotos[*]') loop
    if jsonb_typeof(x) <> 'object' or coalesce(x->>'path', '') !~ ('^media/' || new.scope || '/[A-Za-z0-9._-]+$') then raise exception 'La foto tiene que estar en media/%/', new.scope; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'trip' and o.name = x->>'path') then raise exception 'No existe la foto %', x->>'path'; end if;
    if coalesce(trim(x->>'credit'), '') = '' then raise exception 'Falta el crédito de la foto %', x->>'path'; end if;
    if x ? 'pos' and coalesce(x->>'pos', '') !~ '^\d{1,3}% \d{1,3}%$' then raise exception 'pos se escribe como 50%% 40%%'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.guia_check() from public, anon, authenticated;
create trigger guia_check before insert or update on public.guides for each row execute function private.guia_check();
