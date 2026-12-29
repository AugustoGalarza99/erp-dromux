-- Solo lectura. Esperado: 8 filas, todas con correcto = true.
select 'permiso para autorizar, solo en administradores' as control,
  exists (select 1 from public.ajustes_permisos_catalogo where recurso = 'ventas_autorizaciones' and padre = 'ventas')
  and not exists (select 1 from public.ajustes_roles r where r.codigo = 'administrador'
    and not exists (select 1 from public.ajustes_roles_permisos p
      where p.rol_id = r.id and p.recurso = 'ventas_autorizaciones' and p.accion = 'gestionar')) as correcto
union all
select 'seis tablas nuevas, protegidas y de solo lectura para la aplicación',
  (select count(*) = 6 and bool_and(c.relrowsecurity) and bool_and(has_table_privilege('authenticated', c.oid, 'select'))
      and not bool_or(has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update')
        or has_table_privilege('authenticated', c.oid, 'delete') or has_table_privilege('anon', c.oid, 'select'))
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and c.relname in ('ventas_clientes_tipos', 'ventas_clientes_listas', 'ventas_pedidos', 'ventas_pedidos_lineas',
        'ventas_pedidos_estados', 'ventas_pedidos_fabricaciones'))
union all
select 'cada tabla nueva tiene su regla de lectura',
  (select count(*) = 6 from pg_policies where schemaname = 'public' and cmd = 'SELECT'
    and tablename in ('ventas_clientes_tipos', 'ventas_clientes_listas', 'ventas_pedidos', 'ventas_pedidos_lineas',
      'ventas_pedidos_estados', 'ventas_pedidos_fabricaciones'))
union all
select 'las condiciones del cliente no se escriben directo y el límite no se lee',
  not has_column_privilege('authenticated', 'public.ventas_clientes', 'limite_credito', 'update')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'limite_credito', 'select')
  and has_column_privilege('authenticated', 'public.ventas_clientes', 'nombre', 'select')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'plazo_dias', 'update')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'vendedor_id', 'insert')
  and not has_column_privilege('authenticated', 'public.ventas_clientes', 'tipo_cliente_id', 'update')
union all
select 'diecisiete funciones de la aplicación, con sesión y sin acceso anónimo',
  (select count(*) = 17 and bool_and(has_function_privilege('authenticated', p.oid, 'execute'))
      and not bool_or(has_function_privilege('anon', p.oid, 'execute')) and bool_and(p.prosecdef)
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'ventas\_%')
union all
select 'funciones internas cerradas',
  not exists (select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace
    and (p.proname like 'ventas\_%' or p.proname in ('puede_autorizar_ventas', 'sale_resolve_price', 'precio_habitual', 'stock_utilizable'))
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
union all
select 'stock y fabricación respetan lo apartado',
  (select prosrc like '%ventas_reservado%' from pg_proc
    where oid = 'public.post_stock_operation(uuid,uuid,uuid,uuid,text,numeric,text,uuid,text,date)'::regprocedure)
  and (select prosrc like '%ventas_ajustar_reservas%' and prosrc like '%ventas_completar_reservas%' from pg_proc
    where oid = 'private.rebalance_production_reservations_item(uuid,uuid)'::regprocedure)
union all
select 'clientes anteriores sin cambios',
  not exists (select 1 from public.ventas_clientes where actualizado_en is null and (vendedor_id is not null
    or tipo_cliente_id is not null or limite_credito is not null or plazo_dias is not null or documento_tipo is not null));
