-- "name" dentro de la subconsulta de lugares se resolvía como el nombre del lugar, no el del archivo.
drop policy trip_read on storage.objects;
create policy trip_read on storage.objects for select to authenticated using (bucket_id='trip' and (
  (select private.is_admin())
  or (objects.name like 'media/%' and private.can_scope(split_part(objects.name,'/',2)))
  or (objects.name like 'docs/%' and exists (select 1 from public.documents d where d.path = objects.name))
  or (objects.name like 'photos/%' and (select private.is_member()) and (
       split_part(objects.name,'/',2) = (select auth.uid())::text
       or exists (select 1 from public.journal j where j.photo_path = objects.name)
       or exists (select 1 from public.places p where p.photo_path = objects.name)
       or exists (select 1 from public.documents d where d.path = objects.name)
       or exists (select 1 from public.expenses e where e.photo_path = objects.name)))));
-- La función del disparador que activa RLS no necesita ser invocable desde la API.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
