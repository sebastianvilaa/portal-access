-- Responde si quien llama administra. La usan las funciones que necesitan comprobarlo antes de actuar.
create function public.am_admin() returns boolean language sql stable set search_path = '' as $$ select private.is_admin() $$;
revoke all on function public.am_admin() from public, anon;
grant execute on function public.am_admin() to authenticated;
