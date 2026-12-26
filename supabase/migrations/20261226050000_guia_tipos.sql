-- La guía de cada destino usa la tabla guides con dos tipos más: 'dia' (una jornada) e 'idea' (una alternativa sin día asignado).
alter table public.guides drop constraint guides_kind_check,
  add constraint guides_kind_check check (kind in ('pais','frases','contacto','curiosidad','preparativo','dia','idea'));
