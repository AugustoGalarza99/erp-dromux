-- Solo lectura. Esperado: 2 filas, ambas con correcto = true.
select 'la usa la aplicación' as control,
  coalesce((select p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p where p.oid = to_regprocedure('public.empresa_logo_documentos(uuid)')), false) as correcto
union all
select 'cerrada sin sesión',
  coalesce((select not has_function_privilege('anon', p.oid, 'execute')
    from pg_proc p where p.oid = to_regprocedure('public.empresa_logo_documentos(uuid)')), false);
