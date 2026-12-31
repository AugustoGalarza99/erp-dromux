-- Solo lectura. Esperado: 3 filas, todas con correcto = true.
with funciones as (
  select p.oid, p.prosecdef, p.provolatile, p.prosrc from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname in ('facturacion_libro_iva', 'ventas_estadisticas'))
select 'las dos consultas existen y piden sesión, sin acceso anónimo' as control,
  count(*) = 2 and bool_and(prosecdef) and bool_and(has_function_privilege('authenticated', oid, 'execute'))
  and not bool_or(has_function_privilege('anon', oid, 'execute')) as correcto from funciones
union all
select 'son de solo lectura', bool_and(provolatile = 's') from funciones
union all
select 'no leen costos', not bool_or(prosrc ilike '%costo%') from funciones;
