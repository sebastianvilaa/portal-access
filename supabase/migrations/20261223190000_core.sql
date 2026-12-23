-- Modelo operativo privado. No contiene datos: la carga inicial se hace fuera del repositorio.
-- No modifica portal_members ni portal_content.
create schema if not exists private;
revoke all on schema private from public;

-- ---------- Personas ----------
create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  initials text not null check (char_length(initials) between 1 and 3),
  role text not null default 'family' check (role in ('admin','budget','family')),
  active boolean not null default false,
  access_from date,
  flags jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.members m
  where m.user_id = (select auth.uid()) and m.active
    and (m.access_from is null
         or m.access_from <= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
$$;
create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$ select private.my_role() is not null $$;
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.my_role() = 'admin', false) $$;
-- 'solo' es un ámbito personal del administrador.
create function private.can_scope(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when s = 'family' then private.is_member() when s = 'solo' then private.is_admin() else false end
$$;
create function private.can_money(s text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when s = 'family' then coalesce(private.my_role() in ('admin','budget'), false)
              when s = 'solo' then private.is_admin() else false end
$$;

-- ---------- Contenido ----------
create table public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb
);
insert into public.settings default values;
create table public.cities (
  id text primary key,
  scope text not null default 'family' check (scope in ('family','solo')),
  position int not null,
  name text not null, short text not null, country text not null, country_code text not null,
  tz text not null, lat double precision, lng double precision,
  arrives date not null, departs date not null check (departs >= arrives),
  cover_path text, hero_path text, credit text,
  editorial jsonb not null default '{}'::jsonb
);
create table public.lodgings (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text not null references public.cities(id),
  name text not null, address text, maps_query text,
  checkin_date date not null, checkin_time text, checkout_date date not null, checkout_time text,
  contact text, instructions text, photo_path text,
  status text not null default 'confirmado' check (status in ('confirmado','alternativa','pendiente','cancelado')),
  source text, version int not null default 1,
  sync_state text not null default 'pendiente' check (sync_state in ('pendiente','conciliado')),
  updated_by uuid, updated_at timestamptz not null default now()
);
create table public.events (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text references public.cities(id),
  kind text not null default 'actividad' check (kind in ('vuelo','tren','traslado','tour','actividad','comida','libre')),
  title text not null,
  status text not null default 'planificado' check (status in ('confirmado','planificado','opcional','libre','pendiente','cancelado')),
  day date not null, starts text check (starts ~ '^\d\d:\d\d$'), part text, tz text not null,
  end_day date, ends text check (ends ~ '^\d\d:\d\d$'), end_tz text,
  place text, maps_query text, provider text, description text,
  details jsonb not null default '{}'::jsonb, previous jsonb, source text,
  version int not null default 1,
  sync_state text not null default 'pendiente' check (sync_state in ('pendiente','conciliado')),
  updated_by uuid, updated_at timestamptz not null default now()
);
create index events_day on public.events(day);
create index events_city on public.events(city_id);
create index lodgings_city on public.lodgings(city_id);
create table public.guides (
  id text primary key,
  scope text not null default 'family' check (scope in ('family','solo')),
  kind text not null check (kind in ('pais','frases','contacto','curiosidad','preparativo')),
  position int not null default 0, title text not null, body jsonb not null default '{}'::jsonb,
  source text, checked_on date
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text references public.cities(id), event_id uuid references public.events(id) on delete set null,
  kind text not null check (kind in ('pasaje','reserva','entrada','recibo','asistencia','otro')),
  passenger text, title text not null,
  path text unique, mime text, size bigint,
  sha256 text unique check (sha256 ~ '^[0-9a-f]{64}$'),
  -- Por defecto se supone que hay importes hasta que alguien lo verifique.
  has_prices boolean not null default true,
  code_box jsonb, source text, version int not null default 1,
  sync_state text not null default 'pendiente' check (sync_state in ('pendiente','conciliado')),
  created_by uuid default auth.uid(), updated_by uuid, updated_at timestamptz not null default now()
);
create index documents_event on public.documents(event_id);
create index documents_city on public.documents(city_id);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text references public.cities(id),
  category text not null, concept text not null,
  status text not null check (status in ('pagado','pendiente','estimado')),
  amount numeric(12,2) not null check (amount >= 0), currency text not null check (currency ~ '^[A-Z]{3}$'),
  usd_charged numeric(12,2), refunded numeric(12,2) not null default 0, payer text, paid_on date, due_on date,
  document_id uuid references public.documents(id) on delete set null, photo_path text,
  alternative boolean not null default false, notes text, source text, version int not null default 1,
  sync_state text not null default 'pendiente' check (sync_state in ('pendiente','conciliado')),
  updated_by uuid, updated_at timestamptz not null default now()
);
create index expenses_city on public.expenses(city_id);
create index expenses_document on public.expenses(document_id);
create table public.budgets (
  scope text primary key check (scope in ('family','solo')),
  initial numeric(12,2), currency text not null default 'USD', notes text
);

-- ---------- Colaborativo ----------
create table public.places (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text not null references public.cities(id),
  category text not null, name text not null, note text, address text,
  lat double precision, lng double precision, photo_path text,
  source_url text check (source_url is null or source_url ~ '^https://'), source_date date,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create index places_city on public.places(city_id);
create table public.place_votes (
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.members(user_id) on delete cascade,
  primary key (place_id, user_id)
);
create index place_votes_user on public.place_votes(user_id);
create table public.missions (
  id text primary key,
  scope text not null default 'family' check (scope in ('family','solo')),
  city_id text references public.cities(id),
  position int not null default 0, title text not null, hint text, secret boolean not null default false
);
create index missions_city on public.missions(city_id);
create table public.journal (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  user_id uuid not null default auth.uid() references public.members(user_id) on delete cascade,
  kind text not null check (kind in ('recuerdo','descubrimiento','mision','pinta')),
  day date not null, city_id text references public.cities(id),
  event_id uuid references public.events(id) on delete set null,
  mission_id text references public.missions(id) on delete cascade,
  place text, body text check (char_length(body) <= 4000), photo_path text,
  created_at timestamptz not null default now(),
  check ((kind = 'mision') = (mission_id is not null)),
  unique (mission_id, user_id)
);
create index journal_day on public.journal(day);
create index journal_user on public.journal(user_id);
create index journal_city on public.journal(city_id);
create index journal_event on public.journal(event_id);
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  scope text not null default 'family' check (scope in ('family','solo')),
  money boolean not null default false,
  event_id uuid references public.events(id) on delete cascade,
  title text not null, body text, fires_at timestamptz not null, sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index reminders_due on public.reminders(fires_at) where sent_at is null;
create index reminders_event on public.reminders(event_id);
create table public.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://'),
  user_id uuid not null default auth.uid() references public.members(user_id) on delete cascade,
  p256dh text not null, auth text not null, created_at timestamptz not null default now()
);
create index push_user on public.push_subscriptions(user_id);
create table public.change_log (
  id bigint generated always as identity primary key,
  tbl text not null, row_id text not null, action text not null,
  before jsonb, after jsonb, by_user uuid, at timestamptz not null default now(),
  reconciled_at timestamptz
);

-- ---------- Versionado, autoría y cola de conciliación ----------
create function private.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.updated_by := auth.uid(); new.updated_at := now();
    if tg_op = 'INSERT' then
      new.version := 1; new.sync_state := 'pendiente';
    else
      new.version := old.version + 1;
      -- Marcar como conciliado es una acción separada de editar.
      if to_jsonb(new) - array['version','sync_state','updated_by','updated_at']
         is distinct from to_jsonb(old) - array['version','sync_state','updated_by','updated_at'] then
        new.sync_state := 'pendiente';
      end if;
    end if;
  end if;
  return new;
end $$;
create function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    insert into public.change_log(tbl,row_id,action,before,after,by_user)
    values (tg_table_name, case when tg_op='DELETE' then old.id::text else new.id::text end, tg_op,
      case when tg_op<>'INSERT' then to_jsonb(old) end, case when tg_op<>'DELETE' then to_jsonb(new) end, auth.uid());
  end if;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['events','lodgings','documents','expenses'] loop
    execute format('create trigger stamp before insert or update on public.%I for each row execute function private.stamp()', t);
    execute format('create trigger log_change after insert or update or delete on public.%I for each row execute function private.log_change()', t);
  end loop;
end $$;

-- Nunca dejar el sistema sin un administrador activo.
create function private.keep_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members where role='admin' and active and access_from is null) then
    raise exception 'Debe quedar al menos un administrador activo';
  end if;
  return null;
end $$;
create trigger keep_admin after update or delete on public.members
  for each statement execute function private.keep_admin();

-- Vincula una cuenta ya creada en Auth. No crea cuentas ni las activa.
create function public.link_member(p_email text, p_name text, p_initials text, p_role text, p_from date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode='42501'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No existe una cuenta con ese correo'; end if;
  insert into public.members(user_id,display_name,initials,role,active,access_from)
  values (uid,p_name,upper(p_initials),p_role,false,p_from);
  return uid;
end $$;
revoke all on function public.link_member(text,text,text,text,date) from public, anon;
grant execute on function public.link_member(text,text,text,text,date) to authenticated;

-- ---------- Permisos ----------
do $$ declare t text; begin
  foreach t in array array['members','settings','cities','lodgings','events','guides','documents','expenses','budgets',
    'places','place_votes','missions','journal','reminders','push_subscriptions','change_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on function private.my_role(), private.is_member(), private.is_admin(), private.can_scope(text), private.can_money(text) to authenticated;
grant select on public.members, public.settings, public.cities, public.lodgings, public.events, public.guides, public.documents,
  public.expenses, public.budgets, public.places, public.place_votes, public.missions, public.journal, public.reminders,
  public.push_subscriptions, public.change_log to authenticated;
grant update (display_name, initials, role, active, access_from, flags) on public.members to authenticated;
grant update on public.settings to authenticated;
grant insert, update, delete on public.cities, public.lodgings, public.events, public.guides, public.documents, public.expenses,
  public.budgets, public.places, public.missions, public.reminders to authenticated;
grant insert, delete on public.place_votes, public.push_subscriptions to authenticated;
grant insert, update, delete on public.journal to authenticated;
grant update (reconciled_at) on public.change_log to authenticated;

create policy read on public.members for select to authenticated using ((select private.is_member()));
create policy edit on public.members for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy read on public.settings for select to authenticated using ((select private.is_member()));
create policy edit on public.settings for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

do $$ declare t text; begin
  foreach t in array array['cities','lodgings','events','guides'] loop
    execute format('create policy read on public.%I for select to authenticated using (private.can_scope(scope))', t);
  end loop;
  foreach t in array array['cities','lodgings','events','guides','missions','reminders'] loop
    execute format('create policy ins on public.%I for insert to authenticated with check ((select private.is_admin()))', t);
    execute format('create policy upd on public.%I for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
    execute format('create policy del on public.%I for delete to authenticated using ((select private.is_admin()))', t);
  end loop;
end $$;
-- Las misiones secretas aparecen al llegar a cada ciudad.
create policy read on public.missions for select to authenticated using (
  (select private.is_admin()) or (private.can_scope(scope) and (not secret or exists (
    select 1 from public.cities c where c.id = city_id and c.arrives <= (now() at time zone c.tz)::date))));
create policy read on public.reminders for select to authenticated using (
  case when money then private.can_money(scope) else private.can_scope(scope) end);

create policy read on public.documents for select to authenticated using (
  case when has_prices then private.can_money(scope) else private.can_scope(scope) end);
-- La familia solo puede aportar recibos propios; siempre se tratan como documentos con importes.
create policy ins on public.documents for insert to authenticated with check (
  (select private.is_admin()) or (scope='family' and (select private.is_member()) and kind='recibo' and has_prices
    and created_by = (select auth.uid()) and path like 'photos/' || (select auth.uid())::text || '/%'));
create policy upd on public.documents for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy del on public.documents for delete to authenticated using ((select private.is_admin()));

create policy read on public.expenses for select to authenticated using (private.can_money(scope));
create policy ins on public.expenses for insert to authenticated with check (private.can_money(scope));
create policy upd on public.expenses for update to authenticated using (private.can_money(scope)) with check (private.can_money(scope));
create policy del on public.expenses for delete to authenticated using ((select private.is_admin()));
create policy read on public.budgets for select to authenticated using (private.can_money(scope));
create policy ins on public.budgets for insert to authenticated with check ((select private.is_admin()));
create policy upd on public.budgets for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy read on public.places for select to authenticated using (private.can_scope(scope));
create policy ins on public.places for insert to authenticated with check (private.can_scope(scope) and created_by = (select auth.uid()));
create policy upd on public.places for update to authenticated
  using (private.can_scope(scope) and (created_by = (select auth.uid()) or (select private.is_admin())))
  with check (private.can_scope(scope) and (created_by = (select auth.uid()) or (select private.is_admin())));
create policy del on public.places for delete to authenticated
  using (private.can_scope(scope) and (created_by = (select auth.uid()) or (select private.is_admin())));
create policy read on public.place_votes for select to authenticated using (exists (select 1 from public.places p where p.id = place_id));
create policy ins on public.place_votes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.places p where p.id = place_id));
create policy del on public.place_votes for delete to authenticated using (user_id = (select auth.uid()) and (select private.is_member()));

create policy read on public.journal for select to authenticated using (private.can_scope(scope));
create policy ins on public.journal for insert to authenticated with check (private.can_scope(scope) and user_id = (select auth.uid())
  and (photo_path is null or photo_path like 'photos/' || (select auth.uid())::text || '/%'));
create policy upd on public.journal for update to authenticated
  using (private.can_scope(scope) and user_id = (select auth.uid()))
  with check (private.can_scope(scope) and user_id = (select auth.uid())
    and (photo_path is null or photo_path like 'photos/' || (select auth.uid())::text || '/%'));
create policy del on public.journal for delete to authenticated using (private.can_scope(scope) and user_id = (select auth.uid()));

create policy own on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy ins on public.push_subscriptions for insert to authenticated with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy del on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));
create policy read on public.change_log for select to authenticated using ((select private.is_admin()));
create policy upd on public.change_log for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------- Archivos privados ----------
-- media/<ámbito>/…  portadas · docs/…  documentos · photos/<usuario>/…  aportes de cada persona
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('trip','trip',false,15728640,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;
create policy trip_read on storage.objects for select to authenticated using (bucket_id='trip' and (
  (select private.is_admin())
  or (name like 'media/%' and private.can_scope(split_part(name,'/',2)))
  or (name like 'docs/%' and exists (select 1 from public.documents d where d.path = name))
  or (name like 'photos/%' and (select private.is_member()) and (
       split_part(name,'/',2) = (select auth.uid())::text
       or exists (select 1 from public.journal j where j.photo_path = name)
       or exists (select 1 from public.places p where p.photo_path = name)
       or exists (select 1 from public.documents d where d.path = name)
       or exists (select 1 from public.expenses e where e.photo_path = name)))));
create policy trip_insert on storage.objects for insert to authenticated with check (bucket_id='trip' and (
  (select private.is_admin()) or ((select private.is_member()) and name like 'photos/' || (select auth.uid())::text || '/%')));
create policy trip_delete on storage.objects for delete to authenticated using (bucket_id='trip' and (
  (select private.is_admin()) or ((select private.is_member()) and name like 'photos/' || (select auth.uid())::text || '/%')));
