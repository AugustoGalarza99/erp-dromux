-- Comprobaciones de 017 (solo lectura). Todas las filas deben decir «t».
select 'tres tablas con RLS' as control,
  (select count(*) = 3 from pg_class where relname in
    ('produccion_presentaciones', 'produccion_envasados', 'produccion_envasados_lineas') and relrowsecurity) as ok
union all select 'sin lectura directa de la aplicación',
  not has_table_privilege('authenticated', 'public.produccion_envasados', 'select')
  and not has_table_privilege('authenticated', 'public.produccion_envasados_lineas', 'select')
  and not has_table_privilege('authenticated', 'public.produccion_presentaciones', 'select')
union all select 'siete funciones para usuarios con sesión y ninguna para anónimos',
  (select count(*) = 7 and bool_and(has_function_privilege('authenticated', oid, 'execute'))
      and not bool_or(has_function_privilege('anon', oid, 'execute'))
    from pg_proc where pronamespace = 'public'::regnamespace and proname in
      ('produccion_asignar_envase_vacio', 'produccion_crear_presentaciones', 'produccion_envasar',
       'produccion_anular_envasado', 'produccion_presentaciones_de', 'stock_familias_presentacion',
       'produccion_envasados_pagina'))
union all select 'envases protegidos contra cambios de capacidad',
  exists (select 1 from pg_trigger where tgname = 'produccion_tipos_envase_proteger');
