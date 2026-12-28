-- Cuánto pesa cada archivo del viaje, para decir en MB cuánto hay descargado y cuánto falta.
-- Corre con los permisos de quien pregunta: la política trip_read decide qué archivos ve cada persona.
create function public.pesos() returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_object_agg(o.name, (o.metadata->>'size')::bigint), '{}') from storage.objects o where o.bucket_id = 'trip' and o.metadata->>'size' is not null
$$;
revoke all on function public.pesos() from public, anon;
grant execute on function public.pesos() to authenticated;
