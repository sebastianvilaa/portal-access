-- Lista de valija. Una fila con dueño es personal y solo la ve esa persona, ni siquiera quien administra; sin dueño es de la familia.
create table public.valija (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.members(user_id) on delete cascade,
  texto text not null check (char_length(btrim(texto)) between 1 and 120), nota text check (char_length(nota) <= 200),
  grupo text not null default 'Agregado' check (char_length(grupo) between 1 and 40), orden int not null default 1000,
  hecho boolean not null default false, hecho_en timestamptz,
  lleva uuid references public.members(user_id) on delete set null, -- quién lo lleva; solo en lo compartido
  rearmar boolean not null default true, rearmado date,             -- volver a guardarlo en cada cambio de ciudad, y para qué salida ya se guardó
  al_salir text,                                                    -- solo interesa al dejar esa ciudad
  clave text, created_at timestamptz not null default now(),
  check (user_id is null or lleva is null)
);
create index valija_user on public.valija(user_id); create index valija_lleva on public.valija(lleva);
create unique index valija_clave on public.valija((coalesce(user_id, '00000000-0000-0000-0000-000000000000')), clave) where clave is not null;
alter table public.valija enable row level security;
revoke all on public.valija from public, anon, authenticated;
grant select, insert, delete on public.valija to authenticated;
grant update (texto, nota, grupo, orden, hecho, hecho_en, lleva, rearmar, rearmado) on public.valija to authenticated; -- el dueño no se cambia: lo personal no puede terminar compartido
create policy read on public.valija for select to authenticated using ((select private.is_member()) and (user_id is null or user_id = (select auth.uid())));
create policy ins on public.valija for insert to authenticated with check ((select private.is_member()) and (user_id is null or user_id = (select auth.uid())));
create policy upd on public.valija for update to authenticated using ((select private.is_member()) and (user_id is null or user_id = (select auth.uid()))) with check ((select private.is_member()) and (user_id is null or user_id = (select auth.uid())));
create policy del on public.valija for delete to authenticated using ((select private.is_member()) and (user_id is null or user_id = (select auth.uid())));

-- Un tilde hecho sin conexión puede llegar tarde: gana el último que se tocó, no el último que se envió.
create function private.valija_marca() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.hecho is distinct from old.hecho or new.hecho_en is distinct from old.hecho_en then
    new.hecho_en := least(coalesce(new.hecho_en, now()), now());
    if new.hecho_en < old.hecho_en then new.hecho := old.hecho; new.hecho_en := old.hecho_en; end if;
    if new.hecho and new.user_id is null and new.lleva is null then new.lleva := auth.uid(); end if; -- quien lo resuelve lo lleva, salvo que se diga otra cosa
  end if;
  return new;
end $$;
create trigger valija_marca before update on public.valija for each row execute function private.valija_marca();

-- La lista de arranque se carga aparte, como el resto de los datos. para: 'cada uno', 'familia' o 'admin'.
create table private.valija_base (
  clave text primary key, para text not null check (para in ('cada uno','familia','admin')), texto text not null, nota text,
  grupo text not null, orden int not null, rearmar boolean not null default false, al_salir text
);
revoke all on private.valija_base from public, anon, authenticated;
create function private.valija_sembrar(p_user uuid) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.valija(user_id, clave, texto, nota, grupo, orden, rearmar, al_salir)
  select p_user, b.clave, b.texto, b.nota, b.grupo, b.orden, b.rearmar, b.al_salir from private.valija_base b
  where case when p_user is null then b.para = 'familia' else b.para = 'cada uno' or b.para = 'admin' and exists (select 1 from public.members m where m.user_id = p_user and m.role = 'admin') end
  on conflict do nothing;
  get diagnostics n = row_count; return n;
end $$;
create function private.valija_nueva() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform private.valija_sembrar(new.user_id); return null; end $$;
create trigger valija_nueva after insert on public.members for each row execute function private.valija_nueva();

/** Texto del aviso para una persona: solo cantidades, nunca qué falta. Sin filas: a esa persona no hace falta avisarle. */
create function private.valija_aviso(p_user uuid, p_clave text) returns table (titulo text, texto text) language sql stable security definer set search_path = '' as $$
  with n as (select count(*) filter (where v.user_id is not null) mias, count(*) filter (where v.user_id is null) fam from public.valija v where not v.hecho and v.al_salir is null and (v.user_id is null or v.user_id = p_user)),
  t as (select n.*, case mias when 1 then 'te falta 1 cosa' else 'te faltan ' || mias || ' cosas' end yo, case fam when 1 then 'falta 1 cosa de la familia' else 'faltan ' || fam || ' cosas de la familia' end todos from n)
  select case when p_clave = 'valija:vispera' then 'Mañana salimos: ' else 'La valija, con tiempo: ' end || case when mias > 0 then yo when fam > 0 then todos else 'está todo guardado' end,
    case when mias = 0 and fam = 0 then 'Una última mirada antes de cerrarla.' else case when mias > 0 and fam > 0 then upper(left(todos, 1)) || substr(todos, 2) || '. ' else '' end || case when p_clave = 'valija:vispera' then 'Tocá para ver cuáles.' else 'Todavía hay días para comprar lo que falte.' end end
  from t where p_clave = 'valija:vispera' or mias + fam > 0
$$;
revoke all on function private.valija_marca(), private.valija_sembrar(uuid), private.valija_nueva(), private.valija_aviso(uuid, text) from public, anon, authenticated;

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    ('public.push_claim()', $a$ not r.en_resumen and$a$, $b$ not r.en_resumen and coalesce(r.clave, '') !~ '^valija:' and$b$),
    ('public.push_claim_event()', $a$    else private.role_of(s.user_id) is not null end;$a$, $b$    else private.role_of(s.user_id) is not null end;
  -- Los de la valija llevan la cuenta de cada persona y abren la lista.
  return query
  with v as (
    update public.reminders r set sent_at = now() where r.sent_at is null and r.clave ~ '^valija:' and r.fires_at <= now() and r.fires_at > now() - interval '6 hours' returning r.clave
  )
  select s.endpoint, s.p256dh, s.auth, a.titulo, a.texto, './#/mas/valija', 'valija', 21600
  from v cross join public.push_subscriptions s cross join lateral private.valija_aviso(s.user_id, v.clave) a where private.role_of(s.user_id) is not null;$b$),
    ('public.novedades()', $a$'vistos']$a$, $b$'vistos','valija']$b$),
    -- El respaldo lo guarda quien administra: las listas personales no salen de la base.
    ('public.respaldo_datos()', $a$from %I.%I x', t.s, t.r) into filas$a$, $b$from %I.%I x' || case when t.r = 'valija' then ' where x.user_id is null' else '' end, t.s, t.r) into filas$b$)
  ) v(f, a, b) loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto a cambiar en %', r.f; end if;
    execute fixed;
  end loop;
end $$;
