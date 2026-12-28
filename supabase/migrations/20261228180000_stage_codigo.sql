-- Dos versiones de una presentación pueden compartir el mismo código impreso: arranca la que esté abierta y esperando.
-- La versión nueva guarda en data.codigo el id de la presentación dueña del código.
create or replace function public.stage_signal(p_key text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.stage s set started_at = coalesce(s.started_at, now()) from private.stage_keys k
    where k.stage_id in (s.id, s.data->>'codigo') and k.hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and s.armed_until > now();
  return found;
end $$;
