-- ChatGPT trabaja con el conector de Supabase, que ya entra como dueño de la base. La clave propia queda sin uso:
-- se retiran los permisos, sin eliminar nada.
revoke execute on function public.content_call(text,text,jsonb), public.content_reconcile(text,bigint[]), public.content_document(text,jsonb) from service_role;
revoke execute on function public.content_key_create(text,date), public.content_key_list(), public.content_key_revoke(uuid) from authenticated;

create function public.flight_secret(p_secret text) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from private.push_config c where c.cron_secret = p_secret) $$;

-- Las portadas también se pueden cambiar con el mismo procedimiento.
create or replace function private.content_fields(t text) returns text[]
language sql immutable set search_path = '' as $$
  select case t
    when 'events' then array['scope','city_id','kind','title','status','day','starts','part','tz','end_day','ends','end_tz','place','maps_query','provider','description','details','previous','source']
    when 'lodgings' then array['scope','city_id','name','address','maps_query','checkin_date','checkin_time','checkout_date','checkout_time','contact','instructions','status','source','photo_path']
    when 'documents' then array['scope','city_id','event_id','kind','passenger','title','has_prices','source']
    when 'expenses' then array['scope','city_id','category','concept','status','amount','currency','usd_charged','refunded','payer','paid_on','due_on','document_id','alternative','notes','source']
    when 'places' then array['scope','city_id','category','name','note','address','lat','lng','source_url','source_date','photo_path']
    when 'guides' then array['scope','kind','position','title','body','source','checked_on']
    when 'missions' then array['scope','city_id','position','title','hint','secret']
    when 'reminders' then array['scope','money','event_id','title','body','fires_at']
    when 'cities' then array['country','arrives','departs','editorial','cover_path','credit'] end
$$;

-- Procedimientos para el conector. Los tres empiezan igual: leer, simular, aplicar.
create function private.cargar(p_ops jsonb, p_simular boolean default true) returns jsonb
language sql security definer set search_path = '' as $$ select private.content_run(p_ops, p_simular, 'ChatGPT') $$;
create function private.conciliar(p_ids bigint[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; r record;
begin
  update public.change_log set reconciled_at = now() where id = any (p_ids) and reconciled_at is null; get diagnostics n = row_count;
  for r in select distinct c.tbl, c.row_id from public.change_log c where c.id = any (p_ids) and c.tbl in ('events','lodgings','documents','expenses')
    and not exists (select 1 from public.change_log o where o.tbl = c.tbl and o.row_id = c.row_id and o.reconciled_at is null) loop
    execute format('update public.%I set sync_state = ''conciliado'' where id::text = $1', r.tbl) using r.row_id;
  end loop;
  return n;
end $$;

-- Archivos: la base pide a la función "contenido" que los traiga de un enlace temporal. El enlace se borra al usarlo.
create table private.file_jobs (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('documento','foto')), url text, data jsonb not null default '{}',
  state text not null default 'pendiente' check (state in ('pendiente','en curso','listo','repetido','error')), result jsonb,
  created_at timestamptz not null default now(), finished_at timestamptz
);
revoke all on private.file_jobs from public, anon, authenticated;
create function private.archivo(p_url text, p_datos jsonb, p_tipo text default 'documento') returns uuid
language plpgsql security definer set search_path = '' as $$
declare j uuid; bad text;
begin
  if p_url !~ '^https://([a-z0-9-]+\.dl\.dropboxusercontent\.com|upload\.wikimedia\.org)/' then raise exception 'El enlace tiene que ser temporal de Dropbox o de Wikimedia'; end if;
  if p_tipo = 'documento' then
    select x into bad from jsonb_object_keys(p_datos) x where x <> all (private.content_fields('documents') || array['id','sin_importes_verificado','sha256']) limit 1;
    if bad is not null then raise exception 'Campo no admitido: %', bad; end if;
    if not (p_datos ? 'title' and p_datos ? 'kind' and p_datos ? 'scope') then raise exception 'Faltan scope, kind o title'; end if;
  elsif coalesce(p_datos->>'nombre', '') !~ '^[a-z0-9-]{3,60}$' or coalesce(p_datos->>'scope', '') not in ('family','solo') then raise exception 'La foto necesita nombre (minúsculas y guiones) y scope';
  end if;
  insert into private.file_jobs(kind, url, data) values (p_tipo, p_url, p_datos) returning id into j;
  perform net.http_post(url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/contenido', body := jsonb_build_object('id', j),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)), timeout_milliseconds := 30000);
  return j;
end $$;

-- Las usa solo la función "contenido".
create function public.file_claim(p_secret text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j private.file_jobs;
begin
  if not public.flight_secret(p_secret) then raise exception 'No autorizado' using errcode = '42501'; end if;
  select * into j from private.file_jobs where id = p_id and state = 'pendiente' and created_at > now() - interval '20 minutes' for update;
  if not found then return null; end if;
  update private.file_jobs set state = 'en curso', url = null where id = p_id;
  return jsonb_build_object('kind', j.kind, 'url', j.url, 'data', j.data);
end $$;
-- Con p_file nulo pregunta si el archivo ya existe; con p_file lo registra.
create function public.file_done(p_secret text, p_id uuid, p_sha text, p_file jsonb default null, p_error text default null) returns jsonb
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
  doc := coalesce(old.id, (j.data->>'id')::uuid, j.id);
  if exists (select 1 from public.documents where id = doc and path is not null) then
    update private.file_jobs set state = 'error', result = jsonb_build_object('error', 'Ese documento ya tiene otro archivo'), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false);
  end if;
  if p_file is null then return jsonb_build_object('seguir', true); end if;
  r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', 'documents', 'id', doc, 'datos', j.data - array['id','sin_importes_verificado','sha256'], 'sin_importes_verificado', j.data->'sin_importes_verificado')), false, 'ChatGPT');
  if (r->>'ok')::boolean then
    update public.documents set path = p_file->>'path', mime = p_file->>'mime', size = (p_file->>'size')::bigint, sha256 = p_sha where id = doc;
    update private.file_jobs set state = 'listo', result = jsonb_build_object('id', doc, 'sha256', p_sha), finished_at = now() where id = p_id;
  else update private.file_jobs set state = 'error', result = r, finished_at = now() where id = p_id; end if;
  return r;
end $$;

revoke all on function private.cargar(jsonb,boolean), private.conciliar(bigint[]), private.archivo(text,jsonb,text),
  public.flight_secret(text), public.file_claim(text,uuid), public.file_done(text,uuid,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.flight_secret(text), public.file_claim(text,uuid), public.file_done(text,uuid,text,jsonb,text) to service_role;
