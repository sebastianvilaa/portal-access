-- Envío de recordatorios. Las claves se generan en el servidor y nunca salen de la base ni pasan por una persona.
create table private.push_config (
  id int primary key default 1 check (id = 1),
  cron_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid jsonb
);
insert into private.push_config default values;
revoke all on private.push_config from public, anon, authenticated;

create function private.role_of(u uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.members m where m.user_id = u and m.active
    and (m.access_from is null or m.access_from <= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
$$;
revoke all on function private.role_of(uuid) from public, anon, authenticated;

create function public.push_setup(p_secret text, p_vapid jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not exists (select 1 from private.push_config where cron_secret = p_secret) then return null; end if;
  update private.push_config set vapid = p_vapid where vapid is null and p_vapid is not null;
  select vapid into v from private.push_config;
  if v is not null then update public.settings set data = data || jsonb_build_object('vapid', v->>'publicKey') where data->>'vapid' is distinct from v->>'publicKey'; end if;
  return coalesce(v, '{}'::jsonb);
end $$;

-- Entrega cada recordatorio una sola vez y solo a quien hoy tiene permiso de verlo.
create function public.push_claim() returns table (endpoint text, p256dh text, auth text, title text, reminder uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with due as (
    update public.reminders r set sent_at = now()
    where r.sent_at is null and r.fires_at <= now() and r.fires_at > now() - interval '6 hours'
    returning r.id, r.title, r.scope, r.money
  )
  select s.endpoint, s.p256dh, s.auth, d.title, d.id
  from due d join public.push_subscriptions s on case
    when d.scope = 'solo' then private.role_of(s.user_id) = 'admin'
    when d.money then private.role_of(s.user_id) in ('admin','budget')
    else private.role_of(s.user_id) is not null end;
end $$;
create function public.push_drop(p_endpoint text) returns void
language sql security definer set search_path = '' as $$ delete from public.push_subscriptions where endpoint = p_endpoint $$;
revoke all on function public.push_setup(text,jsonb), public.push_claim(), public.push_drop(text) from public, anon, authenticated;
grant execute on function public.push_setup(text,jsonb), public.push_claim(), public.push_drop(text) to service_role;
