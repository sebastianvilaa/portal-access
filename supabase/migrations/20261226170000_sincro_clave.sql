-- La lectura del documento maestro usa la misma conexión de Dropbox que el respaldo. Solo la función del servidor puede pedirla.
create function public.sincro_clave() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('app_key', app_key, 'refresh_token', refresh_token) from private.respaldo_config where id = 1 and refresh_token is not null
$$;
revoke all on function public.sincro_clave() from public, anon, authenticated;
grant execute on function public.sincro_clave() to service_role;
