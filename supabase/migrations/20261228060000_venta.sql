-- Cuándo se puede comprar cada pendiente. El dato vive en la ficha (events.details.venta o el body de un preparativo) y se copia
-- a su pendiente. En los pendientes sueltos vive en el propio pendiente. Solo agrega: no cambia estados, reservas ni gastos.
-- venta: { estado: 'abierta' | 'cerrada', accion: 'comprar' | 'reservar' | 'pedir', desde, hasta, confirmada, nota, revisado }
-- Sin `confirmada`, las fechas son una estimación. Cerrada y sin fechas: todavía no se anunció nada.
alter table public.tasks add column venta jsonb;

create function private.venta_control(v jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare bad text; k text; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if jsonb_typeof(v) is distinct from 'object' then raise exception 'La venta es un objeto con estado, fechas y nota'; end if;
  v := jsonb_strip_nulls(v);
  select x into bad from jsonb_object_keys(v) x where x <> all (array['estado','accion','desde','hasta','confirmada','nota','revisado']) limit 1;
  if bad is not null then raise exception 'Campo no admitido en venta: %', bad; end if;
  if coalesce(v->>'estado', '') not in ('abierta','cerrada') then raise exception 'El estado de la venta es abierta o cerrada'; end if;
  if coalesce(v->>'accion', 'comprar') not in ('comprar','reservar','pedir') then raise exception 'La acción es comprar, reservar o pedir'; end if;
  foreach k in array array['desde','hasta','revisado'] loop
    if v ? k and private.fecha_o_nada(v->>k) is null then raise exception 'La fecha «%» va como AAAA-MM-DD', k; end if; end loop;
  if v ? 'confirmada' and jsonb_typeof(v->'confirmada') <> 'boolean' then raise exception 'confirmada es true o false'; end if;
  if v->>'desde' > v->>'hasta' then raise exception 'La ventana termina antes de empezar'; end if;
  if v->>'estado' = 'abierta' and (v ? 'desde' or v ? 'hasta') then raise exception 'Si ya está a la venta no lleva fechas'; end if;
  if coalesce((v->>'confirmada')::boolean, false) and (v->>'desde' is null or v ? 'hasta') then raise exception 'Una fecha confirmada lleva solo «desde»'; end if;
  if v->>'nota' ~* '(£|€|\$|\m(usd|eur|gbp|chf|ars)\M)\s?\d|\d\s?(£|€|\$|\m(usd|eur|gbp|chf|ars|euros?|libras?|d[oó]lares|francos)\M)' then raise exception 'La nota no lleva importes: la puede ver toda la familia'; end if;
  if length(v->>'nota') > 220 then raise exception 'La nota va en una o dos frases cortas'; end if;
  return v || jsonb_build_object('revisado', coalesce(v->>'revisado', hoy::text));
end $$;

do $$ declare src text; fixed text;
begin
  src := pg_get_functiondef('private.tareas_sync()'::regprocedure);
  fixed := replace(src, $a$  perform set_config('portal.tareas', '', true);$a$, $b$  update public.tasks t set venta = x.v, version = t.version + 1, updated_at = now()
  from (select k.id, case when k.kind in ('compra','opcional','gestion') then nullif(coalesce(e.details->'venta', g.body->'venta'), 'null') end v from public.tasks k left join public.events e on e.id = k.event_id left join public.guides g on k.key = 'preparativo:' || g.id where k.key ~ '^(evento|preparativo):') x
  where x.id = t.id and t.state = 'abierta' and t.venta is distinct from x.v;
  perform set_config('portal.tareas', '', true);$b$);
  if fixed = src then raise exception 'No se encontró el texto a cambiar en tareas_sync'; end if;
  execute fixed;
end $$;

-- ---------- Para ChatGPT ----------
-- Carga o corrige cuándo se puede comprar un pendiente, por su id. Con null lo quita. Escribe en la ficha que corresponde.
create function private.venta(p_id uuid, p_venta jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; v jsonb := 'null'; r jsonb;
begin
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  select * into t from public.tasks x where x.id = p_id and x.state = 'abierta';
  if t.id is null then raise exception 'No hay un pendiente abierto con ese id'; end if;
  if t.kind not in ('compra','opcional','gestion') then raise exception 'Solo las compras, los opcionales y los trámites llevan fecha de venta'; end if;
  if jsonb_typeof(p_venta) <> 'null' then v := private.venta_control(p_venta); end if;
  if t.key like 'evento:%' then
    r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'events', 'id', t.event_id, 'datos', jsonb_build_object('details', jsonb_build_object('venta', v)))), false, 'ChatGPT');
  elsif t.key like 'preparativo:%' then
    r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'guides', 'id', substr(t.key, 13), 'datos', jsonb_build_object('body', jsonb_build_object('venta', v)))), false, 'ChatGPT');
  elsif t.key like 'propio:%' then update public.tasks x set venta = nullif(v, 'null') where x.id = p_id;
  else raise exception 'Este pendiente no es una compra'; end if;
  if not coalesce((r->>'ok')::boolean, true) then raise exception '%', r->>'error'; end if;
  return (select jsonb_build_object('id', x.id, 'titulo', x.title, 'venta', x.venta) from public.tasks x where x.id = p_id);
end $$;
-- Las compras abiertas con su dato. `revisar`: falta cargarlo, ya llegó la fecha o hace más de 30 días que nadie lo mira.
create function private.ver_ventas() returns table (id uuid, titulo text, tipo text, dia date, venta jsonb, revisar boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.kind, t.day, t.venta, t.venta is null or t.venta->>'estado' = 'cerrada'
    and (coalesce(private.fecha_o_nada(t.venta->>'desde'), private.fecha_o_nada(t.venta->>'hasta')) <= current_date or coalesce(private.fecha_o_nada(t.venta->>'revisado'), '-infinity') < current_date - 30)
  from public.tasks t where t.state = 'abierta' and not t.on_site and (t.kind = 'compra' or t.venta is not null) order by t.day nulls last, t.title
$$;
revoke all on function private.venta_control(jsonb), private.venta(uuid,jsonb), private.ver_ventas() from public, anon, authenticated;
