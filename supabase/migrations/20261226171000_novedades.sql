-- Una huella por tabla con lo que ve cada persona: la app la pide seguido y baja solo las tablas que cambiaron.
-- Corre con los permisos de quien pregunta. Sale del número de transacción de cada fila, así que también nota
-- lo que se escribe directo en la base, las bajas y los cambios de permisos. No depende de fechas.
create function public.novedades() returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare t text; h text; r jsonb := '{}';
begin
  foreach t in array array['settings','cities','lodgings','events','guides','documents','places','place_votes','missions','journal','reminders','members','expenses','budgets','tasks','flight_status'] loop
    execute format('select count(*) || ''.'' || coalesce(sum(hashtextextended(x.ctid::text || x.xmin::text, 0)::numeric), 0) from public.%I x', t) into h;
    r := r || jsonb_build_object(t, h);
  end loop;
  return r;
end $$;
revoke all on function public.novedades() from public, anon;
grant execute on function public.novedades() to authenticated;
