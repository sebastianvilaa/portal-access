-- 1. Avisos programados de cada vuelo: check-in abierto, hora de ir a la puerta y cierre de la puerta. Son horarios calculados con la regla
--    de la aerolínea (settings.data.aerolineas) y los de embarque se corren si el servicio informa una demora.
-- 2. Lo que alguien ve en una pantalla (puerta, cinta o andén) se carga en public.vistos y les avisa a los demás en el momento.
-- Entre lo que cargó una persona y lo que informa el servicio vale lo más nuevo, sin ocultar lo otro: ver private.dato().
alter table public.reminders add column clave text unique, add column by_user uuid references public.members(user_id) on delete set null;
create index reminders_by_user on public.reminders(by_user);

create table public.vistos (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  event_id uuid not null references public.events(id) on delete cascade,
  campo text not null check (campo in ('puerta','cinta','anden')),
  valor text not null check (valor ~ '^[A-Z0-9][A-Z0-9 -]{0,5}$'),
  user_id uuid not null default auth.uid() references public.members(user_id) on delete cascade,
  seen_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create index vistos_event on public.vistos(event_id, campo, seen_at);
create index vistos_user on public.vistos(user_id);
alter table public.vistos enable row level security;
revoke all on public.vistos from public, anon, authenticated;
grant select, insert, delete on public.vistos to authenticated;
create policy read on public.vistos for select to authenticated using (private.can_scope(scope));
create policy ins on public.vistos for insert to authenticated with check (private.can_scope(scope) and user_id = (select auth.uid()));
create policy del on public.vistos for delete to authenticated using (private.can_scope(scope) and user_id = (select auth.uid()));

-- ---------- Horarios ----------
/** Salida vigente: la programada, o la estimada por el servicio si todavía no salió. */
create function private.vuelo_sale(e public.events, s jsonb) returns timestamptz language sql stable set search_path = '' as $$
  select case when abs(extract(epoch from x.est - x.prog)) <= 86400 then x.est else x.prog end
  from (select (e.day + e.starts::time) at time zone e.tz as prog, case when coalesce(s->>'status','scheduled') = 'scheduled' then (s->'dep'->>'estimated')::timestamp at time zone e.tz end as est) x
$$;
/** Regla de la aerolínea, con lo propio del aeropuerto de salida. Null si no está cargada: sin regla no se calcula nada. */
create function private.vuelo_regla(e public.events) returns jsonb language sql stable set search_path = '' as $$
  select (r || coalesce(r->'por_salida'->substring(e.details->>'desde' from '\(([A-Z]{3})\)'), '{}')) - 'por_salida'
  from (select s.data->'aerolineas'->left(regexp_replace(upper(e.details->>'servicio'), '\s', '', 'g'), 2) as r from public.settings s where s.id = 1) x where r is not null
$$;

/** El dato que vale para un vuelo o tren. Lo que cargó una persona cede si el servicio informa un cambio posterior.
 *  Si el servicio recién empieza a informar, puede venir atrasado: solo le gana a una carga de más de una hora. p_sin: como si esa carga no existiera. */
create function private.dato(p_event uuid, p_campo text, p_sin uuid default null) returns table (valor text, carga uuid) language sql stable set search_path = '' as $$
  with f as (select s.data->'desde'->p_campo as d, case p_campo when 'puerta' then s.data->'dep'->>'gate' when 'cinta' then s.data->'arr'->>'belt' else s.data->'dep'->>'platform' end as v
      from (select 1) u left join public.flight_status s on s.event_id = p_event),
    m as (select x.id, x.valor, x.seen_at from public.vistos x where x.event_id = p_event and x.campo = p_campo and x.id is distinct from p_sin order by x.seen_at desc, x.created_at desc limit 1)
  select case when g.oficial then f.v else m.valor end, case when g.oficial then null else m.id end
  from f left join m on true cross join lateral (select m.id is null or (f.v is not null and upper(f.v) <> m.valor and coalesce((f.d->>'at')::timestamptz > m.seen_at + case when (f.d->>'cambio')::boolean then interval '0' else interval '1 hour' end, false)) as oficial) g
$$;

/** Programa, corre o quita los avisos calculados de un vuelo. Lo ya enviado no se toca, salvo que la hora se corra media hora o más. */
create function private.avisos_vuelo(p_event uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.events; s jsonb; r jsonb; prog timestamptz; sale timestamptz; cierra timestamptz; g text; quien text; nota text; vale text[] := '{}'; x record;
begin
  select * into e from public.events where id = p_event; if not found then return; end if;
  update public.vistos v set scope = e.scope where v.event_id = e.id and v.scope <> e.scope;
  select f.data into s from public.flight_status f where f.event_id = e.id; r := private.vuelo_regla(e);
  if e.kind = 'vuelo' and e.status = 'confirmado' and e.starts is not null and r is not null and coalesce(s->>'status','scheduled') = 'scheduled' then
    prog := (e.day + e.starts::time) at time zone e.tz; sale := private.vuelo_sale(e, s); cierra := sale - make_interval(mins => (r->>'puerta_min')::int);
    select ' ' || d.valor into g from private.dato(e.id, 'puerta') d;
    quien := coalesce('Viajan ' || nullif(regexp_replace((select string_agg(v, ', ') from jsonb_array_elements_text(case when jsonb_typeof(e.details->'viajan') = 'array' then e.details->'viajan' else '[]' end) v), ', ([^,]+)$', ' y \1'), '') || '. ', '');
    nota := ' Hora calculada con la regla de ' || (r->>'nombre') || case when sale > prog + interval '9 minutes' then ' y la demora informada' else '' end || '. Mandan las pantallas.';
    for x in select * from (values
      ('checkin', prog - make_interval(hours => (r->>'checkin_h')::int), prog - make_interval(mins => (r->>'checkin_cierra_min')::int), 'Ya podés hacer el check-in: ' || e.title, null),
      ('checkin24', case when (r->>'checkin_h')::int > 36 then prog - interval '24 hours' end, prog - make_interval(mins => (r->>'checkin_cierra_min')::int), 'Sale mañana. Si falta, hacé el check-in: ' || e.title, null),
      ('puerta', cierra - make_interval(mins => coalesce((r->>'ir_min')::int, 40)), cierra, 'Hora de ir a la puerta' || coalesce(g, '') || ': ' || e.title,
        quien || 'Sale ' || to_char(sale at time zone e.tz, 'HH24:MI') || ' y la puerta cierra ' || to_char(cierra at time zone e.tz, 'HH24:MI') || '.' || case when g is null then ' Mirá en las pantallas qué puerta es.' else '' end || nota),
      ('cierre', cierra - interval '15 minutes', cierra, 'La puerta' || coalesce(g, '') || ' cierra a las ' || to_char(cierra at time zone e.tz, 'HH24:MI') || ': ' || e.title, quien || 'Ya tendrías que estar ahí.' || nota)
    ) v(k, at, hasta, title, body) where v.at is not null and v.hasta > now() loop
      vale := vale || (x.k || ':' || e.id);
      insert into public.reminders as n (clave, scope, event_id, title, body, fires_at)
      values (x.k || ':' || e.id, e.scope, e.id, x.title, coalesce(x.body, quien || 'Cierra el ' || to_char(x.hasta at time zone e.tz, 'FMDD/FMMM') || ' a las ' || to_char(x.hasta at time zone e.tz, 'HH24:MI') || ', hora de ' || split_part(coalesce(e.details->>'desde', 'salida'), ' (', 1) || '. Calculado con la regla de ' || (r->>'nombre') || '.'), greatest(x.at, now()))
      on conflict (clave) do update set scope = excluded.scope, title = excluded.title, body = excluded.body, fires_at = greatest(x.at, least(n.fires_at, now())), sent_at = null
      where (n.sent_at is null or (x.at > now() + interval '10 minutes' and x.at >= n.fires_at + interval '30 minutes'))
        and (n.scope, n.title, n.body, n.fires_at) is distinct from (excluded.scope, excluded.title, excluded.body, greatest(x.at, least(n.fires_at, now())));
    end loop;
  end if;
  delete from public.reminders n where n.event_id = e.id and n.clave is not null and n.sent_at is null and n.clave <> all (vale);
end $$;

/** Una regla mal cargada no puede impedir que se guarde un vuelo o su estado. */
create function private.avisos_al_dia() returns trigger language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  begin
    if tg_table_name = 'settings' then for v in select e.id from public.events e where e.kind = 'vuelo' and e.day >= current_date - 1 loop perform private.avisos_vuelo(v); end loop;
    elsif tg_table_name = 'events' then perform private.avisos_vuelo(new.id);
    else perform private.avisos_vuelo(new.event_id); end if;
  exception when others then raise warning 'Avisos de vuelo: %', sqlerrm; end;
  return null;
end $$;
create trigger avisos_vuelo after insert or update of scope, kind, title, status, day, starts, tz, details on public.events for each row execute function private.avisos_al_dia();
create trigger avisos_vuelo after insert or update on public.flight_status for each row execute function private.avisos_al_dia();
create trigger avisos_vuelo after update on public.settings for each row when (old.data->'aerolineas' is distinct from new.data->'aerolineas') execute function private.avisos_al_dia();

-- ---------- Lo que informa el servicio ----------
/** Anota desde cuándo el servicio informa cada dato y si reemplazó a otro: con eso se compara con lo que cargó una persona. */
create function private.dato_desde() returns trigger language plpgsql security definer set search_path = '' as $$
declare d jsonb; c record;
begin
  select coalesce(f.data->'desde', '{}') into d from public.flight_status f where f.event_id = new.event_id; d := coalesce(d, '{}');
  for c in select * from (values ('puerta', new.data->'dep'->>'gate'), ('cinta', new.data->'arr'->>'belt'), ('anden', new.data->'dep'->>'platform')) v(k, v) where v.v is not null loop
    if d->c.k->>'v' is distinct from c.v then d := d || jsonb_build_object(c.k, jsonb_build_object('v', c.v, 'at', now(), 'cambio', d ? c.k)); end if;
  end loop;
  if d <> '{}' then new.data := new.data || jsonb_build_object('desde', d); end if;
  return new;
end $$;
create trigger dato_desde before insert or update on public.flight_status for each row execute function private.dato_desde();

/** Texto del aviso cuando el servicio informa un dato. Vacío si alguien ya lo había cargado igual. */
create function private.dato_aviso(p_event uuid, p_campo text, p_valor text, p_old jsonb) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare m record; nombre text := case p_campo when 'puerta' then 'Puerta ' when 'cinta' then 'Cinta ' else 'Andén ' end;
begin
  select v.valor, v.seen_at, p.display_name into m from public.vistos v join public.members p on p.user_id = v.user_id where v.event_id = p_event and v.campo = p_campo order by v.seen_at desc, v.created_at desc limit 1;
  if not found then return array[nombre || p_valor]; end if;
  if m.valor = upper(p_valor) then return '{}'; end if;
  if p_old->'desde' ? p_campo or m.seen_at < now() - interval '1 hour' then return array[nombre || p_valor || ' (antes, ' || m.valor || ')']; end if;
  return array[nombre || p_valor || ', pero ' || m.display_name || ' cargó ' || m.valor];
end $$;

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    (1, 'public.flight_save(text,uuid,jsonb,text)', $a$msg || ('Puerta ' || (p_data->'dep'->>'gate'))$a$, $b$msg || private.dato_aviso(e.id, 'puerta', p_data->'dep'->>'gate', old)$b$),
    (2, 'public.flight_save(text,uuid,jsonb,text)', $a$msg || ('Cinta ' || (p_data->'arr'->>'belt'))$a$, $b$msg || private.dato_aviso(e.id, 'cinta', p_data->'arr'->>'belt', old)$b$),
    (3, 'public.rail_save(text,uuid,jsonb,text)', $a$msg || ('Andén ' || quay)$a$, $b$msg || private.dato_aviso(e.id, 'anden', quay, old)$b$),
    (4, 'public.push_claim()', $a$where r.sent_at is null and r.fires_at <= now()$a$, $b$where r.sent_at is null and r.event_id is null and r.fires_at <= now()$b$),
    (5, 'public.novedades()', $a$'flight_status']$a$, $b$'flight_status','vistos']$b$)
  ) v(n, f, a, b) order by n loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto % a cambiar en %', r.n, r.f; end if;
    execute fixed;
  end loop;
end $$;

-- ---------- Lo que ve una persona ----------
create function private.visto_antes() returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.events;
begin
  select * into e from public.events where id = new.event_id;
  if not found or not coalesce(private.can_scope(e.scope), false) then raise exception 'No autorizado' using errcode = '42501'; end if;
  if e.kind is distinct from (case new.campo when 'anden' then 'tren' else 'vuelo' end) or e.starts is null then raise exception 'Ese dato no corresponde a este viaje'; end if;
  if now() < (e.day + e.starts::time) at time zone e.tz - interval '36 hours' then raise exception 'Se puede cargar desde el día anterior'; end if;
  new.scope := e.scope; new.valor := upper(btrim(regexp_replace(new.valor, '\s+', ' ', 'g'))); new.created_at := now(); new.seen_at := least(coalesce(new.seen_at, now()), now());
  return new;
end $$;
create trigger visto_antes before insert on public.vistos for each row execute function private.visto_antes();

/** Avisa a los demás si el dato cambia lo que valía y todavía sirve. Una carga atrasada que ya quedó vieja no molesta a nadie. */
create function private.visto_avisa() returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.vistos; e public.events; s jsonb; antes text; ahora text; quien text; que text; zona text; hasta timestamptz;
begin
  if tg_op = 'DELETE' then v := old; else v := new; end if;
  select * into e from public.events where id = v.event_id; if not found or e.starts is null then return null; end if;
  select f.data into s from public.flight_status f where f.event_id = e.id;
  select d.valor into ahora from private.dato(e.id, v.campo) d;
  que := case v.campo when 'puerta' then 'la puerta de embarque' when 'cinta' then 'la cinta de valijas' else 'el andén' end;
  zona := case when v.campo = 'cinta' then coalesce(e.end_tz, e.tz) else e.tz end;
  hasta := case when v.campo = 'cinta' then (coalesce(e.end_day, e.day) + coalesce(e.ends, e.starts)::time) at time zone zona + interval '4 hours' else (e.day + e.starts::time) at time zone zona + interval '1 hour' end
    + make_interval(mins => least(greatest(coalesce((s->'dep'->>'delay')::int, 0), 0), 1440));
  select m.display_name into quien from public.members m where m.user_id = v.user_id;
  if tg_op = 'DELETE' then antes := case when not exists (select 1 from public.vistos o where o.event_id = v.event_id and o.campo = v.campo and o.seen_at > v.seen_at) then v.valor end;
  else select d.valor into antes from private.dato(e.id, v.campo, v.id) d; end if;
  if quien is not null and now() < hasta and antes is distinct from ahora and (tg_op = 'DELETE' and antes is not null or tg_op = 'INSERT' and ahora = v.valor) then
    insert into public.reminders(scope, event_id, title, body, fires_at, by_user) values (e.scope, e.id,
      case when tg_op = 'DELETE' then quien || ' quitó ' || que || ': no era ' || v.valor || coalesce('. Figura ' || ahora, '')
        when antes is not null then quien || ' cambió ' || que || ': ' || v.valor || ' (antes, ' || antes || ')' else quien || ' cargó ' || que || ': ' || v.valor end,
      e.title || '.' || case when tg_op = 'INSERT' and v.seen_at < now() - interval '10 minutes' then ' Lo anotó a las ' || to_char(v.seen_at at time zone zona, 'HH24:MI') || ', sin conexión.' else '' end || ' Confirmalo en las pantallas.', now(), v.user_id);
    perform private.push_now();
  end if;
  begin perform private.avisos_vuelo(e.id); exception when others then raise warning 'Avisos de vuelo: %', sqlerrm; end;
  return null;
end $$;
create trigger visto_avisa after insert or delete on public.vistos for each row execute function private.visto_avisa();

/** Avisos de un vuelo, un tren o una actividad: llevan detalle, abren su ficha y no le llegan a quien cargó el dato. */
create function public.push_claim_event() returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text, ttl int)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    update public.reminders r set sent_at = now()
    where r.sent_at is null and r.event_id is not null and r.fires_at <= now() and r.fires_at > now() - case when r.clave ~ '^(puerta|cierre):' then interval '14 minutes' else interval '6 hours' end
    returning r.id, r.title, r.body, r.scope, r.money, r.event_id, r.by_user, r.clave
  )
  select s.endpoint, s.p256dh, s.auth, d.title, d.body, './#/evento/' || d.event_id, d.id::text, case when d.clave ~ '^checkin' then 21600 when d.clave is not null then 900 else 3600 end
  from due d join public.push_subscriptions s on s.user_id is distinct from d.by_user and case
    when d.scope = 'solo' then private.role_of(s.user_id) = 'admin'
    when d.money then private.role_of(s.user_id) in ('admin','budget')
    else private.role_of(s.user_id) is not null end;
end $$;
revoke all on function public.push_claim_event() from public, anon, authenticated;
grant execute on function public.push_claim_event() to service_role;
revoke all on function private.vuelo_sale(public.events, jsonb), private.vuelo_regla(public.events), private.dato(uuid, text, uuid), private.avisos_vuelo(uuid), private.avisos_al_dia(),
  private.dato_desde(), private.dato_aviso(uuid, text, text, jsonb), private.visto_antes(), private.visto_avisa() from public, anon, authenticated;
