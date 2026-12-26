-- Lee el maestro cada media hora, siempre completo: no se fía de la fecha de modificación.
create function private.sincro_comprobar() returns text language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/sincro',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)), body := '{}'::jsonb, timeout_milliseconds := 60000)
    from private.sincro_config where id = 1 and activo and file_id is not null;
  return 'En unos segundos queda el resultado en private.sincro_ver()';
end $$;
revoke all on function private.sincro_comprobar() from public, anon, authenticated;
select cron.schedule('trip-sincro', '7,37 * * * *', 'select private.sincro_comprobar()');
select cron.schedule('trip-sincro-control', '20 * * * *', 'select private.sincro_control()');
