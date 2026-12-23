-- Estado de vuelos. Solo el servidor consulta al proveedor y escribe; la app únicamente lee.
create table public.flight_status (
  event_id uuid primary key references public.events(id) on delete cascade,
  scope text not null check (scope in ('family','solo')),
  data jsonb not null, source text not null,
  checked_at timestamptz not null default now(), changed_at timestamptz not null default now()
);
alter table public.flight_status enable row level security;
revoke all on public.flight_status from public, anon, authenticated;
grant select on public.flight_status to authenticated;
grant select, insert, update on public.flight_status to service_role;
create policy read on public.flight_status for select to authenticated using (private.can_scope(scope));

-- Cada consulta se anota antes de hacerla: el tope se cumple aunque falle la respuesta.
create table private.flight_polls (id bigint generated always as identity primary key, event_id uuid, at timestamptz not null default now());
create index flight_polls_at on private.flight_polls(at);
revoke all on private.flight_polls from public, anon, authenticated;

-- Momentos de consulta: 24 h, 10 h, 4 h, 2 h 30, 1 h 30 y 45 min antes de salir; 15 min después; 45 min antes de llegar y 15 min después.
create function private.flight_due(p_now timestamptz default now()) returns table (event_id uuid, code text, day date, starts text)
language sql stable security definer set search_path = '' as $$
  with f as (
    select e.id, regexp_replace(regexp_replace(upper(e.details->>'servicio'), '\s', '', 'g'), '^([A-Z0-9]{2})0+', '\1') as code, e.day, e.starts,
      (e.day + e.starts::time) at time zone e.tz as dep,
      (coalesce(e.end_day, e.day) + coalesce(e.ends, e.starts)::time) at time zone coalesce(e.end_tz, e.tz) as arr,
      make_interval(mins => least(greatest(coalesce((s.data->'dep'->>'delay')::int, 0), 0), 1440)) as late, s.data->>'status' as st,
      (select max(p.at) from private.flight_polls p where p.event_id = e.id) as last
    from public.events e left join public.flight_status s on s.event_id = e.id
    where e.kind = 'vuelo' and e.status = 'confirmado' and e.starts is not null and e.day between (p_now - interval '3 days')::date and (p_now + interval '3 days')::date
  )
  select f.id, f.code, f.day, f.starts from f
  cross join lateral (select max(t) as t from unnest(array[
    f.dep - interval '24 hours', f.dep - interval '10 hours', f.dep - interval '4 hours', f.dep + f.late - interval '150 minutes', f.dep + f.late - interval '90 minutes',
    f.dep + f.late - interval '45 minutes', f.dep + f.late + interval '15 minutes', f.arr + f.late - interval '45 minutes', f.arr + f.late + interval '15 minutes']) t where t <= p_now) c
  where f.code ~ '^[A-Z0-9]{2}[0-9]{1,4}$' and c.t is not null and (f.last is null or f.last < c.t)
    and p_now < f.arr + f.late + interval '3 hours' and coalesce(f.st, '') not in ('landed','cancelled')
  order by f.dep
$$;

-- El plan gratuito permite 100 por mes. Acá se cortan en 90 cada 31 días.
create function public.flight_claim(p_secret text) returns table (event_id uuid, code text, day date, starts text)
language plpgsql security definer set search_path = '' as $$
declare used int;
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(2027);
  select count(*) into used from private.flight_polls p where p.at > now() - interval '31 days';
  return query with due as (select d.* from private.flight_due() d limit least(3, greatest(0, 90 - used))),
    noted as (insert into private.flight_polls(event_id) select d.event_id from due d)
    select d.event_id, d.code, d.day, d.starts from due d;
end $$;

-- Guarda la respuesta y, si algo cambió, crea un recordatorio para quien puede ver ese vuelo.
create function public.flight_save(p_secret text, p_event uuid, p_data jsonb, p_source text) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.events; old jsonb; msg text[] := '{}'; was text; is_ text;
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event and kind = 'vuelo'; if not found then return null; end if;
  select data into old from public.flight_status where event_id = p_event;
  if p_data->>'status' in ('cancelled','diverted') and p_data->>'status' is distinct from old->>'status' then
    msg := msg || case p_data->>'status' when 'cancelled' then 'Figura cancelado' else 'Figura desviado' end;
  end if;
  was := coalesce(old->'dep'->>'estimated', old->'dep'->>'scheduled', e.day || 'T' || e.starts); is_ := coalesce(p_data->'dep'->>'estimated', p_data->'dep'->>'scheduled');
  if is_ is not null and coalesce(p_data->>'status','') not in ('cancelled','active','landed') and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 600 then msg := msg || ('Sale ' || substr(is_, 12, 5)); end if;
  if p_data->'dep'->>'terminal' is distinct from old->'dep'->>'terminal' and old->'dep'->>'terminal' is not null and p_data->'dep'->>'terminal' is not null then msg := msg || ('Terminal ' || (p_data->'dep'->>'terminal')); end if;
  if p_data->'dep'->>'gate' is distinct from old->'dep'->>'gate' and p_data->'dep'->>'gate' is not null and coalesce(p_data->>'status','') not in ('active','landed') then msg := msg || ('Puerta ' || (p_data->'dep'->>'gate')); end if;
  if p_data->'arr'->>'belt' is distinct from old->'arr'->>'belt' and p_data->'arr'->>'belt' is not null then msg := msg || ('Cinta ' || (p_data->'arr'->>'belt')); end if;
  insert into public.flight_status as s (event_id, scope, data, source) values (p_event, e.scope, p_data, p_source)
  on conflict (event_id) do update set scope = excluded.scope, data = excluded.data, source = excluded.source, checked_at = now(), changed_at = case when s.data = excluded.data then s.changed_at else now() end;
  if cardinality(msg) = 0 then return null; end if;
  insert into public.reminders(scope, event_id, title, body, fires_at) values (e.scope, e.id, 'Vuelo ' || e.title || ': ' || array_to_string(msg, ' · '), 'Según ' || p_source || '. Confirmalo en las pantallas del aeropuerto.', now());
  return array_to_string(msg, ' · ');
end $$;
-- Prueba del servicio desde Laboratorio: cuenta como una consulta más.
create function public.flight_test() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(2027);
  if (select count(*) from private.flight_polls p where p.at > now() - interval '31 days') >= 90 then return false; end if;
  insert into private.flight_polls(event_id) values (null); return true;
end $$;
create function public.flight_ready() returns void
language sql security definer set search_path = '' as $$
  update public.settings set data = jsonb_set(data, '{vuelos}', 'true') where id = 1 and data->'vuelos' is distinct from 'true'
$$;
revoke all on function public.flight_test(), public.flight_ready() from public, anon, authenticated;
grant execute on function public.flight_test() to authenticated;
grant execute on function public.flight_ready() to service_role;
revoke all on function private.flight_due(timestamptz), public.flight_claim(text), public.flight_save(text,uuid,jsonb,text) from public, anon, authenticated;
grant execute on function public.flight_claim(text), public.flight_save(text,uuid,jsonb,text) to service_role;
