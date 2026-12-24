-- Cada cinco minutos, y solo si a algún tren le toca una consulta. Con el mismo nombre se actualiza la tarea que ya existe.
select cron.schedule('trip-rail', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/trenes',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{}'::jsonb)
  where exists (select 1 from private.rail_due())
$job$);
