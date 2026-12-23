-- Carga de contenido desde afuera de la app, con una clave propia, revocable y acotada:
-- no elimina filas, no ve personas ni recuerdos, y todo queda en change_log.
alter table public.change_log add column via text;
create table private.content_keys (
  id uuid primary key default gen_random_uuid(), name text not null, hash bytea not null unique,
  created_by uuid not null, created_at timestamptz not null default now(), expires_at timestamptz not null, last_used timestamptz, revoked_at timestamptz
);
revoke all on private.content_keys from public, anon, authenticated;

-- La clave se muestra una sola vez; acá queda únicamente su huella.
create function public.content_key_create(p_name text, p_until date) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := 'viaje_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if p_until <= current_date or p_until > current_date + 400 then raise exception 'El vencimiento tiene que ser dentro de los próximos 400 días'; end if;
  insert into private.content_keys(name, hash, created_by, expires_at) values (left(p_name, 60), sha256(convert_to(k,'UTF8')), auth.uid(), p_until);
  return k;
end $$;
create function public.content_key_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(k) - 'hash' - 'created_by' order by k.created_at desc), '[]') from private.content_keys k);
end $$;
create function public.content_key_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  update private.content_keys set revoked_at = now() where id = p_id and revoked_at is null;
end $$;
create function private.content_key_ok(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.content_keys set last_used = now() where hash = sha256(convert_to(p_key,'UTF8')) and revoked_at is null and expires_at > now();
  return found;
end $$;

-- Campos que se pueden escribir en cada tabla. Lo que no está acá se rechaza.
create function private.content_fields(t text) returns text[]
language sql immutable set search_path = '' as $$
  select case t
    when 'events' then array['scope','city_id','kind','title','status','day','starts','part','tz','end_day','ends','end_tz','place','maps_query','provider','description','details','previous','source']
    when 'lodgings' then array['scope','city_id','name','address','maps_query','checkin_date','checkin_time','checkout_date','checkout_time','contact','instructions','status','source']
    when 'documents' then array['scope','city_id','event_id','kind','passenger','title','has_prices','source']
    when 'expenses' then array['scope','city_id','category','concept','status','amount','currency','usd_charged','refunded','payer','paid_on','due_on','document_id','alternative','notes','source']
    when 'places' then array['scope','city_id','category','name','note','address','lat','lng','source_url','source_date']
    when 'guides' then array['scope','kind','position','title','body','source','checked_on']
    when 'missions' then array['scope','city_id','position','title','hint','secret']
    when 'reminders' then array['scope','money','event_id','title','body','fires_at']
    when 'cities' then array['country','arrives','departs','editorial'] end
$$;

-- Aplica todas las operaciones o ninguna. Con p_dry muestra el resultado y no guarda nada.
-- Operación: {"tabla","id" o "ref","datos",["version"],["reemplazar_pendiente"],["sin_importes_verificado"]}
create function private.content_run(p_ops jsonb, p_dry boolean, p_via text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i int := 0; n int; op jsonb; t text; rid text; d jsonb; allowed text[]; bad text; old jsonb; neu jsonb; cols text; res jsonb := '[]'; act text; k text; dup jsonb; versioned boolean;
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) not between 1 and 200 then return jsonb_build_object('ok', false, 'error', 'Se esperan entre 1 y 200 operaciones'); end if;
  -- La autoría queda en "via". Sin usuario, los disparadores de la app no marcan estos cambios como pendientes de conciliar.
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  begin
    for n in 0 .. jsonb_array_length(p_ops) - 1 loop
      i := n; op := p_ops->i; t := op->>'tabla'; d := op->'datos'; allowed := private.content_fields(t); dup := null;
      if allowed is null then raise exception 'Tabla no admitida: %', coalesce(t, '(vacía)'); end if;
      if jsonb_typeof(d) is distinct from 'object' or d = '{}' then raise exception 'Faltan los datos'; end if;
      select x into bad from jsonb_object_keys(d) x where x <> all (allowed) limit 1;
      if bad is not null then raise exception 'Campo no admitido en %: %', t, bad; end if;
      rid := coalesce(op->>'id', case when t in ('guides','missions','cities') then op->>'ref' when op->>'ref' is not null then md5('viaje:' || t || ':' || lower(trim(op->>'ref')))::uuid::text end);
      if rid is null then raise exception 'Falta id o ref'; end if;
      versioned := t in ('events','lodgings','documents','expenses');
      execute format('select to_jsonb(x) from public.%I x where x.id::text = $1 for update', t) into old using rid;
      if old is not null and op ? 'version' and versioned and (op->>'version')::int <> (old->>'version')::int then raise exception 'La versión actual es %: volvé a leer antes de escribir', old->>'version'; end if;
      if old->>'sync_state' = 'pendiente' and not coalesce((op->>'reemplazar_pendiente')::boolean, false) then raise exception 'Hay un cambio hecho en la app sin conciliar'; end if;
      if d->>'has_prices' = 'false' and coalesce((old->>'has_prices')::boolean, true) and not coalesce((op->>'sin_importes_verificado')::boolean, false) then raise exception 'Para marcar un documento sin importes hay que confirmar sin_importes_verificado'; end if;
      foreach k in array array['details','body','editorial'] loop -- los objetos se combinan; un null quita esa clave
        if jsonb_typeof(d->k) = 'object' and t <> 'reminders' then d := jsonb_set(d, array[k], jsonb_strip_nulls(coalesce(old->k, '{}') || (d->k))); end if;
      end loop;
      if t = 'events' and old->>'starts' is not null and d ? 'starts' and d->>'starts' is distinct from old->>'starts' and not d ? 'previous' then
        d := d || jsonb_build_object('previous', jsonb_build_object('starts', old->>'starts', 'ends', old->>'ends', 'source', coalesce(d->>'source', old->>'source')));
      end if;
      select string_agg(quote_ident(x), ',') into cols from jsonb_object_keys(d) x;
      if old is null then
        if t = 'cities' then raise exception 'No existe la ciudad %', rid; end if;
        act := 'INSERT';
        if t = 'events' then select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title)) into dup from public.events e where e.day = (d->>'day')::date and e.kind = d->>'kind' and e.starts is not distinct from d->>'starts'; end if;
        execute format('insert into public.%1$I (id,%2$s) select $2::%3$s,%2$s from jsonb_populate_record(null::public.%1$I, $1)', t, cols, case when t in ('guides','missions') then 'text' else 'uuid' end) using d, rid;
        if versioned then execute format('update public.%I set sync_state = ''conciliado'' where id::text = $1', t) using rid; end if;
      else
        act := 'UPDATE';
        if old @> d then res := res || jsonb_build_object('indice', i, 'tabla', t, 'id', rid, 'accion', 'sin cambios', 'version', old->'version'); continue; end if;
        execute format('update public.%1$I x set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where x.id::text = $2', t, cols) using d, rid;
        if versioned then execute format('update public.%I set version = version + 1, sync_state = ''conciliado'', updated_by = null, updated_at = now() where id::text = $1', t) using rid; end if;
      end if;
      execute format('select to_jsonb(x) from public.%I x where x.id::text = $1', t) into neu using rid;
      insert into public.change_log(tbl, row_id, action, before, after, via, reconciled_at) values (t, rid, act, old, neu, p_via, now());
      res := res || jsonb_strip_nulls(jsonb_build_object('indice', i, 'tabla', t, 'id', rid, 'accion', case act when 'INSERT' then 'alta' else 'edición' end, 'version', neu->'version', 'posible_duplicado', dup));
    end loop;
    if p_dry then raise exception using errcode = 'ZZ001', message = 'simulación'; end if;
  exception when sqlstate 'ZZ001' then null;
    when others then return jsonb_build_object('ok', false, 'indice', i, 'error', sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'simulacion', p_dry, 'resultados', res);
end $$;

create function private.content_export() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('leido', now(),
    'cities', (select jsonb_agg(to_jsonb(x) - 'cover_path' - 'hero_path' - 'credit' order by x.position) from public.cities x),
    'events', (select jsonb_agg(to_jsonb(x) - 'updated_by' order by x.day, x.starts) from public.events x),
    'lodgings', (select jsonb_agg(to_jsonb(x) - 'updated_by' - 'photo_path' order by x.checkin_date) from public.lodgings x),
    'documents', (select jsonb_agg(to_jsonb(x) - 'updated_by' - 'created_by' - 'code_box' order by x.title) from public.documents x),
    'expenses', (select jsonb_agg(to_jsonb(x) - 'updated_by' - 'photo_path' order by x.due_on, x.concept) from public.expenses x),
    'places', (select jsonb_agg(to_jsonb(x) - 'created_by' - 'photo_path' order by x.city_id, x.name) from public.places x),
    'guides', (select jsonb_agg(to_jsonb(x) order by x.kind, x.position) from public.guides x),
    'missions', (select jsonb_agg(to_jsonb(x) order by x.position) from public.missions x),
    'reminders', (select jsonb_agg(to_jsonb(x) order by x.fires_at) from public.reminders x where x.sent_at is null),
    'pendientes_de_conciliar', (select jsonb_agg(jsonb_build_object('n', x.id, 'tabla', x.tbl, 'id', x.row_id, 'accion', x.action, 'antes', x.before, 'despues', x.after, 'fecha', x.at) order by x.id) from public.change_log x where x.reconciled_at is null and private.content_fields(x.tbl) is not null))
$$;

-- Los llama solo la función "contenido", que recibe la clave.
create function public.content_call(p_key text, p_action text, p_ops jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.content_key_ok(p_key) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  return case p_action when 'leer' then jsonb_build_object('ok', true, 'contenido', private.content_export())
    when 'simular' then private.content_run(p_ops, true, 'ChatGPT') when 'aplicar' then private.content_run(p_ops, false, 'ChatGPT')
    when 'validar' then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'Acción desconocida') end;
end $$;
-- Un cambio de la app ya pasado al documento maestro se marca como conciliado.
create function public.content_reconcile(p_key text, p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n int; r record;
begin
  if not private.content_key_ok(p_key) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  perform set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
  update public.change_log set reconciled_at = now() where id = any (p_ids) and reconciled_at is null; get diagnostics n = row_count;
  for r in select distinct c.tbl, c.row_id from public.change_log c where c.id = any (p_ids) and c.tbl in ('events','lodgings','documents','expenses')
    and not exists (select 1 from public.change_log o where o.tbl = c.tbl and o.row_id = c.row_id and o.reconciled_at is null) loop
    execute format('update public.%I set sync_state = ''conciliado'' where id::text = $1', r.tbl) using r.row_id;
  end loop;
  return jsonb_build_object('ok', true, 'conciliados', n);
end $$;
-- Registra un archivo ya verificado por huella. Devuelve el documento existente si está repetido.
create function public.content_document(p_key text, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.documents; r jsonb; new_id uuid := coalesce((p_doc->>'id')::uuid, gen_random_uuid());
begin
  if not private.content_key_ok(p_key) then return jsonb_build_object('ok', false, 'error', 'clave'); end if;
  select * into old from public.documents where sha256 = p_doc->>'sha256';
  if found and old.path is not null then return jsonb_build_object('ok', true, 'accion', 'repetido', 'id', old.id); end if;
  if found then new_id := old.id; end if;
  if exists (select 1 from public.documents where id = new_id and path is not null) then return jsonb_build_object('ok', false, 'error', 'Ese documento ya tiene un archivo'); end if;
  if p_doc->>'path' is null then return jsonb_build_object('ok', true, 'accion', 'subir', 'id', new_id); end if;
  r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'documents', 'id', new_id, 'datos', p_doc->'datos', 'sin_importes_verificado', p_doc->'sin_importes_verificado')), false, 'ChatGPT');
  if (r->>'ok')::boolean then update public.documents set path = p_doc->>'path', mime = p_doc->>'mime', size = (p_doc->>'size')::bigint, sha256 = p_doc->>'sha256' where id = new_id; end if;
  return r || jsonb_build_object('id', new_id);
end $$;
-- La misma carga, desde un archivo elegido en la app por el administrador.
create function public.content_import(p_ops jsonb, p_dry boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  return private.content_run(p_ops, p_dry, 'Archivo importado');
end $$;

revoke all on function private.content_key_ok(text), private.content_fields(text), private.content_run(jsonb,boolean,text), private.content_export(),
  public.content_key_create(text,date), public.content_key_list(), public.content_key_revoke(uuid), public.content_import(jsonb,boolean),
  public.content_call(text,text,jsonb), public.content_reconcile(text,bigint[]), public.content_document(text,jsonb) from public, anon, authenticated;
grant execute on function public.content_key_create(text,date), public.content_key_list(), public.content_key_revoke(uuid), public.content_import(jsonb,boolean) to authenticated;
grant execute on function public.content_call(text,text,jsonb), public.content_reconcile(text,bigint[]), public.content_document(text,jsonb) to service_role;
