-- Solo lectura (comprobaciones de 018).
-- Antes de aplicar, correr 2) y 3) para ver qué roles cambian.
-- 1) Las seis filas deben decir «t».
select 'acepta líneas de tres dígitos' as control,
  position('[1-9][0-9]{0,2}' in pg_get_functiondef(
    'public.receive_purchase_order(uuid,uuid,uuid,text,jsonb)'::regprocedure)) > 0 as ok
union all select 'recibir ya no exige el permiso de todo Stock',
  position('can_receive_purchase' in pg_get_functiondef(
    'public.receive_purchase_order(uuid,uuid,uuid,text,jsonb)'::regprocedure)) > 0
union all select 'ya no pide «Stock: crear» para recibir',
  position('''stock'', ''crear''' in replace(pg_get_functiondef(
    'public.receive_purchase_order(uuid,uuid,uuid,text,jsonb)'::regprocedure), ''', ''', ''', ''')) = 0
union all select 'movimientos: producción intacta y recepción limitada a su transacción',
  (select position('dromux.production_job' in d) > 0 and position('dromux.purchase_receipt' in d) > 0
      and position('r.autor_id' in d) > 0 and position('transaction_timestamp' in d) > 0
    from (select pg_get_functiondef('private.can_post_stock(uuid)'::regprocedure) d) x)
union all select 'funciones internas cerradas para la aplicación',
  not has_function_privilege('authenticated', 'private.can_receive_purchase(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.can_post_stock(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.can_receive_purchase(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.can_post_stock(uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.can_post_stock(uuid)', 'execute')
union all select 'recibir: solo usuarios con sesión',
  has_function_privilege('authenticated', 'public.receive_purchase_order(uuid,uuid,uuid,text,jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.receive_purchase_order(uuid,uuid,uuid,text,jsonb)', 'execute');

-- 2) Roles que con este cambio pueden recibir. «antes» dice si ya podían.
--    Revisar que cada rol con «antes = f» deba recibir mercadería.
with permisos as (
  select r.id, r.empresa_id, r.nombre,
    bool_or(p.recurso = 'compras_ordenes' and p.accion = 'crear') as ordenes,
    bool_or(p.recurso = 'stock_saldos' and p.accion = 'ver') as saldos_ver,
    bool_or(p.recurso = 'stock_saldos' and p.accion = 'crear') as saldos_crear,
    bool_or(p.recurso = 'stock' and p.accion = 'crear') as stock_completo
  from public.ajustes_roles r
  join public.ajustes_roles_permisos p on p.rol_id = r.id and p.empresa_id = r.empresa_id
  group by r.id, r.empresa_id, r.nombre
)
select e.nombre as empresa, x.nombre as rol, coalesce(x.stock_completo, false) as antes
from permisos x join public.empresas e on e.id = x.empresa_id
where x.ordenes and x.saldos_ver and x.saldos_crear
order by 1, 2;

-- 3) Esperado: 0 filas (roles que podían recibir antes y ahora no).
with permisos as (
  select r.id, r.nombre,
    bool_or(p.recurso = 'compras_ordenes' and p.accion = 'crear') as ordenes,
    bool_or(p.recurso = 'stock_saldos' and p.accion = 'ver') as saldos_ver,
    bool_or(p.recurso = 'stock_saldos' and p.accion = 'crear') as saldos_crear,
    bool_or(p.recurso = 'stock' and p.accion = 'crear') as stock_completo
  from public.ajustes_roles r
  join public.ajustes_roles_permisos p on p.rol_id = r.id and p.empresa_id = r.empresa_id
  group by r.id, r.nombre
)
select id, nombre from permisos
where ordenes and stock_completo and not coalesce(saldos_ver and saldos_crear, false);
