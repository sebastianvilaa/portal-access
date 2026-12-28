-- Aviso al celular cuando llega la fecha de una compra. Usa el recordatorio que ya tiene cada pendiente (tasks.remind_at):
-- uno puesto a mano se respeta y, cuando pasa, sigue el automático. No depende de cómo se arman los demás avisos.

-- Días de aviso, a las 10 de Argentina: la fecha segura, o el principio y el final de una ventana estimada.
create function private.venta_dias(v jsonb) returns timestamptz[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg((d + time '10:00') at time zone 'America/Argentina/Buenos_Aires' order by d), '{}') from (
    select private.fecha_o_nada(v->>'desde') d union select private.fecha_o_nada(v->>'hasta')
    union select private.fecha_o_nada(v->>'hasta') - 30 where v->>'desde' is null) x where d is not null and v->>'estado' = 'cerrada'
$$;
create function private.venta_proximo(v jsonb) returns timestamptz
language sql stable set search_path = '' as $$ select min(x) from unnest(private.venta_dias(v)) x where x > now() $$;
-- Ya abierta o con fecha segura cumplida, lo afirma. Con una estimación solo invita a fijarse.
create function private.venta_titulo(p_titulo text, v jsonb) returns text
language sql stable set search_path = '' as $$
  select case when v->>'estado' = 'abierta' or (v->>'confirmada' = 'true' and h.d[1] <= now()) then 'Ya se puede ' || coalesce(v->>'accion', 'comprar') || ': ' || split_part(p_titulo, ': ', 1)
    when h.d[1] <= now() then 'Fijate si ya se puede ' || coalesce(v->>'accion', 'comprar') || ': ' || split_part(p_titulo, ': ', 1) else p_titulo end
  from (select private.venta_dias(v) d) h
$$;

-- Si cambia la venta, el aviso automático se vuelve a calcular. Si se abrió antes de lo previsto, avisa enseguida, pero nunca de noche.
create function private.venta_aviso() returns trigger
language plpgsql set search_path = '' as $$
declare h timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
begin
  if old.remind_at is null or old.remind_at <= now() or old.remind_at = any (private.venta_dias(old.venta)) then
    new.remind_at := case when old.venta->>'estado' = 'cerrada' and new.venta->>'estado' = 'abierta'
      then case when h::time >= '09:00' and h::time < '21:00' then now() else (h::date + case when h::time < '09:00' then 0 else 1 end + time '10:00') at time zone 'America/Argentina/Buenos_Aires' end
      else private.venta_proximo(new.venta) end;
    new.reminded_at := null;
  end if;
  return new;
end $$;
create trigger venta_aviso before update on public.tasks for each row when (new.venta is distinct from old.venta and new.state = 'abierta' and not new.on_site) execute function private.venta_aviso();

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    ('private.tareas_sync()', $a$  perform set_config('portal.tareas', '', true);$a$, $b$  update public.tasks t set remind_at = private.venta_proximo(t.venta), reminded_at = null, version = t.version + 1, updated_at = now()
  where t.state = 'abierta' and not t.on_site and t.venta is not null and (t.remind_at is null or t.remind_at < now() - interval '6 hours') and private.venta_proximo(t.venta) is not null;
  perform set_config('portal.tareas', '', true);$b$),
    ('public.push_claim()', $a$returning t.id, t.title || case$a$, $b$returning t.id, private.venta_titulo(t.title, t.venta) || case$b$)
  ) v(f, a, b) loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto a cambiar en %', r.f; end if;
    execute fixed;
  end loop;
end $$;
revoke all on function private.venta_dias(jsonb), private.venta_proximo(jsonb), private.venta_titulo(text,jsonb), private.venta_aviso() from public, anon, authenticated;
select private.tareas_sync();
