-- Solo lectura. Esperado: 7 filas, todas con correcto = true.
select 'las ventas anteriores no cambiaron: siguen sin pedido' as control,
  not exists (select 1 from public.ventas where (pedido_id is null) <> (entregado_por is null)) as correcto
union all
select 'cuatro funciones nuevas, con sesión y sin acceso anónimo',
  (select count(*) = 4 and bool_and(has_function_privilege('authenticated', p.oid, 'execute'))
      and not bool_or(has_function_privilege('anon', p.oid, 'execute')) and bool_and(p.prosecdef)
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('ventas_preparar_entrega', 'ventas_entregar_pedido', 'ventas_confirmar_recepcion', 'ventas_pagina_entregas'))
union all
select 'funciones internas cerradas',
  (select count(*) = 4 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname in ('ventas_pedido_en_entrega', 'ventas_descontar_entrega', 'ventas_anotar_estado', 'ventas_entregas_de_pedido'))
union all
select 'los datos nuevos no se escriben directo',
  not has_table_privilege('authenticated', 'public.ventas', 'insert') and not has_column_privilege('authenticated', 'public.ventas', 'pedido_id', 'update')
  and not has_column_privilege('authenticated', 'public.ventas_pedidos_lineas', 'cantidad_entregada', 'update')
  and not has_column_privilege('authenticated', 'public.stock_remitos', 'recibido_por', 'update')
union all
select 'la entrega usa lo apartado de su pedido y lo descuenta una vez',
  (select prosrc like '%ventas_pedido_en_entrega%' and prosrc like '%ventas_descontar_entrega%' from pg_proc
    where oid = 'public.post_stock_operation(uuid,uuid,uuid,uuid,text,numeric,text,uuid,text,date)'::regprocedure)
union all
select 'el remito de una entrega no se anula suelto',
  (select prosrc like '%es la entrega de un pedido%' from pg_proc where oid = 'public.void_delivery_note(uuid,uuid,text)'::regprocedure)
union all
select 'cada pedido cuadra: lo entregado es lo que salió menos lo que volvió',
  not exists (select 1 from public.ventas_pedidos_lineas l where l.cantidad_entregada <>
    (select coalesce(sum(x.cantidad), 0) from public.ventas_lineas x join public.ventas v on v.empresa_id = x.empresa_id and v.id = x.venta_id
      where v.empresa_id = l.empresa_id and v.pedido_id = l.pedido_id and x.item_id = l.item_id)
    - (select coalesce(sum(a.cantidad), 0) from public.ventas_ajustes_lineas a join public.ventas v on v.empresa_id = a.empresa_id and v.id = a.venta_id
      join public.ventas_lineas x on x.empresa_id = a.empresa_id and x.venta_id = a.venta_id and x.linea = a.venta_linea
      where v.empresa_id = l.empresa_id and v.pedido_id = l.pedido_id and x.item_id = l.item_id));
