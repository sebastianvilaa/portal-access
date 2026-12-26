-- Lo reservado es la sección Presupuesto, no los importes impresos en un comprobante. Cada documento lo ve quien
-- ve su tramo: los familiares, toda la familia; los individuales, solo quien administra. has_prices queda como dato
-- y ya no decide permisos. Las copias sin importes se conservan, pero la familia ve una sola vez el original.
alter policy read on public.documents using (
  (select private.is_admin()) or (private.can_scope(scope) and source is distinct from 'Copia sin importes'));

-- Un gasto puede anotarse sin importe cuando todavía no se sabe: la app avisa que falta y no lo cuenta como cero.
alter table public.expenses alter column amount drop not null;
comment on column public.expenses.amount is 'Importe y moneda originales, siempre. Sin dato: null, nunca 0. El débito real en USD va en usd_charged y manda sobre la conversión; la app calcula sola el estimado, que no se guarda.';
comment on column public.documents.has_prices is 'Informativo. No decide quién ve el documento: eso lo hace scope.';

-- Los pagos familiares pendientes también los ve quien accede al presupuesto familiar.
alter policy read on public.tasks using (
  (select private.is_admin())
  or (money and key like 'gasto:%' and private.can_money(scope))
  or (shared and private.can_scope(scope) and (not money or private.can_money(scope))));

do $$ declare r record; src text; fixed text;
begin
  for r in select * from (values
    ('private.content_run(jsonb,boolean,text)', $a$if d->>'has_prices' = 'false' and coalesce((old->>'has_prices')::boolean, true) and not coalesce((op->>'sin_importes_verificado')::boolean, false) then raise exception 'Para marcar un documento sin importes hay que confirmar sin_importes_verificado'; end if;$a$, ''),
    ('private.reemplazar_documento(uuid,text,text,text,boolean)', $a$if not d.has_prices and p_sin_importes is null then raise exception 'El archivo actual lo ve toda la familia porque no tiene importes. Revisá el nuevo e indicá p_sin_importes: true si tampoco tiene, false si tiene'; end if;$a$, ''),
    ('private.tareas_origen()', $a$where x.status in ('pendiente','estimado') and not x.alternative$a$, $a$where x.status in ('pendiente','estimado') and not x.alternative and x.amount is not null$a$),
    ('public.push_claim()', $a$returning t.id, t.title, t.scope, t.money, t.shared$a$, $a$returning t.id, t.title, t.scope, t.money, t.shared or (t.money and t.key like 'gasto:%')$a$)
  ) v(f, a, b) loop
    src := pg_get_functiondef(r.f::regprocedure); fixed := replace(src, r.a, r.b);
    if fixed = src then raise exception 'No se encontró el texto a cambiar en %', r.f; end if;
    execute fixed;
  end loop;
end $$;
