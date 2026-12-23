-- Francia se consulta en el punto de acceso nacional, que solo informa la próxima hora: no tiene sentido preguntar antes.
create or replace function private.rail_due(p_now timestamptz default now())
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
  where (p_now between t.dep - case when t.d->>'red' = 'fr' then interval '60 minutes' else interval '110 minutes' end and t.dep + t.late + interval '10 minutes' and coalesce(t.last < p_now - interval '9 minutes', true))
     or (t.d->>'red' = 'ch' and p_now between t.dep - interval '24 hours' and t.dep and (t.last is null or t.last < t.dep - interval '24 hours' or (p_now >= t.dep - interval '3 hours' and t.last < t.dep - interval '3 hours')))
     or (t.d->>'red' = 'fr' and t.st <> 'cancelled' and p_now between t.arr + t.alate - interval '30 minutes' and t.arr + t.alate + interval '10 minutes' and t.last < p_now - interval '14 minutes')
  order by t.dep
$$;
