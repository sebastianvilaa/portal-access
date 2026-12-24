-- Fichas completas de alojamientos y actividades. Solo agrega: no cambia ni elimina filas.
alter table public.lodgings add column details jsonb not null default '{}';
alter table public.documents add column lodging_id uuid references public.lodgings(id) on delete set null;
create index documents_lodging on public.documents(lodging_id);

create or replace function private.content_fields(t text) returns text[]
language sql immutable set search_path = '' as $$
  select case t
    when 'events' then array['scope','city_id','kind','title','status','day','starts','part','tz','end_day','ends','end_tz','place','maps_query','provider','description','details','previous','source']
    when 'lodgings' then array['scope','city_id','name','address','maps_query','checkin_date','checkin_time','checkout_date','checkout_time','contact','instructions','status','source','photo_path','details']
    when 'documents' then array['scope','city_id','event_id','lodging_id','kind','passenger','title','has_prices','source']
    when 'expenses' then array['scope','city_id','category','concept','status','amount','currency','usd_charged','refunded','payer','paid_on','due_on','document_id','alternative','notes','source']
    when 'places' then array['scope','city_id','category','name','note','address','lat','lng','source_url','source_date','photo_path']
    when 'guides' then array['scope','kind','position','title','body','source','checked_on']
    when 'missions' then array['scope','city_id','position','title','hint','secret']
    when 'reminders' then array['scope','money','event_id','title','body','fires_at']
    when 'cities' then array['country','arrives','departs','editorial','cover_path','credit'] end
$$;

-- "Sin cambios" comparaba por contención: quitar o reordenar un elemento de una lista no se guardaba.
do $$ declare src text := pg_get_functiondef('private.content_run(jsonb,boolean,text)'::regprocedure); fixed text;
begin
  fixed := replace(src, 'if old @> d then', 'if (select bool_and(old->x.key is not distinct from x.value) from jsonb_each(d) x) then');
  if fixed = src then raise exception 'No se encontró la comparación'; end if;
  execute fixed;
end $$;

-- Lo que no puede quedar en una ficha, venga de la app o del conector: importes a la vista de la familia, PIN,
-- enlaces que no sean https y fotos guardadas en la carpeta de otro ámbito.
create function private.ficha_check() returns trigger
language plpgsql set search_path = '' as $$
declare n jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end; d jsonb := coalesce(new.details, '{}'); txt text; k text; f text;
begin
  foreach k in array array['title','name','place','address','provider','description','instructions','contact','details'] loop
    if n->k is distinct from o->k then txt := concat_ws(' ', txt, n->>k); end if;
  end loop;
  if new.scope = 'family' and txt ~* '(£|€|\$|\m(usd|eur|gbp|chf|ars)\M)\s?\d|\d\s?(£|€|\$|\m(usd|eur|gbp|chf|ars|euros?|libras?|d[oó]lares|francos)\M)' then
    raise exception 'La ficha la ve toda la familia: los importes van solo en gastos'; end if;
  if txt ~* '\mpin\M\W{0,4}\d{3,}' or txt ~* '\mpin\M (de|para|es)\M[^.]{0,40}\d{3,}' then raise exception 'El PIN de la reserva no se guarda en la ficha'; end if;
  if d ? 'enlace' and d->>'enlace' !~ '^https://' then raise exception 'El enlace tiene que empezar con https'; end if;
  if d ? 'fotos' and jsonb_typeof(d->'fotos') <> 'array' then raise exception 'fotos tiene que ser una lista'; end if;
  for f in select x->>'path' from jsonb_array_elements(coalesce(d->'fotos', '[]')) x union all select d->>'foto' where d ? 'foto' union all select n->>'photo_path' where n->>'photo_path' is not null loop
    if f is null or f !~ ('^media/' || new.scope || '/[A-Za-z0-9._-]+$') then raise exception 'La foto tiene que estar en media/%/', new.scope; end if;
  end loop;
  return new;
end $$;
create trigger ficha_check before insert or update on public.lodgings for each row execute function private.ficha_check();
create trigger ficha_check before insert or update on public.events for each row execute function private.ficha_check();

-- Trae una foto y la suma al final de la galería de una ficha.
create function private.foto(p_url text, p_tabla text, p_id uuid, p_titulo text default null, p_credito text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  if p_tabla = 'lodgings' then select scope into s from public.lodgings where id = p_id; elsif p_tabla = 'events' then select scope into s from public.events where id = p_id;
  else raise exception 'La tabla tiene que ser lodgings o events'; end if;
  if s is null then raise exception 'No existe esa ficha'; end if;
  return private.archivo(p_url, jsonb_build_object('scope', s, 'nombre', 'ficha-' || replace(gen_random_uuid()::text, '-', ''),
    'ficha', jsonb_strip_nulls(jsonb_build_object('tabla', p_tabla, 'id', p_id, 'title', p_titulo, 'credit', p_credito))), 'foto');
end $$;
create function private.foto_lista() returns trigger
language plpgsql security definer set search_path = '' as $$
declare g jsonb := new.data->'ficha'; l jsonb; r jsonb;
begin
  if exists (select 1 from private.file_jobs j where j.id <> new.id and j.state = 'listo' and j.data->'ficha'->>'id' = g->>'id' and j.result->>'sha256' = new.result->>'sha256') then
    new.state := 'repetido'; return new; end if;
  execute format('select coalesce(details->''fotos'', ''[]'') from public.%I where id::text = $1 for update', g->>'tabla') into l using g->>'id';
  r := private.content_run(jsonb_build_array(jsonb_build_object('tabla', g->>'tabla', 'id', g->>'id', 'datos', jsonb_build_object('details', jsonb_build_object('fotos',
    l || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('path', new.result->>'path', 'title', g->'title', 'credit', g->'credit'))))))), false, 'ChatGPT');
  if not (r->>'ok')::boolean then new.state := 'error'; new.result := new.result || jsonb_build_object('error', r->>'error'); end if;
  return new;
end $$;
create trigger foto_lista before update on private.file_jobs for each row
  when (new.state = 'listo' and old.state <> 'listo' and new.kind = 'foto' and new.data ? 'ficha') execute function private.foto_lista();

revoke all on function private.foto(text,text,uuid,text,text), private.foto_lista(), private.ficha_check() from public, anon, authenticated;
