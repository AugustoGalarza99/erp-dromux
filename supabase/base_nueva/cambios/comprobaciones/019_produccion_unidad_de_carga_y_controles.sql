-- Solo lectura. Esperado: 9 filas, todas con correcto = true.
select 'columnas nuevas' as control, (select count(*) = 4 from information_schema.columns
  where table_schema='public' and (table_name, column_name) in (
    ('produccion_formulas','unidad_carga_id'), ('produccion_ordenes','unidad_carga'),
    ('produccion_planes','unidad_carga'), ('produccion_documentos_config','controles'))) as correcto
union all
select 'la unidad de carga es de la misma empresa', exists(select 1 from pg_constraint
  where conname='produccion_formulas_unidad_carga_fkey'
    and pg_get_constraintdef(oid) like 'FOREIGN KEY (empresa_id, unidad_carga_id)%')
union all
select 'la aplicación solo lee las columnas nuevas',
  has_column_privilege('authenticated','public.produccion_ordenes','unidad_carga','select')
  and has_column_privilege('authenticated','public.produccion_planes','unidad_carga','select')
  and not has_column_privilege('authenticated','public.produccion_ordenes','unidad_carga','insert,update')
  and not has_column_privilege('authenticated','public.produccion_planes','unidad_carga','insert,update')
  and not has_column_privilege('authenticated','public.produccion_formulas','unidad_carga_id','insert,update')
  and not has_column_privilege('authenticated','public.produccion_documentos_config','controles','insert,update')
union all
select 'sin acceso anónimo a las columnas nuevas',
  not has_column_privilege('anon','public.produccion_ordenes','unidad_carga','select')
  and not has_column_privilege('anon','public.produccion_planes','unidad_carga','select')
  and not has_column_privilege('anon','public.produccion_formulas','unidad_carga_id','select')
  and not has_column_privilege('anon','public.produccion_documentos_config','controles','select')
union all
select 'funciones nuevas: solo con sesión', coalesce((select count(*) = 2
    and bool_and(p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p where p.oid in (
    to_regprocedure('public.produccion_guardar_formula_con_carga(uuid,uuid,numeric,uuid,boolean,numeric,boolean,jsonb,jsonb)'),
    to_regprocedure('public.produccion_guardar_controles_documento(uuid,jsonb)'))), false)
union all
select 'funciones internas cerradas para la aplicación', coalesce((select count(*) = 3
    and bool_and(not has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='private' and p.proname in
    ('prepare_production_document','produccion_expandir_etapas','erp_production_alerts')), false)
union all
select 'órdenes, planes, ítems y etapas informan la unidad de carga', coalesce((select count(*) = 8
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public','private') and position('unidad_carga' in p.prosrc) > 0 and p.proname in
    ('prepare_production_document','produccion_expandir_etapas','erp_production_alerts','create_production_plan',
     'list_production_items','list_production_jobs','list_production_plans','produccion_disponibilidad_por_etapas')), false)
union all
select 'la función que usa la versión publicada sigue disponible', coalesce(has_function_privilege('authenticated',
  to_regprocedure('public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb)'), 'execute'), false)
union all
-- Recién aplicado, nada cambia hasta que alguien configure una unidad o un control.
select 'los datos existentes siguen iguales',
  not exists(select 1 from public.produccion_formulas where to_jsonb(produccion_formulas)->>'unidad_carga_id' is not null)
  and not exists(select 1 from public.produccion_documentos_config
    where coalesce(to_jsonb(produccion_documentos_config)->'controles','[]'::jsonb) <> '[]'::jsonb);
