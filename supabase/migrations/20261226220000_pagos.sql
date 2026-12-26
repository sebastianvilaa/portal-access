-- Qué está pagado y qué falta pagar, para marcarlo en el itinerario. La familia recibe solo el estado: ni importes, ni quién pagó, ni qué gasto es.
-- Solo agrega. covers: las actividades, los transportes o los alojamientos que paga ese gasto.
alter table public.expenses add column covers uuid[] not null default '{}';
comment on column public.expenses.covers is 'Ids de events o lodgings que paga este gasto, del mismo ámbito. Si el gasto tiene su comprobante vinculado a la actividad, no hace falta.';

create function private.covers_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if tg_op = 'UPDATE' and new.covers = old.covers and new.scope = old.scope then return new; end if;
  select x into u from unnest(new.covers) x where not exists (select 1 from public.events e where e.id = x and e.scope = new.scope) and not exists (select 1 from public.lodgings l where l.id = x and l.scope = new.scope) limit 1;
  if u is not null then raise exception 'Lo que paga este gasto tiene que ser de su mismo tramo: familiar o individual'; end if;
  return new;
end $$;
create trigger covers_check before insert or update on public.expenses for each row execute function private.covers_check();

create table public.pagos (
  ref uuid primary key, scope text not null check (scope in ('family','solo')),
  estado text check (estado in ('pagado','falta')) -- null: dejó de saberse o de corresponder
);
alter table public.pagos enable row level security;
revoke all on public.pagos from public, anon, authenticated;
grant select on public.pagos to authenticated;
create policy read on public.pagos for select to authenticated using (private.can_scope(scope));

-- Manda el gasto. Sin gasto cargado, falta pagar solo lo que hay que comprar: reservar o estar confirmado no dice nada sobre el pago.
create function private.pagos_origen() returns table (ref uuid, scope text, estado text)
language sql stable security definer set search_path = '' as $$
  with ficha as (
    select e.id, e.scope, e.status in ('pendiente','planificado') and coalesce(e.details->>'compra', '') <> 'no_necesita' and (
        coalesce(e.details->>'compra', '') in ('anticipada','en_destino') or (e.status = 'pendiente' and e.kind in ('vuelo','tren','traslado'))
        or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(e.details->'pendientes') = 'array' then e.details->'pendientes' else '[]' end) p
          where case when jsonb_typeof(p) = 'string' then p #>> '{}' else p->>'texto' end ~* '^\s*comprar\M')) comprar
    from public.events e where e.status not in ('cancelado','libre')
    union all select l.id, l.scope, false from public.lodgings l where l.status not in ('cancelado','alternativa')
  ), gasto as (
    select x.id, x.scope, x.status, unnest(x.covers) ref from public.expenses x where not x.alternative
    union select x.id, x.scope, x.status, coalesce(d.event_id, d.lodging_id) from public.expenses x join public.documents d on d.id = x.document_id where not x.alternative
  ), todo as (
    select f.id, f.scope, case when count(g.id) = 0 then case when f.comprar then 'falta' end when bool_and(g.status = 'pagado') then 'pagado' else 'falta' end estado
    from ficha f left join gasto g on g.ref = f.id and g.scope = f.scope group by f.id, f.scope, f.comprar
  ) select * from todo where todo.estado is not null
$$;
-- Escribe solo lo que cambió: si no, los teléfonos volverían a bajar la tabla sin motivo.
create function private.pagos_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('portal.pagos'));
  insert into public.pagos as p select * from private.pagos_origen()
  on conflict (ref) do update set scope = excluded.scope, estado = excluded.estado where (p.scope, p.estado) is distinct from (excluded.scope, excluded.estado);
  update public.pagos p set estado = null where p.estado is not null and not exists (select 1 from private.pagos_origen() o where o.ref = p.ref);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['events','lodgings','expenses','documents'] loop
    execute format('create trigger pagos after insert or update or delete on public.%I for each statement execute function private.pagos_sync()', t);
  end loop;
end $$;
insert into public.pagos select * from private.pagos_origen();

-- Para revisar la carga: qué ícono lleva cada cosa y cuáles no tienen ninguno.
create function private.ver_pagos() returns table (dia date, titulo text, situacion text, pago text, ambito text, id uuid)
language sql stable security definer set search_path = '' as $$
  select * from (select e.day, e.title, e.status, coalesce(p.estado, 'sin dato'), e.scope, e.id from public.events e left join public.pagos p on p.ref = e.id where e.status not in ('cancelado','libre')
    union all select l.checkin_date, l.name, l.status, coalesce(p.estado, 'sin dato'), l.scope, l.id from public.lodgings l left join public.pagos p on p.ref = l.id where l.status <> 'cancelado') x order by 1, 2
$$;
revoke all on function private.covers_check(), private.pagos_origen(), private.pagos_sync(), private.ver_pagos() from public, anon, authenticated;

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    ('private.content_fields(text)', $a$'document_id','alternative'$a$, $a$'document_id','covers','alternative'$a$),
    ('public.novedades()', $a$'tasks','flight_status'$a$, $a$'tasks','pagos','flight_status'$a$)
  ) v(f, a, b) loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto a cambiar en %', r.f; end if;
    execute fixed;
  end loop;
end $$;
