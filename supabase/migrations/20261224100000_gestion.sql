-- Gestión de documentos y alojamientos desde el conector. Lo que se elimina o se reemplaza queda en una papelera privada.
-- Solo agrega: no cambia ni elimina filas existentes.
create table private.papelera (
  id bigint generated always as identity primary key,
  documento uuid not null, titulo text not null, tipo text not null check (tipo in ('eliminado','reemplazado')),
  fila jsonb not null, gastos uuid[] not null default '{}', motivo text, via text, por uuid, en timestamptz not null default now(),
  restaurado_en timestamptz
);
alter table private.papelera enable row level security;
revoke all on private.papelera from public, anon, authenticated;

-- Ningún documento con archivo se pierde: cualquier borrado o cambio de archivo pasa por acá, venga de donde venga.
create function private.a_papelera() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.path is not null and (tg_op = 'DELETE' or new.path is distinct from old.path) then
    insert into private.papelera(documento, titulo, tipo, fila, gastos, motivo, via, por) values (old.id, old.title, case tg_op when 'DELETE' then 'eliminado' else 'reemplazado' end, to_jsonb(old),
      coalesce((select array_agg(e.id) from public.expenses e where tg_op = 'DELETE' and e.document_id = old.id), '{}'),
      nullif(current_setting('viaje.motivo', true), ''), coalesce(nullif(current_setting('viaje.via', true), ''), case when auth.uid() is not null then 'app' else 'sql' end), auth.uid());
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger a_papelera before delete or update of path on public.documents for each row execute function private.a_papelera();

create function private.autoria(p_motivo text) returns void
language sql set search_path = '' as $$
  select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true), set_config('viaje.via', case when p_motivo is null then '' else 'ChatGPT' end, true), set_config('viaje.motivo', coalesce(p_motivo, ''), true);
$$;
create function private.documento_exacto(p_id uuid, p_titulo text) returns public.documents
language plpgsql set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_id for update;
  if not found then raise exception 'No existe ese documento'; end if;
  if d.title is distinct from trim(p_titulo) then raise exception 'El título no coincide. El documento % se llama «%»', p_id, d.title; end if;
  return d;
end $$;

create function private.eliminar_documento(p_id uuid, p_titulo text, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.documents; n bigint;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Falta el motivo'; end if;
  d := private.documento_exacto(p_id, p_titulo); perform private.autoria(p_motivo);
  if d.path is null then raise exception 'Ese documento todavía no tiene archivo: no hay nada para mandar a la papelera'; end if;
  delete from public.documents where id = p_id;
  select max(id) into n from private.papelera where documento = p_id and tipo = 'eliminado';
  insert into public.change_log(tbl, row_id, action, before, via, reconciled_at) values ('documents', p_id::text, 'DELETE', to_jsonb(d), 'ChatGPT', now());
  perform private.autoria(null);
  return jsonb_build_object('ok', true, 'papelera', n, 'eliminado', d.title);
end $$;

-- El archivo nuevo ocupa el lugar del anterior: mismo id, título, reserva, actividad y gastos.
create function private.reemplazar_documento(p_id uuid, p_titulo text, p_url text, p_motivo text, p_sin_importes boolean default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.documents; j uuid;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Falta el motivo'; end if;
  d := private.documento_exacto(p_id, p_titulo);
  if d.path is null then raise exception 'Ese documento todavía no tiene archivo: usá private.archivo con su id'; end if;
  if not d.has_prices and p_sin_importes is null then raise exception 'El archivo actual lo ve toda la familia porque no tiene importes. Revisá el nuevo e indicá p_sin_importes: true si tampoco tiene, false si tiene'; end if;
  j := private.archivo(p_url, jsonb_build_object('scope', d.scope, 'kind', d.kind, 'title', d.title, 'id', d.id));
  update private.file_jobs set data = data || jsonb_build_object('reemplaza', d.id, 'motivo', p_motivo, 'has_prices', not coalesce(p_sin_importes, false)) where id = j;
  return j;
end $$;

create function private.restaurar_documento(p_papelera bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p private.papelera; f jsonb; otro public.documents; antes jsonb; cols text;
begin
  select * into p from private.papelera where id = p_papelera for update;
  if not found then raise exception 'No existe ese número en la papelera'; end if;
  if p.restaurado_en is not null then raise exception 'Ya se restauró el %', p.restaurado_en; end if;
  f := p.fila; perform private.autoria('Restauración desde la papelera');
  if not exists (select 1 from storage.objects where bucket_id = 'trip' and name = f->>'path') then raise exception 'El archivo ya no está guardado'; end if;
  select * into otro from public.documents where sha256 = f->>'sha256';
  if found then raise exception 'Ese mismo archivo ya está en la app: «%»', otro.title; end if;
  select to_jsonb(d) into antes from public.documents d where d.id = p.documento for update;
  if p.tipo = 'eliminado' then
    if antes is not null then raise exception 'Ya existe un documento con ese id: «%»', antes->>'title'; end if;
    if not exists (select 1 from public.events where id::text = f->>'event_id') then f := f || '{"event_id":null}'; end if;
    if not exists (select 1 from public.lodgings where id::text = f->>'lodging_id') then f := f || '{"lodging_id":null}'; end if;
    f := f || jsonb_build_object('version', (f->>'version')::int + 1, 'updated_at', now());
    select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(f) k;
    execute format('insert into public.documents (%1$s) select %1$s from jsonb_populate_record(null::public.documents, $1)', cols) using f;
    update public.expenses set document_id = p.documento where id = any (p.gastos) and document_id is null;
  else
    if antes is null then raise exception 'El documento está eliminado: restauralo primero'; end if;
    update public.documents set path = f->>'path', mime = f->>'mime', size = (f->>'size')::bigint, sha256 = f->>'sha256', code_box = nullif(f->'code_box', 'null'), has_prices = (f->>'has_prices')::boolean, version = version + 1, updated_at = now() where id = p.documento;
  end if;
  update private.papelera set restaurado_en = now() where id = p.id;
  insert into public.change_log(tbl, row_id, action, before, after, via, reconciled_at) select 'documents', p.documento::text, case p.tipo when 'eliminado' then 'INSERT' else 'UPDATE' end, antes, to_jsonb(d), 'ChatGPT', now() from public.documents d where d.id = p.documento;
  perform private.autoria(null);
  return jsonb_build_object('ok', true, 'restaurado', p.titulo, 'id', p.documento);
end $$;
create function private.ver_papelera() returns table(papelera bigint, documento uuid, titulo text, tipo text, ambito text, motivo text, via text, en timestamptz, restaurado_en timestamptz)
language sql stable security definer set search_path = '' as $$
  select id, documento, titulo, tipo, fila->>'scope', motivo, via, en, restaurado_en from private.papelera order by id desc
$$;

create or replace function public.file_done(p_secret text, p_id uuid, p_sha text, p_file jsonb default null, p_error text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j private.file_jobs; old public.documents; r jsonb; doc uuid;
begin
  if not public.flight_secret(p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into j from private.file_jobs where id = p_id and state = 'en curso' for update; if not found then return null; end if;
  if p_error is not null then update private.file_jobs set state = 'error', result = jsonb_build_object('error', p_error), finished_at = now() where id = p_id; return null; end if;
  if j.data ? 'sha256' and lower(j.data->>'sha256') <> p_sha then
    update private.file_jobs set state = 'error', result = jsonb_build_object('error', 'La huella no coincide', 'sha256', p_sha), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false);
  end if;
  if j.kind = 'foto' then
    if p_file is null then return jsonb_build_object('seguir', true); end if;
    update private.file_jobs set state = 'listo', result = p_file || jsonb_build_object('sha256', p_sha), finished_at = now() where id = p_id; return p_file;
  end if;
  select * into old from public.documents where sha256 = p_sha;
  if old.path is not null then
    update private.file_jobs set state = 'repetido', result = jsonb_build_object('id', old.id, 'title', old.title), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false);
  end if;
  if j.data ? 'reemplaza' then
    select * into old from public.documents where id = (j.data->>'reemplaza')::uuid for update;
    if not found or old.title <> j.data->>'title' or old.scope <> j.data->>'scope' then
      update private.file_jobs set state = 'error', result = jsonb_build_object('error', 'El documento cambió mientras se traía el archivo'), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false, 'ok', false); end if;
    if p_file is null then return jsonb_build_object('seguir', true); end if;
    perform private.autoria(j.data->>'motivo');
    update public.documents set path = p_file->>'path', mime = p_file->>'mime', size = (p_file->>'size')::bigint, sha256 = p_sha, code_box = null, has_prices = (j.data->>'has_prices')::boolean, version = version + 1, updated_at = now() where id = old.id;
    insert into public.change_log(tbl, row_id, action, before, after, via, reconciled_at) select 'documents', d.id::text, 'UPDATE', to_jsonb(old), to_jsonb(d), 'ChatGPT', now() from public.documents d where d.id = old.id;
    perform private.autoria(null);
    update private.file_jobs set state = 'listo', result = jsonb_build_object('id', old.id, 'sha256', p_sha, 'papelera', (select max(id) from private.papelera where documento = old.id)), finished_at = now() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  doc := coalesce(old.id, (j.data->>'id')::uuid, j.id);
  if exists (select 1 from public.documents where id = doc and path is not null) then
    update private.file_jobs set state = 'error', result = jsonb_build_object('error', 'Ese documento ya tiene otro archivo: usá private.reemplazar_documento'), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false);
  end if;
  if p_file is null then return jsonb_build_object('seguir', true); end if;
  r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'documents', 'id', doc, 'datos', j.data - array['id','sin_importes_verificado','sha256'], 'sin_importes_verificado', j.data->'sin_importes_verificado')), false, 'ChatGPT');
  if (r->>'ok')::boolean then
    update public.documents set path = p_file->>'path', mime = p_file->>'mime', size = (p_file->>'size')::bigint, sha256 = p_sha where id = doc;
    update private.file_jobs set state = 'listo', result = jsonb_build_object('id', doc, 'sha256', p_sha), finished_at = now() where id = p_id;
  else update private.file_jobs set state = 'error', result = r, finished_at = now() where id = p_id; end if;
  return r;
end $$;

-- Un alojamiento que se cancela o se cambia no se borra: conserva su ficha, su comprobante y su historial.
create function private.cancelar_alojamiento(p_id uuid, p_nombre text, p_motivo text, p_nuevo jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.lodgings; ops jsonb; nuevo uuid := gen_random_uuid(); r jsonb;
begin
  select * into l from public.lodgings where id = p_id for update;
  if not found then raise exception 'No existe ese alojamiento'; end if;
  if l.name is distinct from trim(p_nombre) then raise exception 'El nombre no coincide. Ese alojamiento se llama «%»', l.name; end if;
  if l.status = 'cancelado' then raise exception 'Ya estaba cancelado'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Falta el motivo'; end if;
  ops := jsonb_build_array(jsonb_build_object('tabla', 'lodgings', 'id', p_id, 'datos', jsonb_build_object('status', 'cancelado', 'details', jsonb_build_object('cancelacion',
    jsonb_strip_nulls(jsonb_build_object('fecha', (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'motivo', p_motivo, 'reemplazo', case when p_nuevo is not null then nuevo end))))));
  if p_nuevo is not null then
    if coalesce(p_nuevo->>'name', '') = '' then raise exception 'Falta el nombre (name) del alojamiento nuevo'; end if;
    ops := ops || jsonb_build_array(jsonb_build_object('tabla', 'lodgings', 'id', nuevo, 'datos', jsonb_build_object('scope', l.scope, 'city_id', l.city_id, 'checkin_date', l.checkin_date, 'checkout_date', l.checkout_date, 'status', 'confirmado')
      || p_nuevo || jsonb_build_object('details', coalesce(p_nuevo->'details', '{}') || jsonb_build_object('anterior', p_id))));
  end if;
  r := private.content_run(ops, false, 'ChatGPT');
  if not (r->>'ok')::boolean then raise exception '%', r->>'error'; end if;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'cancelado', l.name, 'nuevo', case when p_nuevo is not null then nuevo end));
end $$;
create function private.cambiar_alojamiento(p_id uuid, p_nombre text, p_motivo text, p_nuevo jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_nuevo is null then raise exception 'Faltan los datos del alojamiento nuevo'; end if;
  return private.cancelar_alojamiento(p_id, p_nombre, p_motivo, p_nuevo);
end $$;

-- Una foto no se suma sobre un cambio de la app que todavía no se concilió: se avisa antes de traerla.
create or replace function private.foto(p_url text, p_tabla text, p_id uuid, p_titulo text default null, p_credito text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s text; e text;
begin
  if p_tabla = 'lodgings' then select scope, sync_state into s, e from public.lodgings where id = p_id; elsif p_tabla = 'events' then select scope, sync_state into s, e from public.events where id = p_id;
  else raise exception 'La tabla tiene que ser lodgings o events'; end if;
  if s is null then raise exception 'No existe esa ficha'; end if;
  if e = 'pendiente' then raise exception 'Hay un cambio hecho en la app sin conciliar en esa ficha'; end if;
  return private.archivo(p_url, jsonb_build_object('scope', s, 'nombre', 'ficha-' || replace(gen_random_uuid()::text, '-', ''),
    'ficha', jsonb_strip_nulls(jsonb_build_object('tabla', p_tabla, 'id', p_id, 'title', p_titulo, 'credit', p_credito))), 'foto');
end $$;

revoke all on function private.a_papelera(), private.autoria(text), private.documento_exacto(uuid,text), private.eliminar_documento(uuid,text,text), private.reemplazar_documento(uuid,text,text,text,boolean),
  private.restaurar_documento(bigint), private.ver_papelera(), private.cancelar_alojamiento(uuid,text,text,jsonb), private.cambiar_alojamiento(uuid,text,text,jsonb) from public, anon, authenticated;
