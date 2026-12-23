-- Consultas de vuelos: las pruebas también cuentan para el tope, con un máximo propio, y nunca se guarda un vuelo de otra ruta.
-- Se cuenta por 31 días corridos: ningún mes calendario puede pasar de 90, sobre las 100 del plan gratuito.
create function private.flight_try() returns boolean language plpgsql security definer set search_path = '' as $$
declare total int; tests int;
begin
  perform pg_advisory_xact_lock(2027);
  select count(*), count(*) filter (where p.event_id is null) into total, tests from private.flight_polls p where p.at > now() - interval '31 days';
  if total >= 90 or tests >= 8 then return false; end if;
  insert into private.flight_polls(event_id) values (null); return true;
end $$;
revoke all on function private.flight_try() from public, anon, authenticated, service_role;

create or replace function public.flight_test() returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return private.flight_try();
end $$;

/** Prueba pedida desde la base. */
create function public.flight_probe(p_secret text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  return private.flight_try();
end $$;
revoke all on function public.flight_probe(text) from public, anon, authenticated;
grant execute on function public.flight_probe(text) to service_role;

/** Verdadero si los aeropuertos informados son los del itinerario. Si falta alguno, no lo contradice. */
create function private.same_route(details jsonb, data jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(substring(details->>'desde' from '\(([A-Z]{3})\)') = data->'dep'->>'iata', true)
     and coalesce(substring(details->>'hasta' from '\(([A-Z]{3})\)') = data->'arr'->>'iata', true)
$$;
revoke all on function private.same_route(jsonb, jsonb) from public, anon, authenticated, service_role;

create or replace function public.flight_save(p_secret text, p_event uuid, p_data jsonb, p_source text) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.events; old jsonb; msg text[] := '{}'; was text; is_ text;
begin
  if not exists (select 1 from private.push_config c where c.cron_secret = p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into e from public.events where id = p_event and kind = 'vuelo'; if not found then return null; end if;
  if not private.same_route(e.details, p_data) then return null; end if; -- mismo número en otra ruta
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
