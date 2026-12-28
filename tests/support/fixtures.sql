-- Datos ficticios: ninguna ciudad, fecha ni reserva corresponde a un viaje real.
insert into auth.users(id,email) values
 ('00000000-0000-4000-8000-000000000001','admin@example.test'),('00000000-0000-4000-8000-000000000002','budget@example.test'),
 ('00000000-0000-4000-8000-000000000003','family@example.test'),('00000000-0000-4000-8000-000000000004','later@example.test'),
 ('00000000-0000-4000-8000-000000000005','outsider@example.test');
insert into members(user_id,display_name,initials,role,active,access_from) values
 ('00000000-0000-4000-8000-000000000001','Admin','AD','admin',true,null),
 ('00000000-0000-4000-8000-000000000002','Bea','BE','budget',true,null),
 ('00000000-0000-4000-8000-000000000003','Fede','FE','family',true,null),
 ('00000000-0000-4000-8000-000000000004','Lara','LA','family',true,'2999-01-01');
update settings set data = '{"brand":["DEMO","2040."],"tagline":"THE TEST EDITION","start":"2040-03-01","home_tz":"America/Argentina/Buenos_Aires","flags":{"explorar":true,"mapa":true,"juegos":true,"bitacora":true,"herramientas":true,"presupuesto":true}}';
insert into cities(id,scope,position,name,short,country,country_code,tz,lat,lng,arrives,departs,editorial) values
 ('uno','family',1,'Ciudad Uno','UNO','País A','AA','Europe/London',10,10,'2040-03-02','2040-03-05','{"why":"Texto de prueba.","history":"Historia de prueba.","food":"Comida de prueba."}'),
 ('dos','family',2,'Ciudad Dos','DOS','País B','BB','Europe/Madrid',11,11,'2040-03-05','2040-03-08','{}'),
 ('tres','solo',3,'Ciudad Tres','TRE','País C','CC','Europe/Zurich',12,12,'2040-03-08','2040-03-10','{}');
insert into lodgings(id,city_id,scope,name,address,maps_query,checkin_date,checkin_time,checkout_date,checkout_time,sync_state) values
 ('10000000-0000-4000-8000-000000000001','uno','family','Casa Prueba','Calle Falsa 123','Calle Falsa 123','2040-03-02','15:00','2040-03-05','11:00','conciliado'),
 ('10000000-0000-4000-8000-000000000002','tres','solo','Hotel Solo','Calle 9','Calle 9','2040-03-08','15:00','2040-03-10','11:00','conciliado');
insert into events(id,scope,city_id,kind,title,status,day,starts,part,tz,end_day,ends,end_tz,place,maps_query,provider,previous,details,source,sync_state) values
 ('20000000-0000-4000-8000-000000000001','family','uno','vuelo','Vuelo de prueba','confirmado','2040-03-02','09:00',null,'America/Argentina/Buenos_Aires','2040-03-02','18:00','Europe/London','Aeropuerto','Aeropuerto','Aerolínea','{"starts":"09:30","ends":"18:20","source":"Aviso de prueba"}','{"asientos":"1A–1D"}','Prueba','conciliado'),
 ('20000000-0000-4000-8000-000000000002','family','uno','tour','Paseo guiado','confirmado','2040-03-03','10:30',null,'Europe/London',null,null,null,'Plaza Central','Plaza Central','Guías',null,'{}','Prueba','conciliado'),
 ('20000000-0000-4000-8000-000000000003','family','uno','libre','Tiempo libre','libre','2040-03-03',null,'Tarde','Europe/London',null,null,null,null,null,null,null,'{}','Prueba','conciliado'),
 ('20000000-0000-4000-8000-000000000004','solo','tres','actividad','Caminata sola','planificado','2040-03-09','10:00',null,'Europe/Zurich',null,null,null,'Monte','Monte',null,null,'{}','Prueba','conciliado');
insert into documents(id,scope,city_id,event_id,kind,passenger,title,path,sha256,has_prices) values
 ('30000000-0000-4000-8000-000000000001','family','uno','20000000-0000-4000-8000-000000000001','pasaje','Fede','Pasaje sin importe','docs/a.pdf',repeat('a',64),false),
 ('30000000-0000-4000-8000-000000000002','family','uno',null,'recibo',null,'Recibo con importe','docs/b.pdf',repeat('b',64),true),
 ('30000000-0000-4000-8000-000000000003','solo','tres',null,'pasaje','Admin','Pasaje solo','docs/c.pdf',repeat('c',64),false);
insert into storage.objects(bucket_id,name) values ('trip','docs/a.pdf'),('trip','docs/b.pdf'),('trip','docs/c.pdf'),
 ('trip','media/family/x.jpg'),('trip','media/solo/y.jpg');
insert into expenses(id,scope,city_id,category,concept,status,amount,currency,paid_on) values
 ('40000000-0000-4000-8000-000000000001','family','uno','Transporte','Tren','pagado',100,'EUR','2039-12-01'),
 ('40000000-0000-4000-8000-000000000002','family','uno','Alojamiento','Casa','pendiente',500,'GBP',null),
 ('40000000-0000-4000-8000-000000000003','solo','tres','Transporte','Pase','pagado',52,'CHF','2039-12-02');
insert into budgets values ('family',5000,'USD',null),('solo',900,'USD',null);
insert into places(id,city_id,category,name,note,lat,lng,created_by) values
 ('50000000-0000-4000-8000-000000000001','uno','Pub','El Pub','Por la música',10.001,10.001,'00000000-0000-4000-8000-000000000001');
insert into places(id,scope,city_id,category,name,created_by) values
 ('50000000-0000-4000-8000-000000000002','solo','tres','Mirador','Mirador Solo','00000000-0000-4000-8000-000000000001');
insert into missions(id,city_id,position,title,hint,secret) values ('m1',null,1,'Foto con un bus',null,false),('m2','uno',2,'Misión secreta','Shh',true);
insert into guides(id,kind,position,title,body) values
 ('p1','pais',1,'País A','{"Moneda":"Moneda A (EUR)","Enchufes":"Tipo G"}'),
 ('f1','frases',1,'Inglés','{"grupos":[{"t":"Restaurante","f":[["La cuenta, por favor","The bill, please"]]}]}'),
 ('q1','preparativo',150,'Revisar documentos','{"dias":150}'),('k1','curiosidad',1,'Dato','{"texto":"Un dato de prueba."}');
insert into reminders(id,scope,money,title,fires_at) values ('60000000-0000-4000-8000-000000000001','family',false,'Check-in','2039-01-01'),
 ('60000000-0000-4000-8000-000000000002','family',true,'Cobro casa','2039-01-01'),('60000000-0000-4000-8000-000000000003','solo',false,'Cosa sola','2039-01-01');
insert into portal_content values ('00','Inicio','[]'),('01','Ciudad Uno','[{"title":"Día 1","detail":"Detalle"}]');

update lodgings set details = '{"unidad":"Departamento de prueba","resumen":"Un departamento luminoso cerca de la plaza.","dormitorios":"3","camas":"3 matrimoniales","banos":"2","servicios":["Cocina","Wi-Fi","Ascensor"],"condiciones":["No se fuma","Silencio desde las 22:00"],"zona":"A cinco minutos de la estación.","enlace":"https://www.booking.com/hotel/x.html","lat":51.5,"lng":-0.1,"pendientes":["Confirmar el piso"],"por_completar":["Metros exactos"],"recomendaciones":["Llevar adaptador de enchufe."],"fotos":[{"path":"media/family/casa-1.jpg","title":"Living","credit":"Alguien"},{"path":"media/family/casa-2.jpg","title":"Cocina"}]}', instructions = 'El código llega el día anterior.', contact = 'Recepción: +44 20 0000 0000' where id = '10000000-0000-4000-8000-000000000001';
update lodgings set details = '{"resumen":"Refugio privado.","fotos":[{"path":"media/solo/refugio.jpg"}]}' where id = '10000000-0000-4000-8000-000000000002';
update events set description = 'Una caminata por el casco antiguo.', details = '{"duracion":"2 h 30 min","idioma":"Español","participantes":"4 personas","anticipacion_min":15,"anticipacion_de":"Civitatis","encuentro":"El guía lleva un paraguas blanco.","contacto":"Guías: +44 20 1111 1111","practica":["Llevar calzado cómodo"],"enlace":"https://www.civitatis.com/es/x/","lat":51.5,"lng":-0.1,"fotos":[{"path":"media/family/tour-1.jpg","title":"La plaza","credit":"Otra persona"}]}' where id = '20000000-0000-4000-8000-000000000002';
insert into storage.objects(bucket_id,name) values ('trip','media/family/casa-1.jpg'),('trip','media/family/casa-2.jpg'),('trip','media/solo/refugio.jpg'),('trip','media/family/tour-1.jpg'),('trip','docs/d.pdf');
insert into documents(id,scope,city_id,lodging_id,kind,title,path,sha256,has_prices) values ('30000000-0000-4000-8000-000000000009','family','uno','10000000-0000-4000-8000-000000000001','reserva','Comprobante de Casa','docs/d.pdf',repeat('9',64),false);
update events set details = details || '{"indicaciones":{"viaje":[{"pasos":["Seguir los carteles de conexiones."]}],"llegada":[{"alojamiento":"10000000-0000-4000-8000-000000000001","titulo":"En tranvía","resumen":"45 min, sin combinaciones","pasos":[{"titulo":"Tranvía 9 hacia el Puerto","texto":"Sale frente a la terminal."},"Bajar en Plaza Central, la quinta parada."],"pago":"Tarjeta sin contacto, una por persona.","ojo":"Hay que apoyarla también al bajar."},{"alojamiento":"10000000-0000-4000-8000-000000000001","titulo":"En taxi","resumen":"30 min, puerta a puerta"},{"alojamiento":"10000000-0000-4000-8000-000000000009","titulo":"Otra casa","resumen":"No corresponde"}],"verificado":"2040-01-02"}}' where id = '20000000-0000-4000-8000-000000000001';
update lodgings set version = 1, sync_state = 'conciliado'; update events set version = 1, sync_state = 'conciliado';

-- Guía: un día armado, dos alternativas familiares y una individual.
insert into storage.objects(bucket_id,name) values ('trip','media/family/idea-1.jpg'),('trip','media/family/dia-1.jpg');
insert into guides(id,scope,kind,position,title,body) values
 ('idea-uno','family','idea',1,'Torre del Reloj','{"ciudad":"uno","resumen":"La mejor vista de la ciudad.","especial":"Se sube por una escalera de caracol.","ver":["La maquinaria del reloj","El mirador"],"duracion":"Alrededor de 1 h","lugar":"Torre del Reloj, Plaza Central","lat":51.5,"lng":-0.1,"precio":"€12 por adulto","verificado":"2040-01-02","encaja":"El domingo a la tarde, si el tour termina temprano.","cambio":"libre","fotos":[{"path":"media/family/idea-1.jpg","title":"La torre","credit":"Tercera persona · CC0"}],"enlace":"https://example.test/torre"}'),
 ('idea-dos','family','idea',2,'Isla del Faro','{"ciudad":"uno","resumen":"Una excursión en barco.","encaja":"Ocupa el lunes entero.","cambio":"reemplaza"}'),
 ('idea-tres','solo','idea',1,'Glaciar secreto','{"ciudad":"tres","resumen":"Solo para una persona.","encaja":"Con buen clima.","cambio":"libre"}'),
 ('dia-uno-03','family','dia',1,'El casco antiguo','{"ciudad":"uno","dia":"2040-03-03","resumen":"Mañana con guía y tarde de mercado.","estado":"propuesta","foto":{"path":"media/family/dia-1.jpg","title":"Los techos","credit":"Cuarta persona · CC0"},"recorrido":["Plaza Central","Mercado Viejo"],"bloques":[{"momento":"manana","titulo":"Con guía","lugares":[{"evento":"20000000-0000-4000-8000-000000000002"}],"cerca":[{"nombre":"Pasaje de los Libros","texto":"Librerías de usados.","ver":["El techo de vidrio"],"lugar":"Pasaje de los Libros"}]},{"momento":"tarde","titulo":"Mercado","nota":"Sin apuro.","lugares":[{"nombre":"Mercado Viejo","texto":"Puestos de comida.","ver":["Los quesos"],"estado":"opcional"},{"nombre":"Descanso","texto":"Una pausa."}],"opciones":[{"idea":"idea-uno"}],"consejos":[{"tipo":"comer","texto":"Probar el pan de la casa."}],"practico":["Cierra a la tarde."]}]}');

insert into guides(id,scope,kind,position,title,body) values
 ('comer-uno-pasta','family','comer',1,'Trattoria Prueba','{"ciudad":"uno","momento":"comer","antojo":"Pastas","resumen":"Pasta fresca hecha en el día.","pedir":["Los ravioles de la casa"],"cerca":"A cinco minutos de Casa.","lugar":"Calle Uno 1","precio":"€10 a €20 por persona","puntaje":4.7,"resenas":13872,"verificado":"2040-01-02","reserva":"Conviene reservar.","dias":["2040-03-03"],"enlace":"https://example.test/pasta"}'),
 ('comer-uno-bar','family','comer',2,'Bar Escondido','{"ciudad":"uno","momento":"tomar","antojo":"Tragos","resumen":"Se entra por una biblioteca.","lugar":"Calle Dos 2","verificado":"2040-01-03"}'),
 ('comer-tres','solo','comer',1,'Refugio de Montaña','{"ciudad":"tres","momento":"comer","antojo":"Comida típica","resumen":"Un plato caliente.","lugar":"Sendero 3","verificado":"2040-01-03"}');

-- Destacados: con ficha propia y citando una actividad.
insert into guides(id,scope,kind,position,title,body) values
 ('destacado-uno-puente','family','destacado',1,'Puente Viejo','{"ciudad":"uno","resumen":"El puente que dio origen a la ciudad.","especial":"Lo levantaron los pescadores para cruzar sin barca.","ver":["El arco del medio"],"lugar":"Puente Viejo","lat":51.5,"lng":-0.1,"fotos":[{"path":"media/family/dia-1.jpg","title":"El puente","credit":"Quinta persona · CC0"}]}'),
 ('destacado-uno-paseo','family','destacado',3,'Casco antiguo','{"ciudad":"uno","evento":"20000000-0000-4000-8000-000000000002","resumen":"Las calles más viejas."}'),
 ('destacado-tres','solo','destacado',1,'Lago Reservado','{"ciudad":"tres","resumen":"Un lago para una persona.","especial":"Se llega a pie."}');

-- Algo salió mal: contactos por país y por empresa, y lo mismo del tramo individual.
update guides set body = body || '{"cc":"AA","Emergencias":"999 o 112"}' where id = 'p1';
insert into guides(id,scope,kind,position,title,body,source,checked_on) values
 ('p3','solo','pais',3,'País C','{"cc":"CC","Emergencias":"112 general, 117 policía, 144 ambulancia"}',null,null),
 ('contacto-aa','family','contacto',1,'País A','{"cc":"AA","consulado":{"nombre":"Consulado de Prueba","tel":"+44 20 0000 0001","guardia":"+44 7000 000002","direccion":"Calle Consular 1"},"policia":[{"nombre":"Policía, si no es urgente","tel":"101"}],"medico":[{"nombre":"Consejo médico","tel":"111"}]}','https://example.test/consulado','2040-01-02'),
 ('contacto-cc','solo','contacto',2,'País C','{"cc":"CC","consulado":{"nombre":"Consulado Reservado","tel":"+41 00 000 00 03"}}',null,null),
 ('contacto-aerolinea','family','contacto',10,'Aerolínea','{"empresa":"Aerolínea","tel":[{"nombre":"Atención","tel":"+34 900 000 004","nota":"Las 24 horas"}],"perdido":"Cobra un cargo por pasarte al próximo vuelo.","valija":"Se sigue con el número de reclamo."}','https://example.test/aerolinea','2040-01-02');

-- Valija: la base se copia a cada persona; lo de administración, solo a quien administra.
insert into private.valija_base(clave,para,texto,nota,grupo,orden,rearmar,al_salir) values
 ('pasaporte','cada uno','Pasaporte',null,'A mano',10,true,null),('remedios','cada uno','Remedios propios','En el equipaje de mano','A mano',20,true,null),('campera','cada uno','Campera impermeable',null,'Ropa',30,false,null),
 ('adaptadores','familia','Adaptadores tipo G','Uno por persona','Para compartir',10,true,null),('botiquin','familia','Botiquín',null,'Para compartir',20,false,null),
 ('mochila','admin','Mochila de prueba sola',null,'Para seguir solo',50,false,null),('candado','admin','Candado de prueba',null,'Al salir de Dos',60,true,'dos');
select private.valija_sembrar(null); select private.valija_sembrar(user_id) from members;
insert into reminders(id,scope,title,fires_at,clave) values ('60000000-0000-4000-8000-000000000011','family','La valija, con tiempo','2040-02-23 13:00Z','valija:semana'),('60000000-0000-4000-8000-000000000012','family','Mañana salimos: revisá la valija','2040-02-29 13:00Z','valija:vispera');
update cities set editorial = editorial || '{"clima":{"min":9,"max":19}}' where id = 'uno'; update cities set editorial = editorial || '{"clima":{"min":6,"max":17}}' where id = 'tres';
