-- Solo lectura. Esperado: 7 filas, todas con correcto = true.
select 'ocho permisos nuevos y Ventas como grupo' as control,
  (select count(*) = 7 from public.ajustes_permisos_catalogo where padre = 'ventas')
  and exists (select 1 from public.ajustes_permisos_catalogo where recurso = 'facturacion')
  and (select es_grupo from public.ajustes_permisos_catalogo where recurso = 'ventas') as correcto
union all
select 'los administradores conservan todo',
  not exists (select 1 from public.ajustes_roles r
    cross join public.ajustes_permisos_catalogo c cross join lateral unnest(c.acciones) a(accion)
    where r.codigo = 'administrador' and (c.padre = 'ventas' or c.recurso in ('ventas', 'facturacion'))
      and not exists (select 1 from public.ajustes_roles_permisos p
        where p.rol_id = r.id and p.recurso = c.recurso and p.accion = a.accion))
union all
select 'ningún rol tiene acciones que no existen',
  not exists (select 1 from public.ajustes_roles_permisos p
    join public.ajustes_permisos_catalogo c on c.recurso = p.recurso
    where (c.recurso = 'ventas' or c.padre = 'ventas') and not (p.accion = any (c.acciones)))
union all
select 'ninguna función ni regla usa el permiso único anterior',
  not exists (select 1 from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and p.prosrc ~ 'has_permission\([a-z_.]+, ?''ventas'',')
  and not exists (select 1 from pg_policies where schemaname = 'public'
    and (coalesce(qual, '') || coalesce(with_check, '')) like '%''ventas''::text%')
union all
select 'vender ya no exige Stock y descuenta atado a la venta',
  (select p.prosrc not like '%''stock'',''crear''%' and p.prosrc like '%dromux.venta%'
    from pg_proc p where p.oid = 'public.post_sale(uuid,uuid,text,jsonb,uuid)'::regprocedure)
  and (select p.prosrc like '%dromux.venta_ajuste%'
    from pg_proc p where p.oid = 'private.can_post_stock(uuid)'::regprocedure)
union all
select 'Facturación apagada en todas las empresas',
  not exists (select 1 from public.empresas where (modulos ->> 'facturacion')::boolean is distinct from false)
union all
select 'funciones internas cerradas y las de la aplicación con sesión',
  not has_function_privilege('authenticated', 'private.autor_de_ventas_visible(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.can_post_stock(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.post_sale(uuid,uuid,text,jsonb,uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.post_sale(uuid,uuid,text,jsonb,uuid)', 'execute');
