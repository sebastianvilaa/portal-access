-- Cada diez minutos, y solo si a algún vuelo le toca una consulta.
select cron.schedule('trip-flights', '*/10 * * * *', $job$
  select net.http_post(
    url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/vuelos',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{}'::jsonb)
  where exists (select 1 from private.flight_due())
$job$);
