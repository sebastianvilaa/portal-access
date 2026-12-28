-- «techo»: true en una alternativa que se disfruta igual con lluvia. El resumen de la noche anterior la sugiere si el pronóstico viene mal.
do $m$
declare f text := pg_get_functiondef('private.guia_check()'::regprocedure); n text;
begin
  n := replace(f, $a$'encaja','cambio','fotos','enlace','oculto']$a$, $b$'encaja','cambio','fotos','enlace','oculto','techo']$b$);
  if n = f then raise exception 'guia_check cambió: revisar esta migración'; end if;
  execute n;
end $m$;
