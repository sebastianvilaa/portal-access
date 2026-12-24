-- Repaso diario: cierra lo que quedó de una actividad que ya no está. Los demás cambios se reflejan al instante.
select cron.schedule('trip-tareas', '17 6 * * *', 'select private.tareas_sync()');
