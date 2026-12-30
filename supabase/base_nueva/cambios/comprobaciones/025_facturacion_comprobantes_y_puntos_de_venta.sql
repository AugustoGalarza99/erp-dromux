-- Solo lectura. Esperado: 8 filas, todas con correcto = true.
select 'nadie escribe ni lee directo las tablas de Facturación' as control,
  (select count(*) = 5 and bool_and(c.relrowsecurity) from pg_class c where c.oid in ('public.facturacion_config'::regclass, 'public.facturacion_puntos_venta'::regclass,
    'public.facturacion_comprobantes'::regclass, 'public.facturacion_comprobantes_lineas'::regclass, 'private.facturacion_parametros'::regclass))
  and not exists (select 1 from unnest(array['public.facturacion_config', 'public.facturacion_puntos_venta', 'public.facturacion_comprobantes',
      'public.facturacion_comprobantes_lineas', 'private.facturacion_parametros']) t(n), unnest(array['select', 'insert', 'update', 'delete']) p(a),
    unnest(array['anon', 'authenticated', 'service_role']) r(rol) where has_table_privilege(r.rol, t.n, p.a)) as correcto
union all
select 'ningún usuario puede enviar ni autorizar: solo el servidor',
  (select count(*) = 2 and bool_and(has_function_privilege('service_role', p.oid, 'execute')) and not bool_or(has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('anon', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('facturacion_iniciar_envio', 'facturacion_registrar_respuesta'))
union all
select 'doce funciones para las pantallas, con sesión y sin acceso anónimo',
  (select count(*) = 12 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
      and bool_and(p.prosecdef) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'facturacion\_%'
      and p.proname not in ('facturacion_iniciar_envio', 'facturacion_registrar_respuesta'))
union all
select 'funciones internas cerradas',
  (select count(*) = 17 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'private'::regnamespace
      and (p.proname like 'facturacion\_%' or p.proname = 'ventas_liberar_sobrante'))
union all
select 'registrar una venta: una sola versión de cada función, con sesión',
  (select count(*) = 2 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('post_sale', 'post_sale_with_payment'))
union all
select 'un comprobante tiene CAE solo si está autorizado, y cada cargo sale de uno autorizado',
  not exists (select 1 from public.facturacion_comprobantes where (estado = 'autorizado') <> (cae is not null))
  and not exists (select 1 from public.ventas v where v.clase = 'cargo' and not exists (select 1 from public.facturacion_comprobantes c
    where c.empresa_id = v.empresa_id and c.cargo_id = v.id and c.estado = 'autorizado' and c.suma_a_cuenta = v.total + v.total_impuesto))
union all
select 'cada cliente: la cuenta sigue cerrando',
  not exists (select 1 from public.ventas_clientes c where (select d.deuda from private.ventas_deuda(c.empresa_id, c.id) d)
    <> (select coalesce(sum(m.debe - m.haber), 0) from private.ventas_movimientos_cuenta(c.empresa_id, c.id) m))
  and not exists (select 1 from public.empresas e cross join lateral private.ventas_saldos(e.id) s where s.pendiente < 0 or s.aplicado < 0)
union all
select 'permiso «gestionar» de Facturación disponible y dado al administrador',
  (select 'gestionar' = any (acciones) from public.ajustes_permisos_catalogo where recurso = 'facturacion')
  and not exists (select 1 from public.ajustes_roles r where r.codigo = 'administrador' and not exists (select 1 from public.ajustes_roles_permisos p
    where p.empresa_id = r.empresa_id and p.rol_id = r.id and p.recurso = 'facturacion' and p.accion = 'gestionar'));
