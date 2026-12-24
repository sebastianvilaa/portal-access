-- Portadas de Inicio: cities.editorial.portada = [{"path","title","credit","pos"}]. Se cargan con private.cargar.
-- Solo agrega un control: cada foto tiene que existir, ser del mismo ámbito que la ciudad y tener su crédito.
create function private.portada_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p jsonb := new.editorial->'portada'; x jsonb;
begin
  if p is null or jsonb_typeof(p) = 'null' or (tg_op = 'UPDATE' and p is not distinct from old.editorial->'portada' and new.scope = old.scope) then return new; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'portada tiene que ser una lista de fotos'; end if;
  if jsonb_array_length(p) > 6 then raise exception 'Cada ciudad admite hasta seis portadas'; end if;
  for x in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(x) <> 'object' or coalesce(x->>'path', '') !~ ('^media/' || new.scope || '/[A-Za-z0-9._-]+$') then raise exception 'La foto de portada tiene que estar en media/%/', new.scope; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'trip' and o.name = x->>'path') then raise exception 'No existe la foto %', x->>'path'; end if;
    if coalesce(trim(x->>'credit'), '') = '' then raise exception 'Falta el crédito de la foto %', x->>'path'; end if;
    if x ? 'pos' and coalesce(x->>'pos', '') !~ '^\d{1,3}% \d{1,3}%$' then raise exception 'pos se escribe como 50%% 40%%'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.portada_check() from public, anon, authenticated;
create trigger portada_check before insert or update on public.cities for each row execute function private.portada_check();
