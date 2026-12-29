-- Solo lectura. Esperado: 9 filas, todas con correcto = true.
select 'cada cobro tiene su recibo y el recibo suma sus medios' as control,
  not exists (select 1 from public.ventas_recibos r where r.importe <> (select coalesce(sum(c.importe), 0) from public.ventas_cobros c
    where c.empresa_id = r.empresa_id and c.recibo_id = r.id)) as correcto
union all
select 'cada cliente: ventas menos devoluciones menos cobros más dinero devuelto es su saldo',
  not exists (select 1 from public.ventas_clientes c where
    (select coalesce(sum(v.total + v.total_impuesto), 0) from public.ventas v where v.empresa_id = c.empresa_id and v.cliente_id = c.id)
    - (select coalesce(sum(a.credito_total + a.credito_impuesto), 0) from public.ventas_ajustes a join public.ventas v on v.empresa_id = a.empresa_id and v.id = a.venta_id
        where v.empresa_id = c.empresa_id and v.cliente_id = c.id)
    - (select coalesce(sum(r.importe), 0) from public.ventas_recibos r where r.empresa_id = c.empresa_id and r.cliente_id = c.id and r.anulado_en is null)
    + (select coalesce(sum(g.importe), 0) from public.ventas_reintegros g where g.empresa_id = c.empresa_id and g.cliente_id = c.id)
    <> (select d.deuda from private.ventas_deuda(c.empresa_id, c.id) d))
union all
select 'ninguna venta cobrada de más ni recibo usado de más',
  not exists (select 1 from public.empresas e cross join lateral private.ventas_saldos(e.id) s where s.pendiente < 0 or s.aplicado < 0)
  and not exists (select 1 from public.ventas_recibos r cross join lateral (select coalesce(sum(a.importe), 0) as usado from public.ventas_aplicaciones a
    where a.empresa_id = r.empresa_id and a.recibo_id = r.id) x where x.usado < 0 or x.usado > r.importe or (r.anulado_en is not null and x.usado <> 0))
union all
select 'los recibos anulados tienen anulados todos sus medios',
  not exists (select 1 from public.ventas_cobros c join public.ventas_recibos r on r.empresa_id = c.empresa_id and r.id = c.recibo_id
    where (r.anulado_en is not null) <> exists (select 1 from public.ventas_cobros_reversiones x where x.empresa_id = c.empresa_id and x.cobro_id = c.id))
union all
select 'cada cheque recibido está en el registro de cheques',
  not exists (select 1 from public.ventas_cobros c where (c.medio_pago = 'cheque')
    <> exists (select 1 from public.finanzas_cheques q where q.empresa_id = c.empresa_id and q.cobro_id = c.id and q.importe = c.importe))
union all
select 'tablas nuevas protegidas: la aplicación no escribe, y aplicaciones y cheques no se leen directo',
  (select count(*) = 3 and bool_and(relrowsecurity) from pg_class where oid in ('public.ventas_recibos'::regclass, 'public.ventas_aplicaciones'::regclass, 'public.finanzas_cheques'::regclass))
  and not exists (select 1 from unnest(array['ventas_recibos', 'ventas_aplicaciones', 'finanzas_cheques', 'ventas_cobros', 'ventas_reintegros']) t(n),
    unnest(array['insert', 'update', 'delete']) p(a) where has_table_privilege('authenticated', 'public.' || t.n, p.a) or has_table_privilege('anon', 'public.' || t.n, p.a))
  and not has_any_column_privilege('authenticated', 'public.ventas_aplicaciones', 'select')
  and not has_any_column_privilege('authenticated', 'public.finanzas_cheques', 'select')
  and not has_any_column_privilege('anon', 'public.ventas_recibos', 'select')
union all
select 'siete funciones nuevas, con sesión y sin acceso anónimo',
  (select count(*) = 7 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
      and bool_and(p.prosecdef) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('ventas_registrar_recibo', 'ventas_anular_recibo',
        'ventas_aplicar_a_favor', 'ventas_devolver_dinero', 'ventas_pagina_deudores', 'ventas_cuenta_cliente', 'ventas_detalle_recibo'))
union all
select 'funciones internas cerradas',
  (select count(*) = 15 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_tomar_cuenta', 'ventas_pendiente', 'ventas_saldos',
      'ventas_recibos_disponibles', 'ventas_aplicacion_controlada', 'ventas_recibo_protegido', 'finanzas_cheque_cobrado', 'ventas_cuenta_completa',
      'ventas_guardar_recibo', 'ventas_usar_disponible', 'ventas_liberar_sobrante', 'ventas_deshacer_recibo', 'ventas_movimientos_cuenta',
      'ventas_guardar_reintegro', 'ventas_configuracion'))
union all
select 'ventas de Presupuesto sin IVA',
  not exists (select 1 from public.ventas v join public.ventas_pedidos p on p.empresa_id = v.empresa_id and p.id = v.pedido_id
    where p.marca = 'presupuesto' and v.total_impuesto <> 0);
