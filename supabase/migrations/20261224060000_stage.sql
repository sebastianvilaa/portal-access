-- Presentaciones a pantalla completa. Solo las lee quien administra. El código impreso no da acceso a nada:
-- únicamente avisa "empezá" a una pantalla que ya está abierta y esperando.
create table public.stage (id text primary key, data jsonb not null default '{}', armed_until timestamptz, started_at timestamptz);
alter table public.stage enable row level security;
revoke all on public.stage from public, anon, authenticated;
grant select on public.stage to authenticated;
create policy stage_read on public.stage for select to authenticated using ((select private.is_admin()));
create table private.stage_keys (hash text primary key, stage_id text not null references public.stage(id));
revoke all on private.stage_keys from public, anon, authenticated, service_role;

create function public.stage_arm(p_id text, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'No autorizado' using errcode = '42501'; end if;
  update public.stage set armed_until = case when p_on then now() + interval '3 hours' end, started_at = null where id = p_id;
end $$;
-- La única función abierta sin cuenta. Responde lo mismo ante un código inventado que ante una pantalla que no está esperando.
create function public.stage_signal(p_key text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stage s set started_at = coalesce(s.started_at, now()) from private.stage_keys k
    where k.stage_id = s.id and k.hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and s.armed_until > now();
  return found;
end $$;
revoke all on function public.stage_arm(text, boolean), public.stage_signal(text) from public, anon, authenticated;
grant execute on function public.stage_arm(text, boolean) to authenticated;
grant execute on function public.stage_signal(text) to anon, authenticated;

-- La música de una presentación se guarda como archivo privado, igual que las fotos.
update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'audio/mpeg') where id = 'trip' and not ('audio/mpeg' = any (allowed_mime_types));
