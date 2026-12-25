-- Respaldo automático y privado. La base arma una foto única de los datos y lleva la cuenta de los archivos ya copiados;
-- la función "respaldo" los sube a una carpeta propia de Dropbox. No modifica ni elimina nada de lo existente.
create table private.respaldo_config (
  id int primary key default 1 check (id = 1),
  app_key text, verifier text, refresh_token text, cuenta text, conectado_en timestamptz,
  llave_hash text, llave_hasta timestamptz, -- permiso temporal para bajar una copia a mano; se guarda solo la huella
  ocupado_hasta timestamptz, ultimo_intento timestamptz, ultimo_ok timestamptz, resumen jsonb, parcial boolean not null default false,
  error text, codigo text, avisado_en timestamptz
);
insert into private.respaldo_config default values;
create table private.respaldo_archivos (
  name text not null, etag text not null, size bigint not null, copia text not null unique, hash text not null,
  vigente boolean not null default true, copiado_en timestamptz not null default now(), primary key (name, etag)
);
revoke all on private.respaldo_config, private.respaldo_archivos from public, anon, authenticated, service_role;

-- Toda la foto sale de una sola consulta: aunque alguien esté editando, no mezcla estados distintos.
-- Las tablas se toman del catálogo, así una tabla nueva entra sola. Quedan afuera las credenciales, los teléfonos suscriptos,
-- las ubicaciones puntuales y los contadores que se rehacen solos. De las cuentas va el correo, nunca la clave.
create function public.respaldo_datos() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t record; filas jsonb; tablas jsonb := '{}'; migraciones jsonb; tareas jsonb;
begin
  for t in select n.nspname s, c.relname r from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relispartition
      and n.nspname || '.' || c.relname <> all (array['private.push_config','private.content_keys','private.respaldo_config','private.respaldo_archivos','private.meets','public.push_subscriptions'])
    order by 1, 2 loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from %I.%I x', t.s, t.r) into filas;
    tablas := tablas || jsonb_build_object(t.s || '.' || t.r, filas);
  end loop;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select jsonb_agg(jsonb_build_object(''version'', version, ''name'', name, ''statements'', statements) order by version) from supabase_migrations.schema_migrations' into migraciones;
  end if;
  if to_regclass('cron.job') is not null then
    execute 'select jsonb_agg(jsonb_build_object(''jobname'', jobname, ''schedule'', schedule, ''command'', command, ''active'', active) order by jobname) from cron.job' into tareas;
  end if;
  return jsonb_build_object('formato', 1, 'en', now(), 'tablas', tablas, 'migraciones', migraciones, 'tareas', tareas,
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email)), '[]') from auth.users u),
    'deposito', (select to_jsonb(b) from storage.buckets b where b.id = 'trip'),
    'archivos', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'size', (o.metadata->>'size')::bigint, 'mime', o.metadata->>'mimetype', 'etag', o.metadata->>'eTag', 'copia', a.copia, 'hash', a.hash) order by o.name), '[]')
      from storage.objects o left join private.respaldo_archivos a on a.name = o.name and a.etag = o.metadata->>'eTag' and a.vigente where o.bucket_id = 'trip'),
    'estructura', private.respaldo_estructura());
end $$;
-- Huella de funciones, reglas y permisos, para comprobar que una base restaurada quedó igual de protegida.
create function private.respaldo_estructura() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'funciones', (select jsonb_object_agg(p.oid::regprocedure::text, md5(p.prosrc) || ' ' || p.prosecdef || ' ' || has_function_privilege('anon', p.oid, 'execute') || ' ' || has_function_privilege('authenticated', p.oid, 'execute'))
      from pg_catalog.pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)),
    'reglas', (select jsonb_object_agg(p.schemaname || '.' || p.tablename || '.' || p.policyname, md5(concat_ws('|', p.cmd, p.roles, p.qual, p.with_check))) from pg_catalog.pg_policies p where p.schemaname in ('public','storage')),
    'disparadores', (select jsonb_agg(g.tgrelid::regclass || '.' || g.tgname order by g.tgrelid::regclass::text, g.tgname) from pg_catalog.pg_trigger g join pg_catalog.pg_class c on c.oid = g.tgrelid where not g.tgisinternal and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)),
    'tablas', (select jsonb_object_agg(c.oid::regclass::text, concat_ws(' ', c.relrowsecurity, (select string_agg(r || ':' || v, ',' order by r, v) from unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) v where has_table_privilege(r, c.oid, v))))
      from pg_catalog.pg_class c where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)))
$$;

create function public.respaldo_llave(p_llave text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.respaldo_config where llave_hash = encode(sha256(convert_to(p_llave, 'UTF8')), 'hex') and llave_hasta > now())
$$;
create function public.respaldo_conectar(p_datos jsonb) returns void language sql security definer set search_path = '' as $$
  update private.respaldo_config set app_key = coalesce(p_datos->>'app_key', app_key), verifier = p_datos->>'verifier',
    refresh_token = coalesce(p_datos->>'refresh_token', refresh_token), cuenta = coalesce(p_datos->>'cuenta', cuenta),
    conectado_en = case when p_datos ? 'refresh_token' then now() else conectado_en end, error = null where id = 1
$$;
-- Toma el turno (uno por vez) y devuelve qué falta copiar. "otra": ya hay copia de una versión anterior con ese nombre, y no se pisa.
create function public.respaldo_abrir() returns jsonb language plpgsql security definer set search_path = '' as $$
declare c private.respaldo_config;
begin
  update private.respaldo_config set ocupado_hasta = now() + interval '4 minutes', ultimo_intento = now()
    where id = 1 and refresh_token is not null and coalesce(ocupado_hasta, '-infinity') < now() returning * into c;
  if not found then return null; end if;
  return jsonb_build_object('app_key', c.app_key, 'refresh_token', c.refresh_token, 'codigo', c.codigo, 'archivos', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'etag', o.metadata->>'eTag', 'size', (o.metadata->>'size')::bigint,
      'otra', exists (select 1 from private.respaldo_archivos b where b.name = o.name and b.etag <> o.metadata->>'eTag')) order by o.name), '[]')
    from storage.objects o where o.bucket_id = 'trip' and not exists (select 1 from private.respaldo_archivos a where a.name = o.name and a.etag = o.metadata->>'eTag' and a.vigente)));
end $$;
create function public.respaldo_clave_app() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('app_key', app_key, 'verifier', verifier) from private.respaldo_config where id = 1
$$;
create function public.respaldo_copiado(p_datos jsonb) returns void language sql security definer set search_path = '' as $$
  insert into private.respaldo_archivos(name, etag, size, copia, hash) values (p_datos->>'name', p_datos->>'etag', (p_datos->>'size')::bigint, p_datos->>'copia', p_datos->>'hash')
  on conflict (name, etag) do update set size = excluded.size, copia = excluded.copia, hash = excluded.hash, vigente = true, copiado_en = now()
$$;
create function public.respaldo_copias() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(copia, hash), '{}') from private.respaldo_archivos where vigente
$$;
-- Copias que ya no están en Dropbox o cambiaron: se vuelven a subir.
create function public.respaldo_rehacer(p_copias text[]) returns void language sql security definer set search_path = '' as $$
  update private.respaldo_archivos set vigente = false where copia = any (p_copias)
$$;
create function public.respaldo_cerrar(p_datos jsonb) returns void language sql security definer set search_path = '' as $$
  update private.respaldo_config set ocupado_hasta = null, parcial = coalesce((p_datos->>'parcial')::boolean, false), error = p_datos->>'error',
    codigo = coalesce(p_datos->>'codigo', codigo), ultimo_ok = case when p_datos ? 'resumen' then now() else ultimo_ok end,
    resumen = coalesce(p_datos->'resumen', resumen), avisado_en = case when p_datos ? 'resumen' then null else avisado_en end where id = 1
$$;
create function public.respaldo_estado() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return (select jsonb_build_object('conectado', refresh_token is not null, 'cuenta', cuenta, 'ultimo_ok', ultimo_ok, 'ultimo_intento', ultimo_intento, 'parcial', parcial, 'error', error, 'resumen', resumen) from private.respaldo_config where id = 1);
end $$;

-- Una vez por día; cada seis horas desde dos días antes hasta dos después del viaje. Si falló, reintenta a la hora.
create function private.respaldo_toca() returns boolean language sql stable security definer set search_path = '' as $$
  select c.refresh_token is not null and coalesce(c.ocupado_hasta, '-infinity') < now() and (c.error is null or c.ultimo_intento < now() - interval '1 hour')
    and (c.parcial or c.error is not null or coalesce(c.ultimo_ok, '-infinity') < now() + interval '10 minutes'
      - case when (select current_date between min(arrives) - 2 and max(departs) + 2 from public.cities) then interval '6 hours' else interval '1 day' end)
  from private.respaldo_config c where c.id = 1
$$;
-- Si pasan tres días sin un respaldo completo, avisa a quien administra (como mucho una vez por semana).
create function private.respaldo_control() returns void language plpgsql security definer set search_path = '' as $$
begin
  update private.respaldo_config set avisado_en = now() where id = 1 and refresh_token is not null
    and coalesce(ultimo_ok, conectado_en) < now() - interval '3 days' and coalesce(avisado_en, '-infinity') < now() - interval '7 days';
  if found then insert into public.reminders(scope, title, body, fires_at) values ('solo', 'El respaldo no se está haciendo', 'Hace más de tres días que no se completa. Mirá Más › Laboratorio › Respaldo.', now()); end if;
end $$;

revoke all on function public.respaldo_datos(), private.respaldo_estructura(), public.respaldo_llave(text), public.respaldo_conectar(jsonb), public.respaldo_abrir(), public.respaldo_clave_app(), public.respaldo_copiado(jsonb),
  public.respaldo_copias(), public.respaldo_rehacer(text[]), public.respaldo_cerrar(jsonb), public.respaldo_estado(), private.respaldo_toca(), private.respaldo_control() from public, anon, authenticated;
grant execute on function public.respaldo_datos(), public.respaldo_llave(text), public.respaldo_conectar(jsonb), public.respaldo_abrir(), public.respaldo_clave_app(), public.respaldo_copiado(jsonb),
  public.respaldo_copias(), public.respaldo_rehacer(text[]), public.respaldo_cerrar(jsonb) to service_role;
grant execute on function public.respaldo_estado() to authenticated;
