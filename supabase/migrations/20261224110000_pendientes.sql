-- Centro de pendientes. Solo agrega: la lista sale de los estados y las fichas que ya existen, y nada se quita.
-- Una tarea se cierra sola cuando su origen deja de estar pendiente y queda en el historial.
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  scope text not null default 'family' check (scope in ('family','solo')),
  money boolean not null default false,
  shared boolean not null default false, -- las demás personas solo ven las compartidas
  area text not null check (area in ('transportes','excursiones','alojamientos','documentacion','pagos')),
  kind text not null check (kind in ('compra','decision','confirmacion','opcional','pago','gestion')),
  title text not null check (length(title) between 1 and 300), detail text,
  on_site boolean not null default false, -- se resuelve en destino: nunca avisa
  city_id text, event_id uuid, lodging_id uuid, expense_id uuid, day date,
  due_on date, due_set boolean not null default false, remind_at timestamptz, reminded_at timestamptz,
  state text not null default 'abierta' check (state in ('abierta','resuelta')),
  resolved_at timestamptz, resolved_via text check (resolved_via in ('app','ChatGPT','automatico')), resolution text,
  version int not null default 1, updated_by uuid, updated_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create index tasks_open on public.tasks(due_on) where state = 'abierta';
alter table public.tasks enable row level security;
revoke all on public.tasks from public, anon, authenticated;
grant select, insert on public.tasks to authenticated;
grant update (state, due_on, remind_at, resolution) on public.tasks to authenticated;
create policy read on public.tasks for select to authenticated using (
  (select private.is_admin()) or (shared and private.can_scope(scope) and (not money or private.can_money(scope))));
create policy ins on public.tasks for insert to authenticated with check ((select private.is_admin()));
create policy upd on public.tasks for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create function private.tasks_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('portal.tareas', true), '') = '1' then return new; end if; -- lo escribe la sincronización
  if tg_op = 'INSERT' then new.key := 'propio:' || new.id; new.due_set := new.due_on is not null; new.version := 1;
  else
    new.version := old.version + 1;
    if new.due_on is distinct from old.due_on then new.due_set := true; end if;
    if new.remind_at is distinct from old.remind_at then new.reminded_at := null; end if;
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  if new.state = 'abierta' then new.resolved_at := null; new.resolved_via := null; new.resolution := null;
  elsif tg_op = 'INSERT' or old.state = 'abierta' then new.resolved_at := now(); new.resolved_via := case when auth.uid() is null then 'ChatGPT' else 'app' end; end if;
  if new.shared and concat_ws(' ', new.title, new.detail) ~* '(£|€|\$|\m(usd|eur|gbp|chf|ars)\M)\s?\d|\d\s?(£|€|\$|\m(usd|eur|gbp|chf|ars|euros?|libras?|d[oó]lares|francos)\M)' then
    raise exception 'Una tarea compartida la ve toda la familia: no puede llevar importes'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.tasks for each row execute function private.tasks_guard();

create function private.tarea_tipo(t text) returns text
language sql immutable set search_path = '' as $$
  select case when t ~* '^\s*(comprar|reservar|sacar)\M' then 'compra' when t ~* '^\s*(decidir|elegir|definir|evaluar|revisar (la )?alternativa|consultar (en|con la) familia)\M' then 'decision' else 'confirmacion' end
$$;
-- "antes del 05/06" vence el día anterior; si además dice una hora, vence ese día.
create function private.tarea_vence(t text, ref date) returns date
language plpgsql immutable set search_path = '' as $$
declare m text[] := regexp_match(t, 'antes del (\d{1,2})/(\d{1,2})( \d{1,2}:\d{2})?', 'i');
begin
  if m is null or ref is null then return null; end if;
  return make_date(extract(year from ref)::int, m[2]::int, m[1]::int) - case when m[3] is null then 1 else 0 end;
exception when others then return null;
end $$;
create function private.fecha_o_nada(t text) returns date
language plpgsql immutable set search_path = '' as $$ begin return case when t ~ '^\d{4}-\d{2}-\d{2}$' then t::date end; exception when others then return null; end $$;

-- Lo que hoy está pendiente según las fichas, las reservas, los gastos y los preparativos.
create function private.tareas_origen() returns table (key text, scope text, money boolean, shared boolean, area text, kind text, title text, detail text, on_site boolean, city_id text, event_id uuid, lodging_id uuid, expense_id uuid, day date, due_on date)
language sql stable security definer set search_path = '' as $$
  with ev as (
    select e.*, coalesce(e.details->>'compra', '') compra, case when e.kind in ('vuelo','tren','traslado') then 'transportes' else 'excursiones' end grupo from public.events e where e.status not in ('cancelado','libre')
  ), ev_it as (
    select e.id, e.scope, e.grupo, e.status, e.compra, e.title nombre, e.city_id, e.day, x.p, x.txt, coalesce(nullif(x.p->>'tipo', ''), private.tarea_tipo(x.txt)) tipo
    from ev e cross join lateral (select p, trim(case when jsonb_typeof(p) = 'string' then p #>> '{}' else p->>'texto' end) txt
      from jsonb_array_elements(case when jsonb_typeof(e.details->'pendientes') = 'array' then e.details->'pendientes' else '[]' end) p) x where x.txt <> '' and x.txt !~* '^fotos? '
  ), lo as (select l.* from public.lodgings l where l.status <> 'cancelado'
  ), choice as ( -- dos reservas activas para las mismas noches son una sola decisión
    select l.* from lo l where exists (select 1 from lo o where o.id <> l.id and o.scope = l.scope and o.city_id = l.city_id and o.checkin_date < l.checkout_date and l.checkin_date < o.checkout_date)
  ), lo_it as (
    select l.id, l.scope, l.name nombre, l.city_id, l.checkin_date, l.status, x.p, x.txt, coalesce(nullif(x.p->>'tipo', ''), private.tarea_tipo(x.txt)) tipo
    from lo l cross join lateral (select p, trim(case when jsonb_typeof(p) = 'string' then p #>> '{}' else p->>'texto' end) txt
      from jsonb_array_elements(case when jsonb_typeof(l.details->'pendientes') = 'array' then l.details->'pendientes' else '[]' end) p) x where x.txt <> '' and x.txt !~* '^fotos? '
  ), todo as (
    select 'evento:' || i.id || ':' || coalesce(nullif(i.p->>'clave', ''), md5(lower(i.txt))) key, i.scope, false money, coalesce((i.p->>'compartido')::boolean, false) shared, i.grupo area, case when i.status = 'opcional' then 'opcional' else i.tipo end kind,
      i.nombre || ': ' || lower(left(i.txt, 1)) || substr(i.txt, 2) title, i.p->>'detalle' detail, (i.compra = 'en_destino' and i.tipo = 'compra') or coalesce((i.p->>'en_destino')::boolean, false) on_site,
      i.city_id, i.id event_id, null::uuid lodging_id, null::uuid expense_id, i.day, coalesce(private.fecha_o_nada(i.p->>'vence'), private.tarea_vence(i.txt, i.day)) due_on
    from ev_it i where not (i.status = 'confirmado' and i.tipo in ('compra','decision')) and not (i.compra = 'no_necesita' and i.tipo = 'compra')
    union all
    select 'evento:' || e.id || ':estado', e.scope, false, false, e.grupo, case when e.status = 'opcional' then 'opcional' when e.grupo = 'transportes' or e.compra <> '' then 'compra' else 'decision' end,
      e.title || case when e.grupo = 'transportes' then ': comprar los pasajes' when e.compra <> '' then ': comprar o reservar' else ': definir la visita' end, case when e.grupo = 'transportes' then e.description end, e.compra = 'en_destino',
      e.city_id, e.id, null, null, e.day, null
    from ev e where e.status <> 'confirmado' and not exists (select 1 from ev_it i where i.id = e.id and (i.tipo in ('compra','decision')))
      and (e.compra in ('anticipada','en_destino') or (e.status = 'pendiente' and e.compra <> 'no_necesita'))
    union all
    select 'elegir:' || c.city_id || ':' || min(c.checkin_date), c.scope, false, false, 'alojamientos', 'decision', 'Elegir alojamiento en ' || (select t.name from public.cities t where t.id = c.city_id) || ': ' || string_agg(c.name, ' o ' order by c.name),
      'Hay ' || count(*) || ' reservas activas para las mismas noches. Al cancelar la que no va, esto se resuelve solo.', false, c.city_id, null, null, null, min(c.checkin_date),
      (select min(coalesce(private.fecha_o_nada(i.p->>'vence'), private.tarea_vence(i.txt, i.checkin_date))) from lo_it i where i.tipo = 'decision' and i.id = any (array_agg(c.id)))
    from choice c group by c.city_id, c.scope
    union all
    select * from (select distinct on (i.city_id, i.checkin_date, lower(i.txt)) 'alojamiento:' || i.id || ':' || coalesce(nullif(i.p->>'clave', ''), md5(lower(i.txt))), i.scope, false, coalesce((i.p->>'compartido')::boolean, false), 'alojamientos', i.tipo,
      i.nombre || ': ' || lower(left(i.txt, 1)) || substr(i.txt, 2), i.p->>'detalle', coalesce((i.p->>'en_destino')::boolean, false), i.city_id, null::uuid, i.id, null::uuid, i.checkin_date, coalesce(private.fecha_o_nada(i.p->>'vence'), private.tarea_vence(i.txt, i.checkin_date))
      from lo_it i where not (i.tipo = 'decision' and i.txt ~* '^elegir' and i.id in (select c.id from choice c)) order by i.city_id, i.checkin_date, lower(i.txt), (i.status = 'alternativa'), i.id) a
    union all
    select 'gasto:' || x.id, x.scope, true, false, 'pagos', 'pago', case when x.status = 'estimado' then x.concept || ': confirmar el importe y pagar' else 'Pagar ' || x.concept end, x.notes, coalesce(x.notes ~* '\mse paga (en|al)\M', false), x.city_id, null, null, x.id, null, x.due_on
    from public.expenses x where x.status in ('pendiente','estimado') and not x.alternative
    union all
    select 'preparativo:' || g.id, g.scope, false, coalesce((g.body->>'compartido')::boolean, true), 'documentacion', coalesce(nullif(g.body->>'tipo', ''), 'gestion'), g.title, g.body->>'detalle', false, null, null, null, null, null,
      coalesce(private.fecha_o_nada(g.body->>'vence'), (select private.fecha_o_nada(s.data->>'start') from public.settings s limit 1) - (g.body->>'dias')::int)
    from public.guides g where g.kind = 'preparativo' and not coalesce((g.body->>'hecho')::boolean, false)
  ) select * from todo
$$;

create function private.tareas_sync() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('portal.tareas')), set_config('portal.tareas', '1', true);
  insert into public.tasks as t (key, scope, money, shared, area, kind, title, detail, on_site, city_id, event_id, lodging_id, expense_id, day, due_on) select * from private.tareas_origen()
  on conflict (key) do update set (scope, money, shared, area, kind, title, detail, on_site, city_id, event_id, lodging_id, expense_id, day) =
      (excluded.scope, excluded.money, excluded.shared, excluded.area, excluded.kind, excluded.title, excluded.detail, excluded.on_site, excluded.city_id, excluded.event_id, excluded.lodging_id, excluded.expense_id, excluded.day),
    due_on = case when t.due_set then t.due_on else excluded.due_on end,
    -- Lo que se cerró solo vuelve si su origen vuelve a estar pendiente. Lo que resolvió una persona, no.
    state = case when t.resolved_via = 'automatico' then 'abierta' else t.state end,
    resolved_at = case when t.resolved_via = 'automatico' then null else t.resolved_at end, resolution = case when t.resolved_via = 'automatico' then null else t.resolution end,
    resolved_via = nullif(t.resolved_via, 'automatico'), version = t.version + 1, updated_at = now()
  where t.resolved_via is not distinct from 'automatico' or (t.scope, t.money, t.shared, t.area, t.kind, t.title, t.detail, t.on_site, t.city_id, t.event_id, t.lodging_id, t.expense_id, t.day, case when not t.due_set then t.due_on end)
    is distinct from (excluded.scope, excluded.money, excluded.shared, excluded.area, excluded.kind, excluded.title, excluded.detail, excluded.on_site, excluded.city_id, excluded.event_id, excluded.lodging_id, excluded.expense_id, excluded.day, case when not t.due_set then excluded.due_on end);
  update public.tasks t set state = 'resuelta', resolved_at = now(), resolved_via = 'automatico', version = t.version + 1, updated_at = now(), resolution = case
      when exists (select 1 from public.events e where e.id = t.event_id and e.status = 'confirmado') then 'Quedó confirmado en el itinerario.'
      when exists (select 1 from public.events e where e.id = t.event_id and e.status = 'cancelado') then 'Se canceló la actividad.'
      when exists (select 1 from public.lodgings l where l.id = t.lodging_id and l.status = 'cancelado') then 'Se canceló el alojamiento.'
      when t.key like 'elegir:%' then 'Quedó una sola reserva.' when exists (select 1 from public.expenses x where x.id = t.expense_id and x.status = 'pagado') then 'Figura pagado.'
      else 'Dejó de figurar como pendiente.' end
  where t.state = 'abierta' and t.key not like 'propio:%' and not exists (select 1 from private.tareas_origen() o where o.key = t.key);
  perform set_config('portal.tareas', '', true);
end $$;
create function private.tareas_cambio() returns trigger
language plpgsql security definer set search_path = '' as $$ begin perform private.tareas_sync(); return null; end $$;
do $$ declare t text; begin
  foreach t in array array['events','lodgings','expenses','guides'] loop
    execute format('create trigger tareas after insert or update on public.%I for each statement execute function private.tareas_cambio()', t);
  end loop;
end $$;

-- ---------- Para ChatGPT ----------
create function private.ver_pendientes(p_historial boolean default false) returns table (id uuid, grupo text, tipo text, titulo text, detalle text, vence date, recordar timestamptz, en_destino boolean, compartido boolean, ambito text, estado text, resuelto_en timestamptz, resuelto_via text, nota text, evento uuid, alojamiento uuid, gasto uuid, propio boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.area, t.kind, t.title, t.detail, t.due_on, t.remind_at, t.on_site, t.shared, t.scope, t.state, t.resolved_at, t.resolved_via, t.resolution, t.event_id, t.lodging_id, t.expense_id, t.key like 'propio:%'
  from public.tasks t where p_historial or t.state = 'abierta' order by t.state, t.due_on nulls last, t.day nulls last, t.title
$$;
-- Sin id crea una tarea propia. Con id cambia fecha y recordatorio; en las propias, también el resto.
create function private.pendiente(p_datos jsonb, p_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; bad text; d jsonb := p_datos;
begin
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  select k into bad from jsonb_object_keys(d) k where k <> all (array['titulo','detalle','grupo','tipo','ambito','compartido','en_destino','vence','recordar','ciudad','evento','alojamiento']) limit 1;
  if bad is not null then raise exception 'Campo no admitido: %', bad; end if;
  if p_id is not null then
    select * into t from public.tasks x where x.id = p_id for update; if t.id is null then raise exception 'No existe ese pendiente'; end if;
    if t.key not like 'propio:%' then select k into bad from jsonb_object_keys(d) k where k not in ('vence','recordar') limit 1;
      if bad is not null then raise exception 'Este pendiente sale de una ficha: % se cambia en su origen', bad; end if; end if;
  else t.id := gen_random_uuid(); t.key := '-'; t.scope := 'family'; t.money := false; t.shared := false; t.on_site := false; t.kind := 'gestion'; t.state := 'abierta'; end if;
  t.title := coalesce(d->>'titulo', t.title); t.area := coalesce(d->>'grupo', t.area); t.kind := coalesce(d->>'tipo', t.kind); t.scope := coalesce(d->>'ambito', t.scope);
  t.shared := coalesce((d->>'compartido')::boolean, t.shared); t.on_site := coalesce((d->>'en_destino')::boolean, t.on_site);
  if d ? 'detalle' then t.detail := d->>'detalle'; end if; if d ? 'vence' then t.due_on := (d->>'vence')::date; end if; if d ? 'recordar' then t.remind_at := (d->>'recordar')::timestamptz; end if;
  if d ? 'ciudad' then t.city_id := d->>'ciudad'; end if; if d ? 'evento' then t.event_id := (d->>'evento')::uuid; end if; if d ? 'alojamiento' then t.lodging_id := (d->>'alojamiento')::uuid; end if;
  t.money := t.area = 'pagos' or t.money;
  if p_id is null then insert into public.tasks (id, key, scope, money, shared, area, kind, title, detail, on_site, city_id, event_id, lodging_id, due_on, remind_at)
    values (t.id, t.key, t.scope, t.money, t.shared, t.area, t.kind, t.title, t.detail, t.on_site, t.city_id, t.event_id, t.lodging_id, t.due_on, t.remind_at);
  else update public.tasks x set (scope, money, shared, area, kind, title, detail, on_site, city_id, event_id, lodging_id, due_on, remind_at) =
    (t.scope, t.money, t.shared, t.area, t.kind, t.title, t.detail, t.on_site, t.city_id, t.event_id, t.lodging_id, t.due_on, t.remind_at) where x.id = p_id; end if;
  return (select jsonb_build_object('id', x.id, 'titulo', x.title, 'vence', x.due_on, 'recordar', x.remind_at) from public.tasks x where x.id = t.id);
end $$;
create function private.resolver_pendiente(p_id uuid, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  update public.tasks x set state = 'resuelta', resolution = p_nota where x.id = p_id and x.state = 'abierta' returning * into t;
  if t.id is null then raise exception 'No hay un pendiente abierto con ese id'; end if;
  return jsonb_build_object('id', t.id, 'titulo', t.title, 'estado', t.state);
end $$;
create function private.reabrir_pendiente(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  update public.tasks x set state = 'abierta' where x.id = p_id and x.state = 'resuelta' returning * into t;
  if t.id is null then raise exception 'No hay un pendiente resuelto con ese id'; end if;
  return jsonb_build_object('id', t.id, 'titulo', t.title, 'estado', t.state);
end $$;
-- Compra o reserva hecha: confirma el evento con los datos que se pasen y cierra lo que quedaba por comprar o decidir.
create function private.confirmar_compra(p_evento uuid, p_titulo text, p_datos jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.events; r jsonb; antes uuid[];
begin
  select * into e from public.events x where x.id = p_evento for update;
  if e.id is null or e.title is distinct from p_titulo then raise exception 'El id y el título no coinciden con una actividad'; end if;
  select coalesce(array_agg(t.id), '{}') into antes from public.tasks t where t.event_id = p_evento and t.state = 'abierta';
  r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'events', 'id', p_evento, 'version', e.version, 'datos', p_datos || '{"status":"confirmado"}')), false, 'ChatGPT');
  if not (r->>'ok')::boolean then raise exception '%', r->>'error'; end if;
  return r || jsonb_build_object('cerrados', (select coalesce(jsonb_agg(t.title), '[]') from public.tasks t where t.id = any (antes) and t.state = 'resuelta'),
    'siguen_abiertos', (select coalesce(jsonb_agg(t.title), '[]') from public.tasks t where t.event_id = p_evento and t.state = 'abierta'));
end $$;

-- Los recordatorios de un pendiente salen una sola vez, y nunca si ya se resolvió o se resuelve en destino.
create or replace function public.push_claim() returns table (endpoint text, p256dh text, auth text, title text, reminder uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    update public.reminders r set sent_at = now()
    where r.sent_at is null and r.fires_at <= now() and r.fires_at > now() - interval '6 hours'
    returning r.id, r.title, r.scope, r.money, true as shared
  ), tareas as (
    update public.tasks t set reminded_at = now()
    where t.state = 'abierta' and not t.on_site and t.reminded_at is null and t.remind_at <= now() and t.remind_at > now() - interval '6 hours'
    returning t.id, t.title, t.scope, t.money, t.shared
  )
  select s.endpoint, s.p256dh, s.auth, d.title, d.id
  from (select * from due union all select * from tareas) d join public.push_subscriptions s on case
    when d.scope = 'solo' or not d.shared then private.role_of(s.user_id) = 'admin'
    when d.money then private.role_of(s.user_id) in ('admin','budget')
    else private.role_of(s.user_id) is not null end;
end $$;

revoke all on function private.tasks_guard(), private.tarea_tipo(text), private.tarea_vence(text,date), private.fecha_o_nada(text), private.tareas_origen(), private.tareas_sync(), private.tareas_cambio(),
  private.ver_pendientes(boolean), private.pendiente(jsonb,uuid), private.resolver_pendiente(uuid,text), private.reabrir_pendiente(uuid), private.confirmar_compra(uuid,text,jsonb) from public, anon, authenticated;
select private.tareas_sync();
