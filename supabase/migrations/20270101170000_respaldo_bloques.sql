-- El contenido pesado de las presentaciones (textos de más de 100 kB dentro de stage.data) no viaja en la foto diaria de la base:
-- se copia aparte, como un archivo más y solo cuando cambia. Así la foto no crece con ellas ni se corta por tiempo.
create function private.respaldo_bloques() returns table (name text, id text, clave text, size bigint, etag text) language sql stable security definer set search_path = '' as $$
  select '_stage/' || s.id || '/' || e.key, s.id, e.key, octet_length(e.value #>> '{}')::bigint, md5(e.value #>> '{}')
  from public.stage s cross join lateral jsonb_each(s.data) e where jsonb_typeof(e.value) = 'string' and pg_column_size(e.value) > 100000
$$;
create function public.respaldo_bloque(p_name text) returns jsonb language sql stable security definer set search_path = '' set statement_timeout = '30s' as $$
  select s.data -> split_part(p_name, '/', 3) from public.stage s where split_part(p_name, '/', 1) = '_stage' and s.id = split_part(p_name, '/', 2)
$$;
revoke all on function private.respaldo_bloques(), public.respaldo_bloque(text) from public, anon, authenticated;
grant execute on function public.respaldo_bloque(text) to service_role;

create or replace function public.respaldo_datos() returns jsonb language plpgsql stable security definer set search_path = '' set statement_timeout = '30s' as $$
declare t record; filas jsonb; tablas jsonb := '{}'; migraciones jsonb; tareas jsonb;
begin
  for t in select n.nspname s, c.relname r from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relispartition
      and n.nspname || '.' || c.relname <> all (array['private.push_config','private.content_keys','private.respaldo_config','private.respaldo_archivos','private.meets','public.push_subscriptions'])
    order by 1, 2 loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from %s x',
      case t.s || '.' || t.r
        when 'public.stage' then '(select s.id, (select coalesce(jsonb_object_agg(e.key, e.value), ''{}'') from jsonb_each(s.data) e where not (jsonb_typeof(e.value) = ''string'' and pg_column_size(e.value) > 100000)) as data, s.armed_until, s.started_at from public.stage s)'
        -- El respaldo lo guarda quien administra: las listas personales no salen de la base.
        when 'public.valija' then '(select * from public.valija where user_id is null)'
        else format('%I.%I', t.s, t.r) end) into filas;
    tablas := tablas || jsonb_build_object(t.s || '.' || t.r, filas);
  end loop;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute 'select jsonb_agg(jsonb_build_object(''version'', version, ''name'', name, ''statements'', statements) order by version) from supabase_migrations.schema_migrations' into migraciones;
  end if;
  if to_regclass('cron.job') is not null then
    execute 'select jsonb_agg(jsonb_build_object(''jobname'', jobname, ''schedule'', schedule, ''command'', command, ''active'', active) order by jobname) from cron.job' into tareas;
  end if;
  return jsonb_build_object('formato', 2, 'en', now(), 'tablas', tablas, 'migraciones', migraciones, 'tareas', tareas,
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email)), '[]') from auth.users u),
    'deposito', (select to_jsonb(b) from storage.buckets b where b.id = 'trip'),
    'archivos', (select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'size', (o.metadata->>'size')::bigint, 'mime', o.metadata->>'mimetype', 'etag', o.metadata->>'eTag', 'copia', a.copia, 'hash', a.hash) order by o.name), '[]')
      from storage.objects o left join private.respaldo_archivos a on a.name = o.name and a.etag = o.metadata->>'eTag' and a.vigente where o.bucket_id = 'trip'),
    'bloques', (select coalesce(jsonb_agg(to_jsonb(b) || jsonb_build_object('copia', a.copia, 'hash', a.hash) order by b.name), '[]')
      from private.respaldo_bloques() b left join private.respaldo_archivos a on a.name = b.name and a.etag = b.etag and a.vigente),
    'estructura', private.respaldo_estructura());
end $$;

create or replace function public.respaldo_abrir() returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '30s' as $$
declare c private.respaldo_config;
begin
  update private.respaldo_config set ocupado_hasta = now() + interval '4 minutes', ultimo_intento = now()
    where id = 1 and refresh_token is not null and coalesce(ocupado_hasta, '-infinity') < now() returning * into c;
  if not found then return null; end if;
  return jsonb_build_object('app_key', c.app_key, 'refresh_token', c.refresh_token, 'codigo', c.codigo, 'archivos', (
    select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'etag', f.etag, 'size', f.size,
      'otra', exists (select 1 from private.respaldo_archivos b where b.name = f.name and b.etag <> f.etag)) order by f.name), '[]')
    from (select o.name, o.metadata->>'eTag' etag, (o.metadata->>'size')::bigint size from storage.objects o where o.bucket_id = 'trip'
      union all select b.name, b.etag, b.size from private.respaldo_bloques() b) f
    where not exists (select 1 from private.respaldo_archivos a where a.name = f.name and a.etag = f.etag and a.vigente)));
end $$;

-- El aviso dice qué es, que la app no está fallando y qué hay que hacer.
create or replace function private.respaldo_control() returns void language plpgsql security definer set search_path = '' as $$
declare e text;
begin
  update private.respaldo_config set avisado_en = now() where id = 1 and refresh_token is not null
    and coalesce(ultimo_ok, conectado_en) < now() - interval '3 days' and coalesce(avisado_en, '-infinity') < now() - interval '7 days' returning coalesce(error, '') into e;
  if found then insert into public.reminders(scope, title, body, fires_at) values ('solo', 'Copia de seguridad frenada',
    'La app funciona bien y no se perdió nada, pero hace más de tres días que no se guarda la copia en Dropbox. ' || case
      when e like 'Dropbox no aceptó%' then 'Para arreglarlo, volvé a conectar Dropbox en Más › Laboratorio › Respaldo.'
      when e like 'Dropbox está lleno%' then 'Para arreglarlo, liberá espacio en tu Dropbox.'
      else 'No tenés que tocar nada en la app: avisale a Claude y lo revisa.' end, now()); end if;
end $$;
