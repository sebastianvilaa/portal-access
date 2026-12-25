-- Dos fallas de los avisos de vuelos y trenes:
-- 1. Una demora que crecía de a poco (cuatro minutos por consulta) nunca avisaba, porque se comparaba con la consulta anterior.
--    Ahora se compara con la última hora avisada, que queda en data.avisado.
-- 2. El aviso esperaba la revisión de cada cinco minutos. Un andén o una puerta se anuncian con poco margen: ahora sale en el momento.
-- Solo reemplaza el cuerpo de dos funciones. No toca datos ni permisos.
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
  was := coalesce(old->>'avisado', e.day || 'T' || e.starts); is_ := coalesce(p_data->'dep'->>'estimated', p_data->'dep'->>'scheduled');
  if is_ is not null and coalesce(p_data->>'status','') not in ('cancelled','active','landed') and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 600 then msg := msg || ('Sale ' || substr(is_, 12, 5)); was := is_; end if;
  p_data := p_data || jsonb_build_object('avisado', was);
  if p_data->'dep'->>'terminal' is distinct from old->'dep'->>'terminal' and old->'dep'->>'terminal' is not null and p_data->'dep'->>'terminal' is not null then msg := msg || ('Terminal ' || (p_data->'dep'->>'terminal')); end if;
  if p_data->'dep'->>'gate' is distinct from old->'dep'->>'gate' and p_data->'dep'->>'gate' is not null and coalesce(p_data->>'status','') not in ('active','landed') then msg := msg || ('Puerta ' || (p_data->'dep'->>'gate')); end if;
  if p_data->'arr'->>'belt' is distinct from old->'arr'->>'belt' and p_data->'arr'->>'belt' is not null then msg := msg || ('Cinta ' || (p_data->'arr'->>'belt')); end if;
  insert into public.flight_status as s (event_id, scope, data, source) values (p_event, e.scope, p_data, p_source)
  on conflict (event_id) do update set scope = excluded.scope, data = excluded.data, source = excluded.source, checked_at = now(), changed_at = case when s.data = excluded.data then s.changed_at else now() end;
  if cardinality(msg) = 0 then return null; end if;
  insert into public.reminders(scope, event_id, title, body, fires_at) values (e.scope, e.id, 'Vuelo ' || e.title || ': ' || array_to_string(msg, ' · '), 'Según ' || p_source || '. Confirmalo en las pantallas del aeropuerto.', now());
  perform private.push_now();
  return array_to_string(msg, ' · ');
end $$;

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
  was := coalesce(old->>'avisado', e.day || 'T' || e.starts); is_ := p_data->'dep'->>'estimated';
  if not off and p_data->>'tramo' is null and is_ is not null and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 300 then msg := msg || ('Sale ' || substr(is_, 12, 5)); was := is_; end if;
  p_data := p_data || jsonb_build_object('avisado', case when off then e.day || 'T' || e.starts else was end); -- si revive, se vuelve a avisar su hora
  if not off and quay is not null and quay is distinct from old->'dep'->>'platform' then msg := msg || ('Andén ' || quay); end if;
  was := coalesce(old->>'avisado_arr', old->'arr'->>'estimated', old->'arr'->>'scheduled'); is_ := p_data->'arr'->>'estimated';
  if not off and p_data->>'tramo' = 'arr' and is_ is not null and was is not null and abs(extract(epoch from is_::timestamp - was::timestamp)) >= 600 then msg := msg || ('Llega ' || substr(is_, 12, 5)); was := is_; end if;
  if p_data->>'tramo' = 'arr' and was is not null then p_data := p_data || jsonb_build_object('avisado_arr', was); end if;
  insert into public.flight_status as s (event_id, scope, data, source) values (p_event, e.scope, p_data, p_source)
  on conflict (event_id) do update set scope = excluded.scope, data = excluded.data, source = excluded.source, checked_at = now(), changed_at = case when s.data = excluded.data then s.changed_at else now() end;
  perform public.rail_ready(e.details->'tren'->>'red');
  if cardinality(msg) = 0 then return null; end if;
  insert into public.reminders(scope, event_id, title, body, fires_at) values (e.scope, e.id, 'Tren ' || e.title || ': ' || array_to_string(msg, ' · '), 'Según ' || p_source || '. Confirmalo en las pantallas de la estación.', now());
  perform private.push_now();
  return array_to_string(msg, ' · ');
end $$;
