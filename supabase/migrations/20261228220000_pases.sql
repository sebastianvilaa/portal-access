-- Pases oficiales de la billetera del teléfono (.pkpass), tal como los entrega el vendedor. Cada uno cuelga de su documento y lo ve quien ve ese documento.
-- documents.pases: [{ path, sha256, para, vence, emisor }]. Un documento con varias entradas lleva un pase por persona, con su nombre en «para».
alter table public.documents add column pases jsonb check (pases is null or jsonb_typeof(pases) = 'array');
comment on column public.documents.pases is 'Pases .pkpass originales. Se cargan solo con private.pase(documento, titulo, enlace, para, sha256).';
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'application/vnd.apple.pkpass') where id = 'trip' and not ('application/vnd.apple.pkpass' = any (allowed_mime_types));

alter policy trip_read on storage.objects using (bucket_id='trip' and (
  (select private.is_admin())
  or (objects.name like 'media/%' and private.can_scope(split_part(objects.name,'/',2)))
  or (objects.name like 'docs/%' and exists (select 1 from public.documents d where d.path = objects.name or d.pases @> jsonb_build_array(jsonb_build_object('path', objects.name))))
  or (objects.name like 'photos/%' and (select private.is_member()) and (
       split_part(objects.name,'/',2) = (select auth.uid())::text
       or exists (select 1 from public.journal j where j.photo_path = objects.name)
       or exists (select 1 from public.places p where p.photo_path = objects.name)
       or exists (select 1 from public.documents d where d.path = objects.name)
       or exists (select 1 from public.expenses e where e.photo_path = objects.name)))));

-- Si se reemplaza la entrada, el pase anterior puede llevar un código que ya no sirve: se quita y se carga el nuevo.
create function private.pase_viejo() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.path is not null and new.path is distinct from old.path and new.pases is not distinct from old.pases then new.pases := null; end if;
  return new;
end $$;
create trigger pase_viejo before update of path on public.documents for each row execute function private.pase_viejo();

/** Suma el pase original a un documento que ya está en la app. Con el mismo «para», reemplaza al anterior. */
create function private.pase(p_documento uuid, p_titulo text, p_url text, p_para text default null, p_sha256 text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  d := private.documento_exacto(p_documento, p_titulo);
  return private.archivo(p_url, jsonb_strip_nulls(jsonb_build_object('scope', d.scope, 'kind', d.kind, 'title', d.title, 'pase', d.id, 'para', nullif(trim(p_para), ''), 'sha256', p_sha256)));
end $$;
revoke all on function private.pase(uuid,text,text,text,text), private.pase_viejo() from public, anon, authenticated;

do $m$
declare f text; n text;
begin
  f := pg_get_functiondef('private.archivo(text,jsonb,text)'::regprocedure);
  n := replace(f, $a$array['id','sin_importes_verificado','sha256']) limit 1$a$, $b$array['id','sin_importes_verificado','sha256','pase','para']) limit 1$b$);
  if n = f then raise exception 'archivo cambió: revisar esta migración'; end if; execute n;
  f := pg_get_functiondef('public.file_done(text,uuid,text,jsonb,text)'::regprocedure);
  n := replace(f, $a$  select * into old from public.documents where sha256 = p_sha;
$a$, $b$  if j.data ? 'pase' then
    select * into old from public.documents where id = (j.data->>'pase')::uuid for update;
    if not found or old.title <> j.data->>'title' or old.scope <> j.data->>'scope' then
      update private.file_jobs set state = 'error', result = jsonb_build_object('error', 'El documento cambió mientras se traía el pase'), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false, 'ok', false); end if;
    if exists (select 1 from public.documents d where d.pases @> jsonb_build_array(jsonb_build_object('sha256', p_sha))) then
      update private.file_jobs set state = 'repetido', result = jsonb_build_object('error', 'Ese pase ya está cargado'), finished_at = now() where id = p_id; return jsonb_build_object('seguir', false, 'ok', false); end if;
    if p_file is null then return jsonb_build_object('seguir', true); end if;
    update public.documents set pases = coalesce((select jsonb_agg(x) from jsonb_array_elements(old.pases) x where x->>'para' is distinct from j.data->>'para'), '[]')
      || jsonb_strip_nulls(jsonb_build_object('path', p_file->>'path', 'sha256', p_sha, 'para', j.data->>'para', 'vence', p_file->>'vence', 'emisor', p_file->>'emisor')),
      version = version + 1, updated_at = now() where id = old.id;
    insert into public.change_log(tbl, row_id, action, before, after, via, reconciled_at) select 'documents', d.id::text, 'UPDATE', to_jsonb(old), to_jsonb(d), 'ChatGPT', now() from public.documents d where d.id = old.id;
    update private.file_jobs set state = 'listo', result = jsonb_build_object('id', old.id, 'sha256', p_sha), finished_at = now() where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  select * into old from public.documents where sha256 = p_sha;
$b$);
  if n = f then raise exception 'file_done cambió: revisar esta migración'; end if; execute n;
end $m$;
