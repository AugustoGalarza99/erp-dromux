-- Solo lectura. Esperado: 7 filas, todas con correcto = true.
select 'nadie escribe ni lee directo las tablas de comisiones' as control,
  (select count(*) = 8 and bool_and(c.relrowsecurity) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and (c.relname like 'ventas\_comisiones%' or c.relname like 'ventas\_vendedores%'))
  and not exists (select 1 from pg_class c, unnest(array['select', 'insert', 'update', 'delete']) p(a), unnest(array['anon', 'authenticated', 'service_role']) r(rol)
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'ventas\_comisiones%' or c.relname like 'ventas\_vendedores%')
      and has_table_privilege(r.rol, c.oid, p.a)) as correcto
union all
select 'catorce funciones para las pantallas, con sesión y sin acceso anónimo',
  (select count(*) = 14 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
      and bool_and(p.prosecdef) from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname ~ '^ventas_.*(comision|liquidacion|liquidar)|^ventas_guardar_(vendedor|porcentajes)$')
union all
select 'nueve funciones internas cerradas',
  (select count(*) = 9 and not bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
      or has_function_privilege('service_role', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'private'::regnamespace
      and (p.proname like 'ventas\_comision%' or p.proname in ('ventas_anotar_partes', 'ventas_anotar_comision', 'ventas_tomar_comisiones')))
union all
select 'permiso «gestionar» de Comisiones disponible y dado al administrador',
  (select 'gestionar' = any (acciones) from public.ajustes_permisos_catalogo where recurso = 'ventas_comisiones')
  and not exists (select 1 from public.ajustes_roles r where r.codigo = 'administrador' and not exists (select 1 from public.ajustes_roles_permisos p
    where p.empresa_id = r.empresa_id and p.rol_id = r.id and p.recurso = 'ventas_comisiones' and p.accion = 'gestionar'))
union all
select 'cada liquidación suma exactamente su detalle',
  not exists (select 1 from public.ventas_comisiones_liquidaciones q where q.importe <> (select coalesce(sum(l.importe), 0)
    from public.ventas_comisiones_liquidaciones_lineas l where l.empresa_id = q.empresa_id and l.liquidacion_id = q.id))
union all
select 'cada pago es por el total, tiene su salida de caja y ninguno corresponde a una liquidación anulada',
  not exists (select 1 from public.ventas_comisiones_pagos g join public.ventas_comisiones_liquidaciones q on q.empresa_id = g.empresa_id and q.id = g.liquidacion_id
    left join public.finanzas_movimientos m on m.empresa_id = g.empresa_id and m.id = g.movimiento_finanzas_id
    where g.importe <> q.importe or (g.anulado_en is null and q.anulada_en is not null)
      or (g.cuenta_id is not null and (m.importe, m.tipo, m.cuenta_id) is distinct from (g.importe, 'egreso', g.cuenta_id))
      or (g.anulado_en is not null and (g.cuenta_id is null) <> (g.movimiento_anulacion_id is null)))
union all
select 'nadie tiene liquidado por una venta más de lo que esa venta puede dar',
  not exists (select 1 from (select l.empresa_id, l.venta_id, q.persona_id, l.papel, sum(l.importe) as importe, max(l.venta_neto) as neto
      from public.ventas_comisiones_liquidaciones_lineas l join public.ventas_comisiones_liquidaciones q on q.empresa_id = l.empresa_id and q.id = l.liquidacion_id
      where q.anulada_en is null group by 1, 2, 3, 4) x where x.importe < 0 or x.importe > x.neto + 0.01
      or x.importe > (select v.total from public.ventas v where v.empresa_id = x.empresa_id and v.id = x.venta_id) + 0.01);
