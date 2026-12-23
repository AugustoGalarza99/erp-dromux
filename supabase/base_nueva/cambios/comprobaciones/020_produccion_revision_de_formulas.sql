-- Solo lectura. Esperado: 5 filas, todas con correcto = true.
with vigentes as (
  select p.oid, p.proname, p.prosecdef, p.prosrc, p.proconfig from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname in (
    'create_production_job', 'create_production_plan', 'post_production_run',
    'produccion_previsualizar_etapas', 'produccion_disponibilidad_por_etapas',
    'produccion_guardar_formula_con_carga', 'produccion_importar_formula')
)
select 'los consumos se redondean a seis decimales' as control,
  (select count(*) = 5 from vigentes v
    where v.prosrc ~ 'greatest\(round\(.*cantidad_base,6\),0\.000001\)') as correcto
union all
select 'costo previsto y fabricación directa usan lo que sale',
  (select count(*) = 2 from vigentes v
    where v.proname in ('create_production_plan', 'post_production_run') and v.prosrc like '%factor_rendimiento%')
union all
select 'cargar en otra unidad exige factor',
  (select count(*) = 1 from vigentes v
    where v.proname = 'produccion_guardar_formula_con_carga' and v.prosrc like '%indicá el factor%')
union all
select 'importar controla la versión y pide sesión',
  (select count(*) = 1 and bool_and(v.prosrc like '%p_version_esperada%'
      and has_function_privilege('authenticated', v.oid, 'execute')) from vigentes v
    where v.proname = 'produccion_importar_formula')
union all
select 'las siete conservan su protección',
  (select count(*) = 7 and bool_and(v.prosecdef and v.proconfig @> array['search_path=""']
      and not has_function_privilege('anon', v.oid, 'execute')) from vigentes v);
