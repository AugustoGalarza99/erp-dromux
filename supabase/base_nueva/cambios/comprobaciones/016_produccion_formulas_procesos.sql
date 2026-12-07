-- Solo lectura. Esperado: 6 filas, todas con correcto = true.
select 'columna usa_procesos' as control, exists(select 1 from information_schema.columns
  where table_schema='public' and table_name='produccion_formulas' and column_name='usa_procesos') as correcto
union all
select 'seguridad por filas en las 2 tablas', coalesce((select count(*) = 2 and bool_and(c.relrowsecurity)
  from pg_class c where c.oid in (to_regclass('public.produccion_formulas_procesos'),to_regclass('public.produccion_formulas_procesos_lineas'))), false)
union all
select 'la aplicación solo lee las tablas', coalesce(
  has_table_privilege('authenticated',to_regclass('public.produccion_formulas_procesos'),'select')
  and not has_table_privilege('authenticated',to_regclass('public.produccion_formulas_procesos'),'insert,update,delete')
  and has_table_privilege('authenticated',to_regclass('public.produccion_formulas_procesos_lineas'),'select')
  and not has_table_privilege('authenticated',to_regclass('public.produccion_formulas_procesos_lineas'),'insert,update,delete'), false)
union all
select 'sin acceso anónimo a las tablas', coalesce(
  not has_table_privilege('anon',to_regclass('public.produccion_formulas_procesos'),'select')
  and not has_table_privilege('anon',to_regclass('public.produccion_formulas_procesos_lineas'),'select'), false)
union all
select 'función usable con sesión', coalesce((select p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
  from pg_proc p where p.oid = to_regprocedure('public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb)')), false)
union all
select 'función cerrada sin sesión', coalesce((select not has_function_privilege('anon', p.oid, 'execute')
  from pg_proc p where p.oid = to_regprocedure('public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb)')), false);
