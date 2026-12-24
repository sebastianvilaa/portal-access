-- Reino Unido, por Rail Data Marketplace. En los últimos 40 minutos antes de salir se consulta cada cinco, porque el andén se anuncia muy cerca de la salida.
-- Con una demora sin hora se sigue mirando hasta dos horas después.
-- Antes de llegar se mira la estación de destino: at pasa a ser la hora de llegada.
create or replace function private.rail_due(p_now timestamptz default now())
returns table(event_id uuid, red text, desde text, hasta text, numero text, day date, starts text, tz text, at timestamptz) language sql stable security definer set search_path = '' as $$
  with t as (
    select e.id, e.details->'tren' as d, e.day, e.starts, e.tz, (e.day + e.starts::time) at time zone e.tz as dep,
      case when e.ends is not null then (coalesce(e.end_day, e.day) + e.ends::time) at time zone coalesce(e.end_tz, e.tz) end as arr,
      make_interval(mins => least(greatest(coalesce((s.data->'dep'->>'delay')::int, case when e.details->'tren'->>'red' = 'uk' and (s.data->>'unknown')::boolean then 120 end, 0), 0), 720)) as late,
      make_interval(mins => least(greatest(coalesce((s.data->'arr'->>'delay')::int, 0), 0), 720)) as alate, s.data->>'status' as st,
      (select max(p.at) from private.rail_polls p where p.event_id = e.id) as last
    from public.events e left join public.flight_status s on s.event_id = e.id
    where e.kind = 'tren' and e.status = 'confirmado' and e.starts is not null and e.details->'tren'->>'red' in ('uk','ch','fr')
      and e.details->'tren'->>'desde' is not null and e.details->'tren'->>'hasta' is not null and e.day between (p_now - interval '2 days')::date and (p_now + interval '2 days')::date
  ), w as (select t.*, p_now between t.dep - case when t.d->>'red' = 'fr' then interval '60 minutes' else interval '110 minutes' end and t.dep + t.late + interval '10 minutes' as leaving,
    (t.d->>'red' = 'fr' and t.st is not null or t.d->>'red' = 'uk' and not coalesce((t.d->>'primer_tramo')::boolean, false)) and t.st is distinct from 'cancelled' and p_now between t.arr + t.alate - interval '30 minutes' and t.arr + t.alate + interval '10 minutes' as arriving from t)
  select t.id, t.d->>'red', t.d->>'desde', t.d->>'hasta', t.d->>'numero', t.day, t.starts, t.tz, case when t.d->>'red' = 'uk' and t.arriving and not t.leaving then t.arr + t.alate else t.dep end from w t
  where (t.leaving and coalesce(t.last < p_now - case when t.d->>'red' = 'uk' and p_now > t.dep - interval '40 minutes' then interval '4 minutes' else interval '9 minutes' end, true))
     or (t.d->>'red' = 'ch' and p_now between t.dep - interval '24 hours' and t.dep and (t.last is null or t.last < t.dep - interval '24 hours' or (p_now >= t.dep - interval '3 hours' and t.last < t.dep - interval '3 hours')))
     or (t.arriving and coalesce(t.last < p_now - case when t.d->>'red' = 'uk' then interval '9 minutes' else interval '14 minutes' end, true))
  order by t.dep
$$;

create or replace function public.rail_save(p_secret text, p_event uuid, p_data jsonb, p_source text) returns text language plpgsql security definer set search_path = '' as $$
declare e public.events; old jsonb; msg text[] := '{}'; was text; is_ text; quay text := p_data->'dep'->>'platform'; off boolean := p_data->>'status' = 'cancelled';
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event and kind = 'tren'; if not found then return null; end if;
  if (e.details->'tren'->>'primer_tramo')::boolean then p_data := p_data - 'arr'; end if; -- con trasbordo, la llegada informada no es la del viaje
  select data into old from public.flight_status where event_id = p_event;
  -- Cerca de la llegada se consulta la estación de destino, que no sabe el andén de salida: se conserva lo ya sabido.
  if p_data->>'tramo' = 'arr' and old->'dep' is not null then p_data := jsonb_set(p_data, '{dep}', (old->'dep') || jsonb_strip_nulls(p_data->'dep')); quay := null; end if;
  if off and old->>'status' is distinct from 'cancelled' then msg := msg || case when (p_data->>'corta')::boolean then 'No llega a destino' else 'Figura cancelado' end; end if;
  if not off and old->>'status' = 'cancelled' then msg := msg || 'Vuelve a figurar activo'::text; end if;
  if not off and (p_data->>'unknown')::boolean and not coalesce((old->>'unknown')::boolean, false) then msg := msg || 'Demorado, sin hora informada'::text; end if;
  was := coalesce(old->'dep'->>'estimated', e.day || 'T' || e.starts); is_ := p_data->'dep'->>'estimated';
  if not off and p_data->>'tramo' is null and is_ is not null and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 300 then msg := msg || ('Sale ' || substr(is_, 12, 5)); end if;
  if not off and quay is not null and quay is distinct from old->'dep'->>'platform' then msg := msg || ('Andén ' || quay); end if;
  was := coalesce(old->'arr'->>'estimated', old->'arr'->>'scheduled'); is_ := p_data->'arr'->>'estimated';
  if not off and p_data->>'tramo' = 'arr' and is_ is not null and was is not null and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 600 then msg := msg || ('Llega ' || substr(is_, 12, 5)); end if;
  insert into public.flight_status as s (event_id, scope, data, source) values (p_event, e.scope, p_data, p_source)
  on conflict (event_id) do update set scope = excluded.scope, data = excluded.data, source = excluded.source, checked_at = now(), changed_at = case when s.data = excluded.data then s.changed_at else now() end;
  perform public.rail_ready(e.details->'tren'->>'red');
  if cardinality(msg) = 0 then return null; end if;
  insert into public.reminders(scope, event_id, title, body, fires_at) values (e.scope, e.id, 'Tren ' || e.title || ': ' || array_to_string(msg, ' · '), 'Según ' || p_source || '. Confirmalo en las pantallas de la estación.', now());
  return array_to_string(msg, ' · ');
end $$;
