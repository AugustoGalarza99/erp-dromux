-- Solo lectura. Esperado: 6 filas, todas con correcto = true.
select 'el pase de ARCA no se puede leer ni escribir directo' as control,
  (select c.relrowsecurity from pg_class c where c.oid = 'private.facturacion_accesos'::regclass)
  and not exists (select 1 from unnest(array['select', 'insert', 'update', 'delete']) p(a), unnest(array['anon', 'authenticated', 'service_role']) r(rol)
    where has_table_privilege(r.rol, 'private.facturacion_accesos', p.a)) as correcto
union all
select 'enviar, autorizar y usar el pase: solo el servidor',
  (select count(*) = 6 and bool_and(has_function_privilege('service_role', p.oid, 'execute')) and not bool_or(has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('facturacion_iniciar_envio', 'facturacion_registrar_respuesta', 'facturacion_para_enviar', 'facturacion_anotar_intento',
        'facturacion_tomar_acceso', 'facturacion_guardar_acceso'))
union all
select 'preguntar si se puede enviar: con sesión y sin acceso anónimo',
  (select count(*) = 1 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'facturacion_puede_enviar')
union all
select 'vender con factura exige la condición de IVA (ventas y pedidos)',
  (select count(*) = 2 from pg_trigger where tgname in ('ventas_exigir_condicion', 'ventas_pedidos_exigir_condicion') and tgenabled = 'O')
  and not has_function_privilege('authenticated', 'private.facturacion_exigir_condicion()', 'execute')
union all
select 'cada CAE es de un solo comprobante',
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'facturacion_comprobantes_cae_key' and indexdef like 'CREATE UNIQUE%')
union all
select 'solo tiene intentos anotados lo que se envió',
  not exists (select 1 from public.facturacion_comprobantes where estado in ('pendiente', 'descartado') and num_nonnulls(intento_en, intento_previo_en) > 0);
