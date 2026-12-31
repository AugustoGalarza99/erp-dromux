-- Solo lectura. Esperado: 6 filas, todas con correcto = true.
select 'la solicitud original de la venta no se lee desde la aplicación' as control,
  not has_table_privilege('authenticated', 'public.ventas', 'select')
  and not has_column_privilege('authenticated', 'public.ventas', 'solicitud_datos', 'select')
  and has_column_privilege('authenticated', 'public.ventas', 'total_a_cobrar', 'select') as correcto
union all
select 'todas las demás columnas de la venta se siguen leyendo', bool_and(has_column_privilege('authenticated', 'public.ventas', a.attname, 'select'))
  from pg_attribute a where a.attrelid = 'public.ventas'::regclass and a.attnum > 0 and not a.attisdropped and a.attname not in ('solicitud_datos', 'solicitud_id')
union all
select 'despachar no alcanza para leer importes', count(*) = 1 and bool_and(qual not like '%ventas_entregas%')
  from pg_policies where schemaname = 'public' and tablename = 'ventas'
union all
select 'los remitos de ventas usan la regla sin importes', count(*) = 1 and bool_and(qual like '%venta_visible%')
  from pg_policies where schemaname = 'public' and policyname = 'stock_remitos_read'
union all
select 'las funciones nuevas piden sesión, sin acceso anónimo', count(*) = 3 and bool_and(p.prosecdef)
  and bool_and(has_function_privilege('authenticated', p.oid, 'execute')) and not bool_or(has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.proname in ('venta_visible', 'ventas_datos_de_remitos', 'ventas_sin_vendedor')
union all
select 'ninguna venta tiene devuelto más de lo que valía', not exists (select 1 from public.ventas v join public.ventas_ajustes a on a.empresa_id = v.empresa_id and a.venta_id = v.id
  group by v.id having sum(a.credito_total) > v.total or sum(a.credito_a_cobrar) > v.total_a_cobrar);
