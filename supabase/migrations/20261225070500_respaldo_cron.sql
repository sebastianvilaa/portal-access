-- Mira cada diez minutos si toca respaldar; casi siempre no hace nada. El control diario avisa si dejó de hacerse.
select cron.schedule('trip-respaldo', '*/10 * * * *', $job$
  select net.http_post(
    url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/respaldo',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{}'::jsonb, timeout_milliseconds := 150000)
  where private.respaldo_toca()
$job$);
select cron.schedule('trip-respaldo-control', '23 14 * * *', 'select private.respaldo_control()');
