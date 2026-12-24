-- Foto de perfil: cada persona maneja solo la suya. El archivo queda en su carpeta privada y lo ve quien tiene acceso al viaje.
alter table public.members add column photo_path text check (photo_path ~ ('^photos/' || user_id::text || '/[A-Za-z0-9._-]+$'));
create policy trip_read_perfil on storage.objects for select to authenticated using (
  bucket_id = 'trip' and objects.name like 'photos/%' and (select private.is_member())
  and exists (select 1 from public.members m where m.photo_path = objects.name));
create function public.my_photo(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  if p_path is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'trip' and o.name = p_path) then raise exception 'La foto no se subió'; end if;
  update public.members set photo_path = p_path where user_id = (select auth.uid());
end $$;

-- Ubicación puntual del grupo: una fila por persona que se pisa cada vez, sin historial. Al vencer se vacía.
-- Está en el esquema privado: la app solo llega por las funciones de abajo.
create table private.meets (
  user_id uuid primary key, -- las funciones solo aceptan personas con acceso; una fila de alguien que ya no está no se muestra y se vacía al vencer
  lat double precision check (lat between -90 and 90), lng double precision check (lng between -180 and 180), accuracy real,
  shared_at timestamptz, shared_until timestamptz,
  seeking_at timestamptz, seeking_until timestamptz,
  notice text check (notice in ('comparte','busca')), notice_at timestamptz, sent_at timestamptz
);
alter table private.meets enable row level security;
revoke all on private.meets from public, anon, authenticated;

create function private.meets_clean() returns void
language sql security definer set search_path = '' as $$
  update private.meets set lat = null, lng = null, accuracy = null, shared_at = null, shared_until = null where shared_until <= now();
  update private.meets set seeking_at = null, seeking_until = null where seeking_until <= now();
$$;
/** Pide el envío en el momento. Si falla, sale con la revisión de cada cinco minutos. */
create function private.push_now() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)), body := '{}'::jsonb);
exception when others then null;
end $$;
/** Estado del grupo: solo personas con acceso vigente. Dice si tienen avisos activados, sin mostrar sus datos. */
create function public.meet_state() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  perform private.meets_clean();
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'lat', g.lat, 'lng', g.lng, 'accuracy', g.accuracy, 'shared_at', g.shared_at, 'shared_until', g.shared_until,
      'seeking_at', g.seeking_at, 'seeking_until', g.seeking_until, 'push', exists (select 1 from public.push_subscriptions s where s.user_id = m.user_id)) order by m.display_name), '[]')
    from public.members m left join private.meets g on g.user_id = m.user_id where private.role_of(m.user_id) is not null);
end $$;
create function public.meet_share(p_lat double precision, p_lng double precision, p_accuracy double precision default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare yo uuid := (select auth.uid()); antes private.meets;
begin
  if not private.is_member() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  if p_lat is null or p_lng is null then raise exception 'Falta la ubicación'; end if;
  select * into antes from private.meets where user_id = yo;
  insert into private.meets(user_id, lat, lng, accuracy, shared_at, shared_until) values (yo, p_lat, p_lng, p_accuracy, now(), now() + interval '1 hour')
    on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, shared_at = excluded.shared_at, shared_until = excluded.shared_until;
  -- Tocar varias veces actualiza el lugar sin repetir el aviso.
  if antes.notice is distinct from 'comparte' or antes.notice_at is null or antes.notice_at < now() - interval '2 minutes' then
    update private.meets set notice = 'comparte', notice_at = now(), sent_at = null where user_id = yo; perform private.push_now();
  end if;
  return public.meet_state();
end $$;
create function public.meet_seek() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare yo uuid := (select auth.uid()); antes private.meets;
begin
  if not private.is_member() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  select * into antes from private.meets where user_id = yo;
  if antes.seeking_until > now() and antes.seeking_at > now() - interval '2 minutes' then raise exception 'El aviso ya salió. Podés repetirlo en dos minutos.'; end if;
  insert into private.meets(user_id, seeking_at, seeking_until, notice, notice_at) values (yo, now(), now() + interval '30 minutes', 'busca', now())
    on conflict (user_id) do update set seeking_at = excluded.seeking_at, seeking_until = excluded.seeking_until, notice = excluded.notice, notice_at = excluded.notice_at, sent_at = null;
  perform private.push_now();
  return public.meet_state();
end $$;
/** p_what: 'ubicacion' borra la propia ubicación; 'busqueda' termina la búsqueda. */
create function public.meet_stop(p_what text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  if p_what = 'ubicacion' then
    update private.meets set lat = null, lng = null, accuracy = null, shared_at = null, shared_until = null, sent_at = case when notice = 'comparte' then coalesce(sent_at, now()) else sent_at end where user_id = (select auth.uid());
  else
    update private.meets set seeking_at = null, seeking_until = null, sent_at = case when notice = 'busca' then coalesce(sent_at, now()) else sent_at end where user_id = (select auth.uid());
  end if;
  return public.meet_state();
end $$;
/** Avisos inmediatos. No llevan la ubicación: hay que abrir la app con una cuenta autorizada. */
create function public.push_claim_group() returns table (endpoint text, p256dh text, auth text, title text, body text, url text, tag text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.meets_clean();
  return query
  with due as (
    update private.meets g set sent_at = now()
    where g.sent_at is null and g.notice_at > now() - interval '20 minutes' and private.role_of(g.user_id) is not null
    returning g.user_id, g.notice
  )
  select s.endpoint, s.p256dh, s.auth, case when d.notice = 'busca' then m.display_name || ' los está buscando' else m.display_name || ' compartió dónde está' end,
    case when d.notice = 'busca' then 'Tocá para avisar dónde estás.' else 'Tocá para verlo en el mapa.' end, './#/grupo', 'grupo-' || d.notice || '-' || left(d.user_id::text, 8)
  from due d join public.members m on m.user_id = d.user_id join public.push_subscriptions s on s.user_id <> d.user_id and private.role_of(s.user_id) is not null;
end $$;

revoke all on function private.meets_clean(), private.push_now() from public, anon, authenticated;
revoke all on function public.my_photo(text), public.meet_state(), public.meet_share(double precision,double precision,double precision), public.meet_seek(), public.meet_stop(text), public.push_claim_group() from public, anon, authenticated;
grant execute on function public.my_photo(text), public.meet_state(), public.meet_share(double precision,double precision,double precision), public.meet_seek(), public.meet_stop(text) to authenticated;
grant execute on function public.push_claim_group() to service_role;
