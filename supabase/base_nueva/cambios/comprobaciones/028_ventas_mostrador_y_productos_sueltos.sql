-- Solo lectura. Esperado: 8 filas, todas con correcto = true.
select 'vender en el mostrador pide sesión y no tiene acceso anónimo' as control,
  has_function_privilege('authenticated', 'public.ventas_vender_mostrador(uuid, jsonb, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.ventas_vender_mostrador(uuid, jsonb, uuid)', 'execute')
  and (select prosecdef from pg_proc where oid = 'public.ventas_vender_mostrador(uuid, jsonb, uuid)'::regprocedure) as correcto
union all
select 'seis funciones internas cerradas',
  (select count(*) = 6 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname in ('ventas_vender', 'ventas_cliente_mostrador', 'ventas_mostrador_protegido', 'ventas_contacto', 'ventas_producto_suelto', 'facturacion_receptor'))
union all
select 'permiso para productos sin cargar, dado al administrador',
  exists (select 1 from public.ajustes_permisos_catalogo where recurso = 'ventas_productos_sueltos')
  and not exists (select 1 from public.ajustes_roles r where r.codigo = 'administrador' and not exists (select 1 from public.ajustes_roles_permisos p
    where p.empresa_id = r.empresa_id and p.rol_id = r.id and p.recurso = 'ventas_productos_sueltos' and p.accion = 'ver'))
union all
select 'el cliente interno no se lista ni se puede marcar desde la aplicación',
  (select qual like '%NOT mostrador%' from pg_policies where schemaname = 'public' and tablename = 'ventas_clientes' and policyname = 'ventas_clientes_read')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'mostrador', 'insert')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'mostrador', 'update')
union all
select 'las ventas sin cliente cargado son exactamente las del cliente interno',
  not exists (select 1 from public.ventas v join public.ventas_clientes c on c.empresa_id = v.empresa_id and c.id = v.cliente_id where c.mostrador <> v.mostrador)
union all
select 'ningún pedido ni cotización quedó a nombre del cliente interno',
  not exists (select 1 from public.ventas_clientes c where c.mostrador and (exists (select 1 from public.ventas_pedidos p where p.empresa_id = c.empresa_id and p.cliente_id = c.id)
    or exists (select 1 from public.ventas_presupuestos p where p.empresa_id = c.empresa_id and p.cliente_id = c.id)))
union all
select 'cada recibo sin cliente cargado paga una sola venta y lleva su nombre',
  not exists (select 1 from public.ventas_recibos r join public.ventas_clientes c on c.empresa_id = r.empresa_id and c.id = r.cliente_id and c.mostrador
    where (select count(distinct a.venta_id) from public.ventas_aplicaciones a where a.empresa_id = r.empresa_id and a.recibo_id = r.id and a.venta_id is not null) <> 1
      or r.cliente_nombre <> (select min(v.cliente_nombre) from public.ventas_aplicaciones a join public.ventas v on v.empresa_id = a.empresa_id and v.id = a.venta_id
        where a.empresa_id = r.empresa_id and a.recibo_id = r.id))
union all
select 'los productos sin cargar no movieron stock ni tienen costo',
  not exists (select 1 from public.ventas_lineas where item_id is null and (operacion_stock_id is not null or costo_unitario_estimado is not null))
  and (select count(*) = 4 from pg_constraint where conname in ('ventas_lineas_suelto_check', 'ventas_presupuestos_lineas_suelto_check',
    'ventas_pedidos_lineas_suelto_check', 'stock_remitos_lineas_suelto_check') and convalidated);
