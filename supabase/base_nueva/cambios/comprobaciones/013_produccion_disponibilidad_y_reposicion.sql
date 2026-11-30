-- Solo lectura. Esperado: 4 filas, todas con correcto = true.
select 'funciones nuevas solo con sesión' as control,
  (select count(*) = 2 and bool_and(p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('produccion_disponibilidad_por_etapas', 'erp_replenishment_forecast')) as correcto
union all
select 'reposición distingue comprar de fabricar',
  (select count(*) = 1 and bool_and(pg_get_function_result(p.oid) like '%accion text%'
      and pg_get_function_result(p.oid) like '%cantidad_a_ordenar numeric%')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname = 'erp_replenishment_forecast')
union all
select 'disponibilidad por etapas puede bloquear fórmulas',
  (select count(*) = 1 and bool_and(p.provolatile = 'v')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname = 'produccion_disponibilidad_por_etapas')
union all
select 'sin acceso para el rol de servicio',
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('produccion_disponibilidad_por_etapas', 'erp_replenishment_forecast')
    and has_function_privilege('service_role', p.oid, 'execute'));
