-- El control se hace cargo solo de casi todo: a quien administra le llega un aviso nada más que cuando tiene que decidir algo.
-- Decide si los dos lados cambiaron distinto (a las tres horas) o si un dato del maestro sigue sin estar en la app dos días después.
-- Lo que solo falta anotar en el maestro no afecta a la app, así que nunca avisa.
create function private.sincro_decide_desde(d private.sincro_diferencias) returns timestamptz language sql immutable set search_path = '' as $$
  select case when not d.firme or d.estado <> 'abierta' or d.tipo in ('falta en el maestro', 'cambio desde la app') or d.origen = 'app' then null
    when d.origen = 'conflicto' then d.detectada + interval '3 hours' else d.detectada + interval '48 hours' end
$$;
revoke all on function private.sincro_decide_desde(private.sincro_diferencias) from public, anon, authenticated;

create or replace function private.sincro_ver() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ultima_comprobacion', c.ultimo_ok, 'ultimo_intento', c.ultimo_intento, 'coinciden_desde', c.coinciden_desde, 'error', c.error, 'error_desde', c.error_desde, 'activo', c.activo, 'conectado', c.file_id is not null,
    'diferencias', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(d) - array['clave','huella','estado','cerrada','cierre']) || jsonb_build_object('para_vos', coalesce(private.sincro_decide_desde(d) <= now(), false)) order by d.firme desc, d.detectada, d.id), '[]') from private.sincro_diferencias d where d.estado = 'abierta'))
  from private.sincro_config c where c.id = 1
$$;

-- Un aviso, como mucho uno por día y de día en Argentina. El número es el mismo que muestra la pantalla.
create or replace function private.sincro_control() returns void language plpgsql security definer set search_path = '' as $$
declare c private.sincro_config; n int; nuevo boolean; uno text; hora int := extract(hour from now() at time zone 'America/Argentina/Buenos_Aires');
begin
  select * into c from private.sincro_config where id = 1 for update;
  if not c.activo or c.file_id is null or c.ultimo_intento is null or hora not between 9 and 21 or c.avisado_en > now() - interval '20 hours' then return; end if;
  select count(*), coalesce(bool_or(private.sincro_decide_desde(d) > coalesce(c.avisado_en, '-infinity')), false), min(d.titulo) into n, nuevo, uno from private.sincro_diferencias d where private.sincro_decide_desde(d) <= now();
  if coalesce(c.ultimo_ok, c.error_desde, c.ultimo_intento) < now() - interval '1 day' then
    insert into public.reminders(scope, title, body, fires_at) values ('solo', 'No se puede comparar el maestro con la app', 'Hace más de un día que no lo logra. Tocá para ver qué pasó.', now());
  elsif n > 0 and nuevo then
    insert into public.reminders(scope, title, body, fires_at) values ('solo', case when n = 1 then 'Para decidir: ' || left(uno, 80) else 'Para decidir: ' || n || ' datos del viaje' end,
      'El maestro y la app dicen cosas distintas y hace falta que elijas. Tocá para verlo.', now());
  else return; end if;
  update private.sincro_config set avisado_en = now() where id = 1;
end $$;
