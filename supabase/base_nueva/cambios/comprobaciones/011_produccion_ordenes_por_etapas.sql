-- Solo lectura. Esperado: 6 filas, todas con correcto = true.
select 'columnas de etapas visibles' as control,
  (select count(*) = 3 from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'produccion_ordenes' and grantee = 'authenticated'
      and privilege_type = 'SELECT' and column_name in ('orden_madre_id', 'orden_raiz_id', 'nivel')) as correcto
union all
select 'vínculos limitados a la misma empresa',
  (select count(*) = 2 from pg_constraint
    where conrelid = 'public.produccion_ordenes'::regclass and contype = 'f'
      and conname in ('produccion_ordenes_madre_fkey', 'produccion_ordenes_raiz_fkey')
      and array_length(conkey, 1) = 2)
union all
select 'funciones de la aplicación solo con sesión',
  (select count(*) = 3 and bool_and(p.prosecdef
      and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('produccion_previsualizar_etapas', 'produccion_crear_orden_con_etapas',
        'produccion_cancelar_orden_con_etapas'))
union all
select 'función interna protegida',
  (select count(*) = 1 and bool_and(not has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname = 'produccion_expandir_etapas')
union all
select 'sin órdenes mal vinculadas',
  not exists (select 1 from public.produccion_ordenes where (orden_madre_id is null) <> (nivel = 0))
union all
select 'ninguna reserva supera lo pedido',
  not exists (select 1 from public.produccion_ordenes_reservas where cantidad_reservada > cantidad_requerida);
