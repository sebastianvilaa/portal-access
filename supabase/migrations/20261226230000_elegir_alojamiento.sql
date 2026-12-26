-- Dos reservas para las mismas noches son una sola elección. Quien administra elige desde la app; la otra sale del itinerario,
-- pero sigue activa y pendiente hasta que la cancele donde la reservó. La app no cancela nada y ninguna ficha se borra.
-- details.cancela_gratis: hasta cuándo se cancela sin cargo, en hora del lugar ("2040-05-18T15:00"). details.descartada: {fecha, por}.

-- Último día para resolver una reserva sin costo: el límite de cancelación o la víspera de su cobro, lo que llegue antes.
create function private.alojamiento_tope(p_id uuid) returns date
language sql stable security definer set search_path = '' as $$
  select least(private.fecha_o_nada(left(l.details->>'cancela_gratis', 10)),
    (select min(x.due_on) - 1 from public.expenses x where l.id = any (x.covers) and x.scope = l.scope and x.status <> 'pagado'))
  from public.lodgings l where l.id = p_id
$$;
-- Pocos avisos y a tiempo: un mes, una semana y un día antes, a las 10 de Argentina.
create function private.aviso_decision(p_vence date) returns timestamptz
language sql stable set search_path = '' as $$
  select min(x.at) from (select ((p_vence - n) + time '10:00') at time zone 'America/Argentina/Buenos_Aires' as at from unnest(array[30, 7, 1]) n) x where x.at > now()
$$;

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    -- La descartada deja de ser una opción y sus demás gestiones ya no importan.
    (1, 'private.tareas_origen()', $a$lo as (select l.* from public.lodgings l where l.status <> 'cancelado'$a$, $b$lo as (select l.* from public.lodgings l where l.status <> 'cancelado' and not (l.status = 'alternativa' and l.details ? 'descartada')$b$),
    (2, 'private.tareas_origen()', $a$string_agg(c.name, ' o ' order by c.name)$a$, $b$regexp_replace(string_agg(c.name, ' o ' order by c.name), ' o (h?o)', ' u \1', 'gi')$b$),
    (3, 'private.tareas_origen()', $a$Al cancelar la que no va, esto se resuelve solo.$a$, $b$Al elegir una, la otra sale del itinerario y queda pendiente cancelarla.$b$),
    (4, 'private.tareas_origen()', $a$(select min(coalesce(private.fecha_o_nada(i.p->>'vence'), private.tarea_vence(i.txt, i.checkin_date))) from lo_it i where i.tipo = 'decision' and i.id = any (array_agg(c.id)))$a$,
      $b$least((select min(coalesce(private.fecha_o_nada(i.p->>'vence'), private.tarea_vence(i.txt, i.checkin_date))) from lo_it i where i.tipo = 'decision' and i.id = any (array_agg(c.id))), min(private.alojamiento_tope(c.id)))$b$),
    (5, 'private.tareas_origen()', $a$  ) select * from todo$a$, $b$    union all
    select 'cancelar:' || l.id, l.scope, false, false, 'alojamientos', 'gestion', 'Cancelar la reserva de ' || l.name, 'No es la elegida, pero sigue activa. La app no la cancela: hay que hacerlo donde se reservó.', false, l.city_id, null, l.id, null, l.checkin_date, private.alojamiento_tope(l.id)
    from public.lodgings l where l.status = 'alternativa' and l.details ? 'descartada'
  ) select * from todo$b$),
    (6, 'private.tareas_sync()', $a$when t.key like 'elegir:%' then 'Quedó una sola reserva.'$a$, $b$when t.key like 'elegir:%' then coalesce((select 'Elegiste ' || e.name || '.' from public.lodgings d join public.lodgings e on e.id::text = d.details->'descartada'->>'por' where d.city_id = t.city_id and d.scope = t.scope and d.status = 'alternativa' limit 1), 'Quedó una sola reserva.')$b$),
    (7, 'private.tareas_sync()', $a$  perform set_config('portal.tareas', '', true);$a$, $b$  -- El recordatorio siguiente se programa solo. Uno puesto a mano se respeta y, cuando pasa, siguen los automáticos.
  update public.tasks t set remind_at = private.aviso_decision(t.due_on), reminded_at = null, version = t.version + 1, updated_at = now()
  where t.state = 'abierta' and t.key ~ '^(elegir|cancelar):' and private.aviso_decision(t.due_on) is not null
    and (t.remind_at is null or t.remind_at < now() - interval '6 hours' or t.remind_at >= t.due_on + 1);
  perform set_config('portal.tareas', '', true);$b$),
    -- Si cambia el plazo, el aviso automático que ya estaba programado se vuelve a calcular.
    (8, 'private.tareas_sync()', $a$due_on = case when t.due_set then t.due_on else excluded.due_on end,$a$, $b$due_on = case when t.due_set then t.due_on else excluded.due_on end,
    remind_at = case when t.key ~ '^(elegir|cancelar):' and not t.due_set and excluded.due_on is distinct from t.due_on and t.remind_at = private.aviso_decision(t.due_on) then null else t.remind_at end,$b$),
    (9, 'public.push_claim()', $a$returning t.id, t.title, t.scope$a$, $b$returning t.id, t.title || case when t.key ~ '^(elegir|cancelar):' and t.due_on is not null then ' (hasta el ' || to_char(t.due_on, 'FMDD/FMMM') || ')' else '' end, t.scope$b$)
  ) v(n, f, a, b) order by n loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto % a cambiar en %', r.n, r.f; end if;
    execute fixed;
  end loop;
end $$;

-- elegir: se queda con p_id. cancelada: p_id, ya descartada, se canceló donde se había reservado. reabrir: vuelve a quedar por decidir.
create function public.alojamiento_elegir(p_id uuid, p_accion text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lodgings; otras uuid[]; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if not coalesce(private.is_admin(), false) then raise exception 'Solo quien administra puede elegir' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('portal.elegir'));
  select * into l from public.lodgings where id = p_id for update;
  if not found then raise exception 'No existe ese alojamiento'; end if;
  if l.status = 'cancelado' then raise exception 'Esa reserva ya figura cancelada'; end if;
  otras := array(select o.id from public.lodgings o where o.id <> l.id and o.scope = l.scope and o.city_id = l.city_id and o.status <> 'cancelado' and o.checkin_date < l.checkout_date and l.checkin_date < o.checkout_date);
  if p_accion = 'elegir' then
    if cardinality(otras) = 0 then raise exception 'Ya no hay otra reserva para esas noches'; end if;
    update public.lodgings set status = 'alternativa', details = details || jsonb_build_object('descartada', jsonb_build_object('fecha', hoy, 'por', p_id)) where id = any (otras);
    update public.lodgings set status = 'confirmado', details = details - 'descartada' where id = p_id;
    -- En el presupuesto suma la elegida. Lo que ya se pagó sigue contando, aunque sea de la otra.
    update public.expenses x set alternative = not (p_id = any (x.covers)) where x.scope = l.scope and x.status <> 'pagado' and x.covers && (otras || p_id) and x.covers <@ (otras || p_id) and x.alternative = (p_id = any (x.covers));
  elsif not (l.status = 'alternativa' and l.details ? 'descartada') then raise exception 'Primero hay que elegir con cuál se quedan';
  elsif p_accion = 'cancelada' then
    update public.lodgings set status = 'cancelado', details = (details - 'descartada') || jsonb_build_object('cancelacion', jsonb_build_object('fecha', hoy, 'motivo', 'Se eligió el otro alojamiento.', 'reemplazo', l.details->'descartada'->'por')) where id = p_id;
  elsif p_accion = 'reabrir' then
    update public.lodgings set details = details - 'descartada' where (id = any (otras) or id = p_id) and details ? 'descartada';
  else raise exception 'Acción desconocida'; end if;
end $$;
revoke all on function public.alojamiento_elegir(uuid,text) from public, anon;
grant execute on function public.alojamiento_elegir(uuid,text) to authenticated;
revoke all on function private.alojamiento_tope(uuid), private.aviso_decision(date) from public, anon, authenticated;
select private.tareas_sync();
