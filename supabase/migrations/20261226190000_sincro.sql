-- Control automático entre el documento maestro y la app. La función "sincro" lee el maestro, compara contenido y deja acá lo que encontró.
-- No modifica ni elimina nada de lo existente. Todo es privado: desde la app solo lo ve quien administra.
create table private.sincro_config (
  id int primary key default 1 check (id = 1),
  file_id text, activo boolean not null default true, auto boolean not null default true, -- auto: puede corregir horarios sin ambigüedad
  ocupado_hasta timestamptz, ultimo_intento timestamptz, ultimo_ok timestamptz, coinciden_desde timestamptz, ultima_sincro timestamptz,
  alias jsonb not null default '{}', -- nombres de ciudades en otro idioma: {"otro": "como en la app"}
  rev text, error text, error_desde timestamptz, avisado_en timestamptz, resumen jsonb, base jsonb
);
insert into private.sincro_config default values;
create table private.sincro_diferencias (
  id bigint generated always as identity primary key, clave text not null, huella text not null,
  origen text not null check (origen in ('maestro','app','conflicto','revisar')), tipo text not null, firme boolean not null default true, auto boolean not null default false,
  tbl text, row_id text, version int, campo text, titulo text not null, maestro text, app text, antes text, detalle text,
  detectada timestamptz not null default now(), vista timestamptz not null default now(),
  estado text not null default 'abierta' check (estado in ('abierta','resuelta','aplicada','descartada')), cerrada timestamptz, cierre text
);
create unique index sincro_diferencias_abierta on private.sincro_diferencias(clave) where estado = 'abierta';
create table private.sincro_historial (id bigint generated always as identity primary key, at timestamptz not null default now(), tipo text not null, texto text not null, datos jsonb);
revoke all on private.sincro_config, private.sincro_diferencias, private.sincro_historial from public, anon, authenticated, service_role;

-- Toma el turno (uno por vez) y entrega en una sola foto lo que hay que comparar.
create function public.sincro_abrir() returns jsonb language plpgsql security definer set search_path = '' as $$
declare c private.sincro_config;
begin
  update private.sincro_config set ocupado_hasta = now() + interval '3 minutes', ultimo_intento = now()
    where id = 1 and activo and file_id is not null and coalesce(ocupado_hasta, '-infinity') < now() returning * into c;
  if not found then return null; end if;
  return jsonb_build_object('clave', public.sincro_clave(), 'file_id', c.file_id, 'base', c.base,
    'descartadas', (select coalesce(jsonb_agg(case when clave like 'frase:%' or clave like 'quitada:%' then clave else clave || '#' || huella end), '[]') from private.sincro_diferencias where estado = 'descartada'),
    'app', jsonb_build_object('alias', c.alias,
      'cities', (select coalesce(jsonb_agg(to_jsonb(x) - 'editorial' order by x.position), '[]') from public.cities x),
      'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.day, x.starts, x.id), '[]') from public.events x),
      'lodgings', (select coalesce(jsonb_agg(to_jsonb(x) order by x.checkin_date, x.id), '[]') from public.lodgings x),
      'expenses', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.expenses x),
      'tasks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.tasks x),
      'guides', (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'body', x.body) order by x.id), '[]') from public.guides x),
      'documents', (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'event_id', x.event_id) order by x.id), '[]') from public.documents x),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'city_id', x.city_id) order by x.id), '[]') from public.places x),
      'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tbl', x.tbl, 'row_id', x.row_id, 'before', x.before, 'after', x.after) order by x.id), '[]') from public.change_log x where x.reconciled_at is null and x.tbl in ('events','lodgings','documents','expenses','cities'))));
end $$;

-- Guarda el resultado de una comprobación. Repetirla con lo mismo no agrega nada.
create function public.sincro_cerrar(p_datos jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d jsonb; v private.sincro_diferencias; c private.sincro_config; g record; r jsonb; nuevas int := 0; cerradas int := 0; aplicadas int := 0; conciliadas int := 0; ids bigint[]; abiertas int;
begin
  select * into c from private.sincro_config where id = 1 for update;
  if p_datos ? 'error' then
    if c.error is distinct from p_datos->>'error' then insert into private.sincro_historial(tipo, texto) values ('error', p_datos->>'error'); end if;
    update private.sincro_config set ocupado_hasta = null, error = p_datos->>'error', error_desde = coalesce(error_desde, now()) where id = 1;
    return jsonb_build_object('ok', false, 'error', p_datos->>'error');
  end if;
  for d in select * from jsonb_array_elements(p_datos->'difs') loop
    select * into v from private.sincro_diferencias where clave = d->>'clave' and estado = 'abierta';
    if found then
      update private.sincro_diferencias set vista = now(), detectada = case when huella = d->>'huella' then detectada else now() end, huella = d->>'huella', origen = d->>'origen', tipo = d->>'tipo', firme = (d->>'firme')::boolean,
        auto = (d->>'auto')::boolean, tbl = d->>'tbl', row_id = d->>'row_id', version = (d->>'version')::int, campo = d->>'campo', titulo = d->>'titulo', maestro = d->>'maestro', app = d->>'app', antes = d->>'antes', detalle = d->>'detalle' where id = v.id;
    else
      insert into private.sincro_diferencias(clave, huella, origen, tipo, firme, auto, tbl, row_id, version, campo, titulo, maestro, app, antes, detalle)
        values (d->>'clave', d->>'huella', d->>'origen', d->>'tipo', (d->>'firme')::boolean, (d->>'auto')::boolean, d->>'tbl', d->>'row_id', (d->>'version')::int, d->>'campo', d->>'titulo', d->>'maestro', d->>'app', d->>'antes', d->>'detalle');
      nuevas := nuevas + 1; insert into private.sincro_historial(tipo, texto, datos) values ('diferencia', d->>'titulo', d - 'huella' - 'auto');
    end if;
  end loop;
  for v in update private.sincro_diferencias set estado = 'resuelta', cerrada = now(), cierre = 'Volvieron a coincidir'
    where estado = 'abierta' and not exists (select 1 from jsonb_array_elements(p_datos->'difs') x where x->>'clave' = clave) returning * loop
    cerradas := cerradas + 1; insert into private.sincro_historial(tipo, texto, datos) values ('resuelta', v.titulo, jsonb_build_object('maestro', v.maestro, 'app', v.app));
  end loop;
  -- Solo horarios de algo que ya existe, que cambió nada más que en el maestro y que se leyó igual en dos comprobaciones separadas.
  if c.auto then
    for g in select tbl, row_id, min(version) version, jsonb_object_agg(campo, maestro) datos, array_agg(id) ids, string_agg(titulo || ' ' || coalesce(app, '—') || ' → ' || maestro, ' · ' order by campo desc) texto
      from private.sincro_diferencias where estado = 'abierta' and auto and origen = 'maestro' and tbl = 'events' and campo in ('starts','ends') and maestro ~ '^[0-2]\d:[0-5]\d$' and version is not null
      group by tbl, row_id having max(detectada) < now() - interval '25 minutes' loop
      r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', g.tbl, 'id', g.row_id, 'version', g.version, 'datos', g.datos || jsonb_build_object('source', 'Documento maestro'))), false, 'Sincronización automática');
      if (r->>'ok')::boolean then
        aplicadas := aplicadas + 1; update private.sincro_diferencias set estado = 'aplicada', cerrada = now(), cierre = 'Se cargó en la app el horario del maestro' where id = any (g.ids);
        insert into private.sincro_historial(tipo, texto, datos) values ('aplicada', g.texto, g.datos);
      else update private.sincro_diferencias set detalle = 'No se pudo aplicar sola: ' || (r->>'error') where id = any (g.ids); end if;
    end loop;
  end if;
  select array_agg(x::bigint) into ids from jsonb_array_elements_text(p_datos->'conciliar') x;
  if ids is not null then conciliadas := private.conciliar(ids); if conciliadas > 0 then insert into private.sincro_historial(tipo, texto) values ('conciliado', conciliadas || case when conciliadas = 1 then ' cambio hecho en la app ya figuraba en el maestro' else ' cambios hechos en la app ya figuraban en el maestro' end); end if; end if;
  if c.base is null then insert into private.sincro_historial(tipo, texto) values ('inicio', 'Primera comprobación: se tomó la referencia');
  elsif coalesce((p_datos->'resumen'->>'editoriales')::int, 0) + coalesce((p_datos->'resumen'->>'reflejadas')::int, 0) > 0 then
    insert into private.sincro_historial(tipo, texto, datos) values ('texto', format('El maestro cambió: %s de redacción, %s ya cargadas en la app', p_datos->'resumen'->>'editoriales', p_datos->'resumen'->>'reflejadas'), p_datos->'resumen'->'notas'); end if;
  if c.error is not null then insert into private.sincro_historial(tipo, texto) values ('recuperado', 'Volvió a funcionar'); end if;
  select count(*) into abiertas from private.sincro_diferencias where estado = 'abierta';
  update private.sincro_config set ocupado_hasta = null, error = null, error_desde = null, ultimo_ok = now(), base = p_datos->'base', rev = p_datos->>'rev', resumen = p_datos->'resumen',
    coinciden_desde = case when abiertas = 0 then coalesce(coinciden_desde, now()) end, ultima_sincro = case when abiertas = 0 or cerradas + aplicadas + conciliadas > 0 then now() else ultima_sincro end where id = 1;
  return jsonb_build_object('ok', true, 'abiertas', abiertas, 'nuevas', nuevas, 'resueltas', cerradas, 'aplicadas', aplicadas, 'conciliadas', conciliadas);
end $$;

-- Para ChatGPT: qué hay abierto, y cerrar con motivo lo que no corresponde cargar. Lo demás se cierra solo cuando los dos lados coinciden.
create function private.sincro_ver() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ultima_comprobacion', c.ultimo_ok, 'ultimo_intento', c.ultimo_intento, 'coinciden_desde', c.coinciden_desde, 'error', c.error, 'error_desde', c.error_desde, 'activo', c.activo, 'conectado', c.file_id is not null,
    'diferencias', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(d) - array['clave','huella','auto','estado','cerrada','cierre']) order by d.firme desc, d.detectada, d.id), '[]') from private.sincro_diferencias d where d.estado = 'abierta'))
  from private.sincro_config c where c.id = 1
$$;
create function private.sincro_descartar(p_id bigint, p_motivo text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v private.sincro_diferencias;
begin
  if length(trim(coalesce(p_motivo, ''))) < 5 then raise exception 'Hace falta el motivo'; end if;
  update private.sincro_diferencias set estado = 'descartada', cerrada = now(), cierre = trim(p_motivo) where id = p_id and estado = 'abierta' returning * into v;
  if not found then raise exception 'No hay una diferencia abierta con ese número'; end if;
  insert into private.sincro_historial(tipo, texto, datos) values ('descartada', v.titulo, jsonb_build_object('motivo', trim(p_motivo), 'maestro', v.maestro, 'app', v.app));
  return jsonb_build_object('ok', true, 'id', p_id);
end $$;

create function public.sincro_estado() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return private.sincro_ver() || (select jsonb_build_object('ultima_sincro', c.ultima_sincro, 'resumen', c.resumen - 'notas',
    'historial', (select coalesce(jsonb_agg(to_jsonb(h) - 'datos' order by h.id desc), '[]') from (select * from private.sincro_historial order by id desc limit 25) h)) from private.sincro_config c where c.id = 1);
end $$;

-- Un aviso, como mucho uno por día y de día en Argentina: si algo firme sigue sin coincidir después de tres horas, o si hace un día que no se puede comprobar.
create function private.sincro_control() returns void language plpgsql security definer set search_path = '' as $$
declare c private.sincro_config; n int; hora int := extract(hour from now() at time zone 'America/Argentina/Buenos_Aires');
begin
  select * into c from private.sincro_config where id = 1 for update;
  if not c.activo or c.file_id is null or c.ultimo_intento is null or hora not between 9 and 21 or c.avisado_en > now() - interval '20 hours' then return; end if;
  select count(*) into n from private.sincro_diferencias where estado = 'abierta' and firme and detectada < now() - interval '3 hours' and detectada > coalesce(c.avisado_en, '-infinity') - interval '3 hours';
  if coalesce(c.ultimo_ok, c.error_desde, c.ultimo_intento) < now() - interval '1 day' then
    insert into public.reminders(scope, title, body, fires_at) values ('solo', 'No se puede comparar el maestro con la app', 'Hace más de un día que no se completa la comprobación. Mirá Más › Laboratorio › Sincronización.', now());
  elsif n > 0 then
    insert into public.reminders(scope, title, body, fires_at) values ('solo', 'El maestro y la app no coinciden', case when n = 1 then 'Hay una diferencia' else 'Hay ' || n || ' diferencias' end || ' para resolver con ChatGPT. Están en Más › Laboratorio › Sincronización.', now());
  else return; end if;
  update private.sincro_config set avisado_en = now() where id = 1;
end $$;

revoke all on function public.sincro_abrir(), public.sincro_cerrar(jsonb), public.sincro_estado(), private.sincro_ver(), private.sincro_descartar(bigint,text), private.sincro_control() from public, anon, authenticated;
grant execute on function public.sincro_abrir(), public.sincro_cerrar(jsonb) to service_role;
grant execute on function public.sincro_estado() to authenticated;
