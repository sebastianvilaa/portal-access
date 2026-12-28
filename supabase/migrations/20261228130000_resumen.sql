-- Resumen de la noche anterior: un solo aviso por persona, a las 22 de donde esté el grupo.
-- La función «resumen» arma el texto en el momento con lo que hay en el itinerario; acá se decide quién recibe qué y que nada salga dos veces.
create table private.resumenes (
  user_id uuid not null references public.members(user_id) on delete cascade, day date not null, sent_at timestamptz not null default now(),
  primary key (user_id, day)
);
revoke all on private.resumenes from public, anon, authenticated;

-- Avisos sueltos que el resumen ya cuenta («Mañana, tren a…»): quedan guardados, pero no salen ni se muestran.
alter table public.reminders add column en_resumen boolean not null default false;
do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    ('public.push_claim()', $a$where r.sent_at is null and r.event_id is null and$a$),
    ('public.push_claim_event()', $a$where r.sent_at is null and r.event_id is not null and$a$)
  ) v(f, a) loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.a || ' not r.en_resumen and');
    if fixed = src then raise exception 'No se encontró el texto a cambiar en %', r.f; end if;
    execute fixed;
  end loop;
end $$;

/** El itinerario que ve cada grupo. Lo individual no sale de la base para quien no corresponde, y nunca van importes. */
create function private.resumen_datos(p_solo boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'scope', c.scope, 'name', c.name, 'tz', c.tz, 'lat', c.lat, 'lng', c.lng, 'arrives', c.arrives, 'departs', c.departs) order by c.position), '[]') from public.cities c where p_solo or c.scope = 'family'),
    'lodgings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'scope', l.scope, 'city_id', l.city_id, 'name', l.name, 'status', l.status, 'checkin_date', l.checkin_date, 'checkin_time', l.checkin_time, 'checkout_date', l.checkout_date, 'checkout_time', l.checkout_time,
      'details', jsonb_build_object('lat', l.details->'lat', 'lng', l.details->'lng', 'descartada', l.details->'descartada'))), '[]') from public.lodgings l where p_solo or l.scope = 'family'),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'scope', e.scope, 'city_id', e.city_id, 'kind', e.kind, 'title', e.title, 'status', e.status, 'day', e.day, 'starts', e.starts, 'part', e.part, 'tz', e.tz, 'end_day', e.end_day, 'ends', e.ends, 'end_tz', e.end_tz, 'place', e.place,
      'details', (select coalesce(jsonb_object_agg(d.key, d.value), '{}') from jsonb_each(e.details) d where d.key = any (array['lat','lng','desde','hasta','viajan','anticipacion_min','salida_alojamiento','techo','pasaje_de'])))), '[]') from public.events e where p_solo or e.scope = 'family'),
    'guides', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'scope', g.scope, 'kind', g.kind, 'title', g.title, 'body', jsonb_build_object('ciudad', g.body->'ciudad', 'dia', g.body->'dia', 'oculto', g.body->'oculto', 'techo', g.body->'techo'))), '[]') from public.guides g where g.kind in ('dia','idea') and (p_solo or g.scope = 'family')))
$$;
/** Todo lo que necesita la función para una corrida. Con p_persona, solo esa persona y solo si administra: es el aviso de prueba. */
create function public.resumen_abrir(p_secret text default null, p_persona uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_persona is null then if not exists (select 1 from private.push_config where cron_secret = p_secret) then return null; end if;
  elsif private.role_of(p_persona) is distinct from 'admin' then return null; end if;
  return jsonb_build_object(
    'vapid', (select vapid from private.push_config), 'home', (select data->>'home_tz' from public.settings where id = 1),
    'familia', private.resumen_datos(false), 'todo', private.resumen_datos(true),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'nombre', m.display_name, 'todo', m.role = 'admin',
        'enviados', (select coalesce(jsonb_agg(r.day), '[]') from private.resumenes r where r.user_id = m.user_id),
        'telefonos', (select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'keys', jsonb_build_object('p256dh', s.p256dh, 'auth', s.auth))) from public.push_subscriptions s where s.user_id = m.user_id))), '[]')
      from public.members m where private.role_of(m.user_id) is not null and (p_persona is null or m.user_id = p_persona) and exists (select 1 from public.push_subscriptions s where s.user_id = m.user_id)));
end $$;
/** Reserva el envío. Si dos corridas coinciden, solo una recibe true. Con p_soltar lo devuelve, cuando no llegó a ningún teléfono. */
create function public.resumen_tomar(p_persona uuid, p_dia date, p_soltar boolean default false) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_soltar then delete from private.resumenes where user_id = p_persona and day = p_dia; return found; end if;
  insert into private.resumenes(user_id, day) values (p_persona, p_dia) on conflict do nothing; return found;
end $$;
/** Solo durante el viaje: el resto del año no llama a nadie. */
create function private.resumen_revisar() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_subscriptions) and now() between (select min(arrives) - 4 from public.cities) and (select max(departs) + 1 from public.cities) then
    perform net.http_post(url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/resumen', headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)), body := '{}'::jsonb, timeout_milliseconds := 45000);
  end if;
end $$;
revoke all on function private.resumen_datos(boolean), public.resumen_abrir(text, uuid), public.resumen_tomar(uuid, date, boolean), private.resumen_revisar() from public, anon, authenticated;
grant execute on function public.resumen_abrir(text, uuid), public.resumen_tomar(uuid, date, boolean) to service_role;
