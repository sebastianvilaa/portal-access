-- Estado de los trenes: comparte tabla y pantalla con los vuelos. El tren se indica en events.details.tren:
-- { "red": "uk|ch|fr", "desde": "...", "hasta": "...", "numero": "...", "primer_tramo": true si hay trasbordo }. Sin ese dato no se consulta nada.
create table private.rail_polls (id bigint generated always as identity primary key, red text not null, event_id uuid, at timestamptz not null default now());
create index rail_polls_at on private.rail_polls(at);
revoke all on private.rail_polls from public, anon, authenticated, service_role;

/** Trenes a los que les toca una consulta. En la víspera solo Suiza y Francia: Darwin muestra las dos horas siguientes. */
create function private.rail_due(p_now timestamptz default now())
returns table(event_id uuid, red text, desde text, hasta text, numero text, day date, starts text, tz text, at timestamptz) language sql stable security definer set search_path = '' as $$
  with t as (
    select e.id, e.details->'tren' as d, e.day, e.starts, e.tz, (e.day + e.starts::time) at time zone e.tz as dep,
      case when e.ends is not null then (coalesce(e.end_day, e.day) + e.ends::time) at time zone coalesce(e.end_tz, e.tz) end as arr,
      make_interval(mins => least(greatest(coalesce((s.data->'dep'->>'delay')::int, 0), 0), 720)) as late,
      make_interval(mins => least(greatest(coalesce((s.data->'arr'->>'delay')::int, 0), 0), 720)) as alate, s.data->>'status' as st,
      (select max(p.at) from private.rail_polls p where p.event_id = e.id) as last
    from public.events e left join public.flight_status s on s.event_id = e.id
    where e.kind = 'tren' and e.status = 'confirmado' and e.starts is not null and e.details->'tren'->>'red' in ('uk','ch','fr')
      and e.details->'tren'->>'desde' is not null and e.details->'tren'->>'hasta' is not null and e.day between (p_now - interval '2 days')::date and (p_now + interval '2 days')::date
  )
  select t.id, t.d->>'red', t.d->>'desde', t.d->>'hasta', t.d->>'numero', t.day, t.starts, t.tz, t.dep from t
  where (p_now between t.dep - interval '110 minutes' and t.dep + t.late + interval '10 minutes' and coalesce(t.last < p_now - interval '9 minutes', true))
     or (t.d->>'red' <> 'uk' and p_now between t.dep - interval '24 hours' and t.dep and (t.last is null or t.last < t.dep - interval '24 hours' or (p_now >= t.dep - interval '3 hours' and t.last < t.dep - interval '3 hours')))
     or (t.d->>'red' = 'fr' and t.st <> 'cancelled' and p_now between t.arr + t.alate - interval '30 minutes' and t.arr + t.alate + interval '10 minutes' and t.last < p_now - interval '14 minutes')
  order by t.dep
$$;
revoke all on function private.rail_due(timestamptz) from public, anon, authenticated, service_role;

/** Topes propios, muy por debajo de los gratuitos: 60 por día y 400 cada 31 días por red. */
create function private.rail_left(p_red text) returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, least(60 - count(*) filter (where p.at > now() - interval '1 day'), 400 - count(*)))::int from private.rail_polls p where p.red = p_red and p.at > now() - interval '31 days'
$$;
revoke all on function private.rail_left(text) from public, anon, authenticated, service_role;

create function public.rail_claim(p_secret text, p_redes text[])
returns table(event_id uuid, red text, desde text, hasta text, numero text, day date, starts text, tz text, at timestamptz) language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(2028);
  return query with due as (select d.*, row_number() over (partition by d.red order by d.at) as n from private.rail_due() d where d.red = any(p_redes)),
    ok as (select * from due d where d.n <= least(3, private.rail_left(d.red))),
    noted as (insert into private.rail_polls(red, event_id) select o.red, o.event_id from ok o)
    select o.event_id, o.red, o.desde, o.hasta, o.numero, o.day, o.starts, o.tz, o.at from ok o;
end $$;

create function public.rail_probe(p_secret text, p_red text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(2028);
  if private.rail_left(p_red) = 0 then return false; end if;
  insert into private.rail_polls(red) values (p_red); return true;
end $$;

/** Marca la red como conectada, para que la app lo diga. */
create function public.rail_ready(p_red text) returns void language sql security definer set search_path = '' as $$
  update public.settings set data = jsonb_set(data, '{trenes}', coalesce(data->'trenes', '{}') || jsonb_build_object(p_red, true)) where id = 1 and data->'trenes'->>p_red is distinct from 'true'
$$;

create function public.rail_save(p_secret text, p_event uuid, p_data jsonb, p_source text) returns text language plpgsql security definer set search_path = '' as $$
declare e public.events; old jsonb; msg text[] := '{}'; was text; is_ text; quay text := p_data->'dep'->>'platform'; off boolean := p_data->>'status' = 'cancelled';
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event and kind = 'tren'; if not found then return null; end if;
  if (e.details->'tren'->>'primer_tramo')::boolean then p_data := p_data - 'arr'; end if; -- con trasbordo, la llegada informada no es la del viaje
  select data into old from public.flight_status where event_id = p_event;
  if off and old->>'status' is distinct from 'cancelled' then msg := msg || 'Figura cancelado'::text; end if;
  if not off and old->>'status' = 'cancelled' then msg := msg || 'Vuelve a figurar activo'::text; end if;
  if not off and (p_data->>'unknown')::boolean and not coalesce((old->>'unknown')::boolean, false) then msg := msg || 'Demorado, sin hora informada'::text; end if;
  was := coalesce(old->'dep'->>'estimated', e.day || 'T' || e.starts); is_ := p_data->'dep'->>'estimated';
  if not off and is_ is not null and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 300 then msg := msg || ('Sale ' || substr(is_, 12, 5)); end if;
  if not off and quay is not null and quay is distinct from old->'dep'->>'platform' then msg := msg || ('Andén ' || quay); end if;
  insert into public.flight_status as s (event_id, scope, data, source) values (p_event, e.scope, p_data, p_source)
  on conflict (event_id) do update set scope = excluded.scope, data = excluded.data, source = excluded.source, checked_at = now(), changed_at = case when s.data = excluded.data then s.changed_at else now() end;
  perform public.rail_ready(e.details->'tren'->>'red');
  if cardinality(msg) = 0 then return null; end if;
  insert into public.reminders(scope, event_id, title, body, fires_at) values (e.scope, e.id, 'Tren ' || e.title || ': ' || array_to_string(msg, ' · '), 'Según ' || p_source || '. Confirmalo en las pantallas de la estación.', now());
  return array_to_string(msg, ' · ');
end $$;
revoke all on function public.rail_claim(text, text[]), public.rail_probe(text, text), public.rail_ready(text), public.rail_save(text, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.rail_claim(text, text[]), public.rail_probe(text, text), public.rail_ready(text), public.rail_save(text, uuid, jsonb, text) to service_role;
