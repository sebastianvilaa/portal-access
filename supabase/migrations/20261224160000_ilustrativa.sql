-- details.ilustrativa: imagen del barrio o la ciudad para un alojamiento sin fotos propias. Lleva título y crédito, y respeta el ámbito.
create or replace function private.ficha_check() returns trigger
language plpgsql set search_path = '' as $$
declare n jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end; d jsonb := coalesce(new.details, '{}'); txt text; k text; f text;
begin
  foreach k in array array['title','name','place','address','provider','description','instructions','contact','details'] loop
    if n->k is distinct from o->k then txt := concat_ws(' ', txt, n->>k); end if;
  end loop;
  if new.scope = 'family' and txt ~* '(£|€|\$|\m(usd|eur|gbp|chf|ars)\M)\s?\d|\d\s?(£|€|\$|\m(usd|eur|gbp|chf|ars|euros?|libras?|d[oó]lares|francos)\M)' then
    raise exception 'La ficha la ve toda la familia: los importes van solo en gastos'; end if;
  if txt ~* '\mpin\M\W{0,4}\d{3,}' or txt ~* '\mpin\M (de|para|es)\M[^.]{0,40}\d{3,}' then raise exception 'El PIN de la reserva no se guarda en la ficha'; end if;
  if d ? 'enlace' and d->>'enlace' !~ '^https://' then raise exception 'El enlace tiene que empezar con https'; end if;
  if d ? 'fotos' and jsonb_typeof(d->'fotos') <> 'array' then raise exception 'fotos tiene que ser una lista'; end if;
  if d ? 'ilustrativa' and (jsonb_typeof(d->'ilustrativa') <> 'object' or coalesce(d->'ilustrativa'->>'title', '') = '' or coalesce(d->'ilustrativa'->>'credit', '') = '') then
    raise exception 'La imagen ilustrativa lleva path, title y credit'; end if;
  for f in select x->>'path' from jsonb_array_elements(coalesce(d->'fotos', '[]')) x union all select d->>'foto' where d ? 'foto' union all select n->>'photo_path' where n->>'photo_path' is not null union all select d->'ilustrativa'->>'path' where d ? 'ilustrativa' loop
    if f is null or f !~ ('^media/' || new.scope || '/[A-Za-z0-9._-]+$') then raise exception 'La foto tiene que estar en media/%/', new.scope; end if;
  end loop;
  return new;
end $$;
