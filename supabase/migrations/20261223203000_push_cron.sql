-- Revisa los recordatorios cada cinco minutos. El secreto se lee en cada corrida y no queda escrito en la tarea.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
select cron.schedule('trip-push', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://arbzbofcidjbadjoyrfp.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    body := '{}'::jsonb)
$job$);
