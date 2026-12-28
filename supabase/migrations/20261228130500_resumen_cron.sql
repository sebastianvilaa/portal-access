select cron.schedule('trip-resumen', '*/5 * * * *', 'select private.resumen_revisar()');
