-- 021 · Ventas: permisos por pantalla y módulos independientes.
-- H-V01: vender, devolver y hacer el remito exigían «Stock: crear», que el rol Vendedor no tiene.
--   Ahora alcanza con permisos de Ventas. El stock se mueve solo dentro de la venta o la devolución
--   que la función está registrando: no habilita entradas, salidas ni ajustes a mano.
-- El permiso único «Ventas» se separa en pantallas. «Ver las ventas de todos» es aparte: sin él,
--   cada persona ve y maneja solo lo que registró.
-- Una empresa sin el módulo Stock vende sin depósito ni descuento.
-- Los cobros a clientes pasan a permisos de Ventas (H-D04); entrar plata a una cuenta sigue exigiendo Finanzas.
-- Cambiar precios y ver sus costos dependen de permisos, no del rol administrador (H-010).
-- «facturacion» queda como módulo contratable, apagado en todas las empresas.
begin;

-- ---------- Módulo nuevo ----------
alter table public.empresas alter column modulos set default
  '{"stock": true, "produccion": true, "compras": false, "ventas": false, "facturacion": false, "finanzas": false, "reportes": false}'::jsonb;
update public.empresas set modulos = '{"facturacion": false}'::jsonb || modulos;

-- ---------- Catálogo de permisos ----------
update public.ajustes_permisos_catalogo
set es_grupo = true, exigido = true, acciones = array['ver','crear','editar']::text[],
    ayuda = 'Agrupa todas las pantallas de ventas.'
where recurso = 'ventas';
update public.ajustes_permisos_catalogo set ayuda = 'Tesorería y rentabilidad.' where recurso = 'finanzas';

insert into public.ajustes_permisos_catalogo(recurso, modulo, padre, etiqueta, ayuda, orden, acciones, es_grupo, solo_admin, exigido) values
  ('ventas_pedidos', 'ventas', 'ventas', 'Ventas y presupuestos', 'Cotizar y registrar ventas. Gestionar: anular ventas y recibir devoluciones.', 301, array['ver','crear','editar','gestionar']::text[], false, false, true),
  ('ventas_de_todos', 'ventas', 'ventas', 'Ver las ventas de todos', 'Sin esto, cada persona ve y maneja solo lo que registró.', 302, array['ver']::text[], false, false, true),
  ('ventas_entregas', 'ventas', 'ventas', 'Entregas de ventas', 'Remitos de lo vendido. Gestionar: anular remitos.', 303, array['ver','crear','gestionar']::text[], false, false, true),
  ('ventas_cobranzas', 'ventas', 'ventas', 'Cobros a clientes', 'Quién debe y cuánto; registrar cobros. Gestionar: anular cobros y devolver dinero.', 304, array['ver','crear','gestionar']::text[], false, false, true),
  ('ventas_clientes', 'ventas', 'ventas', 'Clientes', 'Datos de los clientes.', 305, array['ver','crear','editar']::text[], false, false, true),
  ('ventas_precios', 'ventas', 'ventas', 'Listas de precios', 'Ver precios. Editar: cambiar precios y listas.', 306, array['ver','editar']::text[], false, false, true),
  ('ventas_comisiones', 'ventas', 'ventas', 'Comisiones', 'Preparado para la pantalla de comisiones, que todavía no está disponible.', 307, array['ver','editar']::text[], false, false, true),
  ('facturacion', 'facturacion', null, 'Facturación', 'Preparado para el módulo Facturación, que todavía no está disponible.', 350, array['ver','crear','editar']::text[], false, false, true);

-- ---------- Roles existentes ----------
-- El administrador conserva todo.
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
select r.empresa_id, r.id, c.recurso, a.accion
from public.ajustes_roles r
cross join public.ajustes_permisos_catalogo c
cross join lateral unnest(c.acciones) as a(accion)
where r.codigo = 'administrador' and (c.padre = 'ventas' or c.recurso = 'facturacion')
on conflict do nothing;

-- Los demás reciben el equivalente de lo que ya podían hacer, nunca más.
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
select distinct r.empresa_id, r.id, x.recurso, x.accion
from public.ajustes_roles r
join (values
  ('ventas_pedidos', 'ver', array['ventas:ver']),
  ('ventas_pedidos', 'crear', array['ventas:ver', 'ventas:crear']),
  ('ventas_pedidos', 'editar', array['ventas:ver', 'ventas:editar']),
  ('ventas_pedidos', 'gestionar', array['ventas:ver', 'ventas:editar', 'stock:crear']),
  ('ventas_clientes', 'ver', array['ventas:ver']),
  ('ventas_clientes', 'crear', array['ventas:ver', 'ventas:crear']),
  ('ventas_clientes', 'editar', array['ventas:ver', 'ventas:editar']),
  ('ventas_precios', 'ver', array['ventas:ver']),
  ('ventas_entregas', 'ver', array['ventas:ver', 'stock_remitos:ver']),
  ('ventas_entregas', 'crear', array['ventas:ver', 'stock:ver', 'stock:crear']),
  ('ventas_entregas', 'gestionar', array['ventas:ver', 'stock:crear', 'stock:eliminar']),
  ('ventas_cobranzas', 'ver', array['ventas:ver', 'finanzas:ver']),
  ('ventas_cobranzas', 'crear', array['ventas:ver', 'finanzas:ver', 'finanzas:crear']),
  ('ventas_cobranzas', 'gestionar', array['ventas:ver', 'ventas:editar', 'finanzas:ver', 'finanzas:editar']),
  -- Quien ya miraba números de toda la empresa los sigue viendo.
  ('ventas_de_todos', 'ver', array['ventas:ver', 'finanzas:ver']),
  ('ventas_de_todos', 'ver', array['ventas:ver', 'reportes:ver'])
) as x(recurso, accion, pide) on true
where r.codigo <> 'administrador'
  and x.pide <@ (select coalesce(array_agg(p.recurso || ':' || p.accion), '{}')
    from public.ajustes_roles_permisos p where p.rol_id = r.id)
on conflict do nothing;

-- «Ventas» completo queda solo en quien tiene todas sus pantallas con esa acción.
delete from public.ajustes_roles_permisos g
where g.recurso = 'ventas' and (g.accion not in ('ver', 'crear', 'editar') or exists (
  select 1 from public.ajustes_permisos_catalogo c
  where c.padre = 'ventas' and g.accion = any (c.acciones)
    and not exists (select 1 from public.ajustes_roles_permisos p
      where p.rol_id = g.rol_id and p.recurso = c.recurso and p.accion = g.accion)));

-- ---------- Ventas y remitos sin depósito (empresas sin el módulo Stock) ----------
alter table public.ventas_lineas alter column deposito_id drop not null, alter column operacion_stock_id drop not null;
alter table public.stock_remitos_lineas alter column deposito_id drop not null, alter column operacion_stock_id drop not null;

-- ---------- Qué ventas ve cada persona ----------
-- Nulo: las de todos. Si no, el identificador de quien consulta.
create or replace function private.autor_de_ventas_visible(p_company uuid)
returns uuid language sql stable security definer set search_path to ''
as $function$
  select case when private.has_permission(p_company, 'ventas_de_todos', 'ver')
    then null else coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) end
$function$;
revoke all on function private.autor_de_ventas_visible(uuid) from public, anon, authenticated, service_role;

-- ---------- Funciones: copia de las vigentes con los cambios mínimos ----------
CREATE OR REPLACE FUNCTION private.can_post_stock(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.has_permission(p_company, 'stock', 'crear')
    or (private.can_operate_production(p_company)
      and exists (select 1 from public.produccion_ordenes j
        where j.empresa_id = p_company
          and j.id::text = nullif(pg_catalog.current_setting('dromux.production_job', true), '')
          and j.estado in ('pendiente', 'en_proceso')))
    or (private.can_receive_purchase(p_company)
      and exists (select 1 from public.compras_recepciones r
        where r.empresa_id = p_company
          and r.id::text = nullif(pg_catalog.current_setting('dromux.purchase_receipt', true), '')
          and r.autor_id = (select auth.uid())
          -- Solo la recepción creada en esta misma transacción: una anterior no sirve.
          and r.creado_en >= pg_catalog.transaction_timestamp()))
    or (private.has_permission(p_company, 'ventas_pedidos', 'crear')
      and exists (select 1 from public.ventas v
        where v.empresa_id = p_company
          and v.id::text = nullif(pg_catalog.current_setting('dromux.venta', true), '')
          and v.autor_id = (select auth.uid())
          and v.creado_en >= pg_catalog.transaction_timestamp()))
    or (private.has_permission(p_company, 'ventas_pedidos', 'gestionar')
      and exists (select 1 from public.ventas_ajustes a
        where a.empresa_id = p_company
          and a.id::text = nullif(pg_catalog.current_setting('dromux.venta_ajuste', true), '')
          and a.autor_id = (select auth.uid())
          and a.creado_en >= pg_catalog.transaction_timestamp()))
$function$;

CREATE OR REPLACE FUNCTION private.module_enabled(p_company uuid, p_resource text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with pedido as (
    select case
      when p_resource in ('items', 'unidades', 'categorias', 'depositos') then null
      else coalesce(
        (select c.modulo from public.ajustes_permisos_catalogo c where c.recurso = p_resource),
        case p_resource
          when 'inventario' then 'stock'
          else p_resource
        end
      )
    end as modulo
  )
  select case
    when p.modulo is null or p.modulo not in ('stock', 'produccion', 'compras', 'ventas', 'facturacion', 'finanzas', 'reportes') then true
    else coalesce((select (e.modulos ->> p.modulo)::boolean from public.empresas e where e.id = p_company), false)
  end
  from pedido p
$function$;

CREATE OR REPLACE FUNCTION public.post_sale(p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.ventas%rowtype;
  v_payload jsonb;
  v_customer public.ventas_clientes%rowtype;
  v_line jsonb;
  v_item public.stock_items%rowtype;
  v_warehouse_code text;
  v_unit_symbol text;
  v_sale uuid;
  v_number bigint;
  v_line_no smallint := 0;
  v_item_id uuid;
  v_warehouse uuid;
  v_quantity numeric;
  v_lot text;
  v_unit_price numeric;
  v_line_total numeric;
  v_total numeric := 0;
  v_operation uuid;
  v_cost numeric;
  v_posted jsonb := '[]'::jsonb;
  v_post jsonb;
  v_res record;
  v_disc numeric;
  v_reason text;
  v_base numeric;
  v_cap numeric;
  v_usa_stock boolean := private.module_enabled(p_company,'stock');
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','crear') then
    raise exception 'Sin permiso para registrar ventas' using errcode='42501';
  end if;
  if p_request_id is null or p_customer is null or p_note is null
    or length(btrim(p_note)) not between 3 and 500
    or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 40 then
    raise exception 'Revisá cliente, observaciones y productos';
  end if;
  -- Serializa reintentos simultáneos con la misma clave de solicitud.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sale:'||p_company::text||':'||p_request_id::text,0));
  v_payload := jsonb_build_object('customer',p_customer,'note',btrim(p_note),'lines',p_lines);
  select * into v_existing from public.ventas
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id <> auth.uid() or v_existing.solicitud_datos <> v_payload then
      raise exception 'Esta solicitud ya se utilizó con otros datos';
    end if;
    return v_existing.id;
  end if;
  perform 1 from public.empresas where id=p_company and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select * into v_customer from public.ventas_clientes
    where empresa_id=p_company and id=p_customer and activo for share;
  if not found then raise exception 'Elegí un cliente activo'; end if;
  v_sale := gen_random_uuid();
  if v_usa_stock then
    -- El mismo turno que toma cada movimiento de stock, antes de tocar los productos.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  end if;
  -- Orden estable de ítems para reducir conflictos entre ventas concurrentes.
  for v_line in select value from jsonb_array_elements(p_lines) as t(value)
      order by value->>'item_id' loop
    v_line_no := v_line_no+1;
    v_item_id := (v_line->>'item_id')::uuid;
    v_warehouse := case when v_usa_stock then (v_line->>'warehouse_id')::uuid end;
    v_quantity := (v_line->>'quantity')::numeric;
    v_lot := case when v_usa_stock then nullif(btrim(v_line->>'lot_code'),'') end;
    if v_item_id is null or (v_usa_stock and v_warehouse is null) or v_quantity is null
      or v_quantity <= 0 or v_quantity >= 1000000000000
      or v_quantity <> round(v_quantity,6)
      or length(coalesce(v_lot,'')) > 80 then
      raise exception 'La cantidad, el depósito o el lote son inválidos';
    end if;
    if exists(select 1 from jsonb_array_elements(v_posted) as x(entry)
      where entry->>'item_id'=v_item_id::text) then
      raise exception 'Cada producto puede figurar una sola vez por venta';
    end if;
    select * into v_item from public.stock_items
      where empresa_id=p_company and id=v_item_id and activo
        and tipo_item='producto_terminado' for share;
    if not found then raise exception 'El producto está inactivo o no es terminado'; end if;
    select * into v_res from private.sale_resolve_price(p_company,p_customer,v_item_id);
    if v_res.price is null then
      raise exception 'Definí el precio de venta de %',v_item.nombre;
    end if;
    select s.descuento_maximo_porcentaje into v_cap from public.ventas_precios_config s where s.empresa_id=p_company;
    v_cap := coalesce(v_cap,0);
    v_disc := coalesce(nullif(btrim(v_line->>'discount_percent'),'')::numeric,0);
    v_reason := nullif(btrim(v_line->>'discount_reason'),'');
    if v_disc = 0 then v_reason := null; end if;
    if v_disc < 0 or v_disc >= 100 or v_disc <> round(v_disc,2) then
      raise exception 'El descuento de % es inválido',v_item.nombre;
    end if;
    if length(coalesce(v_reason,'')) > 200 then
      raise exception 'El motivo del descuento es demasiado largo';
    end if;
    if v_disc > v_cap then
      if private.get_user_role(p_company) is distinct from 'administrador' then
        raise exception 'El descuento de % supera el máximo permitido (% %%)',v_item.nombre,v_cap;
      end if;
      if length(regexp_replace(coalesce(v_reason,''),'[^[:alnum:]]','','g')) < 3 then
        raise exception 'Indicá el motivo del descuento de %',v_item.nombre;
      end if;
    end if;
    v_base := v_res.price;
    if v_disc > 0 and round(v_base*(1-v_disc/100),2) <= 0 then
      raise exception 'El descuento de % deja el precio en cero',v_item.nombre;
    end if;
    if (v_line->>'expected_unit_price') is null
      or (v_line->>'expected_unit_price')::numeric <> round(v_base*(1-v_disc/100),2) then
      raise exception 'El precio de % cambió. Actualizá la pantalla y revisá la venta',v_item.nombre;
    end if;
    select simbolo into v_unit_symbol from public.stock_unidades
      where empresa_id=p_company and id=v_item.unidad_id;
    v_warehouse_code := '';
    if v_usa_stock then
      select codigo into v_warehouse_code from public.stock_depositos
        where empresa_id=p_company and id=v_warehouse and activo for share;
      if not found then raise exception 'Elegí un depósito activo'; end if;
    end if;
    v_unit_price := round(v_base*(1-v_disc/100),2);
    v_line_total := round(v_quantity*v_unit_price,2);
    v_total := v_total+v_line_total;
    if v_total >= 10000000000000000 then
      raise exception 'El total supera el máximo permitido';
    end if;
    select round(r.costo_estimado/r.cantidad,2) into v_cost
    from public.produccion_fabricaciones r where r.empresa_id=p_company and r.producto_id=v_item_id
    order by r.creado_en desc limit 1;
    v_cost := coalesce(v_cost,v_item.costo_unitario_referencia);
    v_posted := v_posted || jsonb_build_array(jsonb_build_object(
      'item_id',v_item_id,'warehouse_id',v_warehouse,'warehouse_code',v_warehouse_code,
      'item_code',v_item.codigo,'item_name',v_item.nombre,'unit_symbol',v_unit_symbol,
      'lot_code',v_lot,'quantity',v_quantity,'unit_price',v_unit_price,
      'line_total',v_line_total,'estimated_unit_cost',v_cost,
      'price_list_id',v_res.list_id,'list_unit_price',v_base,'discount_percent',v_disc,
      'discount_reason',v_reason,'tax_percent',v_res.tax_percent));
  end loop;
  insert into public.empresas_numeradores(empresa_id,documento) values(p_company,'venta') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero=proximo_numero+1
    where empresa_id=p_company and documento='venta' returning proximo_numero-1 into v_number;
  insert into public.ventas(id,empresa_id,numero,solicitud_id,solicitud_datos,
    cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id)
  values(v_sale,p_company,v_number,p_request_id,v_payload,p_customer,
    v_customer.nombre,v_customer.identificacion_fiscal,btrim(p_note),v_total,auth.uid());
  -- Habilita solo los descuentos de esta venta (private.can_post_stock).
  perform pg_catalog.set_config('dromux.venta',v_sale::text,true);
  v_line_no := 0;
  for v_post in select value from jsonb_array_elements(v_posted) loop
    v_line_no := v_line_no+1;
    v_operation := null;
    if v_usa_stock then
      v_operation := public.post_stock_operation(p_company,(v_post->>'item_id')::uuid,
        (v_post->>'warehouse_id')::uuid,null,'egreso',(v_post->>'quantity')::numeric,
        'Venta '||v_sale::text,gen_random_uuid(),v_post->>'lot_code',null);
    end if;
    insert into public.ventas_lineas(empresa_id,venta_id,linea,item_id,item_codigo,item_nombre,
      unidad_simbolo,deposito_id,deposito_codigo,lote_codigo,cantidad,precio_unitario,
      total_linea,costo_unitario_estimado,operacion_stock_id,
      lista_precio_id,precio_unitario_lista,descuento_porcentaje,descuento_motivo,impuesto_porcentaje)
    values(p_company,v_sale,v_line_no,
      (v_post->>'item_id')::uuid,v_post->>'item_code',v_post->>'item_name',
      v_post->>'unit_symbol',(v_post->>'warehouse_id')::uuid,v_post->>'warehouse_code',
      v_post->>'lot_code',(v_post->>'quantity')::numeric,(v_post->>'unit_price')::numeric,
      (v_post->>'line_total')::numeric,(v_post->>'estimated_unit_cost')::numeric,
      v_operation,
      (v_post->>'price_list_id')::uuid,(v_post->>'list_unit_price')::numeric,
      (v_post->>'discount_percent')::numeric,v_post->>'discount_reason',
      (v_post->>'tax_percent')::numeric);
  end loop;
  perform pg_catalog.set_config('dromux.venta','',true);
  return v_sale;
end;
$function$;

CREATE OR REPLACE FUNCTION public.adjust_sale(p_company uuid, p_sale uuid, p_kind text, p_reason text, p_lines jsonb, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_existing public.ventas_ajustes%rowtype; v_sale public.ventas%rowtype;
  v_row public.ventas_lineas%rowtype; v_entry jsonb; v_adjustment uuid;
  v_quantity numeric; v_remaining numeric; v_credit numeric:=0;
  v_line_credit numeric; v_restock boolean; v_operation uuid; v_expiry date;
  v_expected integer; v_count integer:=0;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','gestionar') then
    raise exception 'Sin permiso para anular ventas ni recibir devoluciones' using errcode='42501'; end if;
  if p_kind not in ('anulacion','devolucion') or p_kind is null or p_sale is null
    or p_request_id is null or length(btrim(coalesce(p_reason,''))) not between 5 and 300
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) not between 1 and 40 then
    raise exception 'Indicá el motivo y los productos a devolver'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('receivable:'||p_company::text||':'||p_sale::text,0));
  select * into v_existing from public.ventas_ajustes
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id<>auth.uid() or v_existing.venta_id<>p_sale
      or v_existing.tipo<>p_kind or v_existing.motivo<>btrim(p_reason)
      or (select jsonb_agg(jsonb_build_object('line_no',l.venta_linea,
        'quantity',l.cantidad,'restock',l.reingresado) order by l.venta_linea)
          from public.ventas_ajustes_lineas l
          where l.empresa_id=p_company and l.ajuste_id=v_existing.id)
        is distinct from (
          select jsonb_agg(jsonb_build_object('line_no',(x.value->>'line_no')::smallint,
            'quantity',(x.value->>'quantity')::numeric,
            'restock',(x.value->>'restock')::boolean) order by (x.value->>'line_no')::smallint)
          from jsonb_array_elements(p_lines) x(value)) then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_existing.id;
  end if;
  select * into v_sale from public.ventas
    where empresa_id=p_company and id=p_sale and (v_autor is null or autor_id=v_autor);
  if not found then raise exception 'Venta inexistente'; end if;
  if exists(select 1 from public.ventas_ajustes
    where empresa_id=p_company and venta_id=p_sale and tipo='anulacion') then
    raise exception 'Esta venta ya está anulada'; end if;
  select count(*) into v_expected from public.ventas_lineas l
    where l.empresa_id=p_company and l.venta_id=p_sale
      and l.cantidad>coalesce((select sum(al.cantidad)
        from public.ventas_ajustes_lineas al
        where al.empresa_id=l.empresa_id and al.venta_id=l.venta_id
          and al.venta_linea=l.linea),0);
  if p_kind='anulacion' and jsonb_array_length(p_lines)<>v_expected then
    raise exception 'Para anular, devolvé todas las cantidades pendientes'; end if;
  insert into public.ventas_ajustes(empresa_id,venta_id,solicitud_id,tipo,motivo,
    credito_total,autor_id)
  values(p_company,p_sale,p_request_id,p_kind,btrim(p_reason),0,auth.uid())
  returning id into v_adjustment;
  -- Habilita solo los reingresos de esta devolución (private.can_post_stock).
  perform pg_catalog.set_config('dromux.venta_ajuste',v_adjustment::text,true);
  for v_entry in select value from jsonb_array_elements(p_lines) x(value) loop
    if jsonb_typeof(v_entry)<>'object' or coalesce(v_entry->>'line_no','') !~ '^[0-9]{1,2}$'
      or coalesce(v_entry->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,6})?$'
      or jsonb_typeof(v_entry->'restock')<>'boolean' then
      raise exception 'Revisá los productos y las cantidades devueltas'; end if;
    select * into v_row from public.ventas_lineas
      where empresa_id=p_company and venta_id=p_sale
        and linea=(v_entry->>'line_no')::smallint;
    if not found then raise exception 'Producto inexistente en la venta'; end if;
    v_quantity:=(v_entry->>'quantity')::numeric;
    v_restock:=(v_entry->>'restock')::boolean;
    select v_row.cantidad-coalesce(sum(al.cantidad),0) into v_remaining
      from public.ventas_ajustes_lineas al
      where al.empresa_id=p_company and al.venta_id=p_sale
        and al.venta_linea=v_row.linea;
    if v_quantity<=0 or v_quantity>v_remaining then
      raise exception 'La devolución supera la cantidad pendiente de %',v_row.item_nombre; end if;
    if p_kind='anulacion' and v_quantity<>v_remaining then
      raise exception 'La anulación debe incluir toda la cantidad pendiente'; end if;
    v_line_credit:=case when v_quantity=v_remaining then
      v_row.total_linea-coalesce((select sum(al.credito_importe)
        from public.ventas_ajustes_lineas al where al.empresa_id=p_company
          and al.venta_id=p_sale and al.venta_linea=v_row.linea),0)
      else round(v_quantity*v_row.precio_unitario,2) end;
    v_operation:=null;
    if v_restock then
      if v_row.operacion_stock_id is null then
        raise exception 'La venta de % no descontó stock: no hay nada para reingresar',v_row.item_nombre; end if;
      if not private.module_enabled(p_company,'stock') then
        raise exception 'La empresa no tiene el módulo Stock: registrá la devolución sin reingreso'; end if;
      if v_row.lote_codigo is not null then
        select vencimiento into v_expiry from public.stock_lotes
        where empresa_id=p_company and item_id=v_row.item_id
          and lower(codigo)=lower(v_row.lote_codigo);
      else v_expiry:=null; end if;
      v_operation:=public.post_stock_operation(p_company,v_row.item_id,
        v_row.deposito_id,null,'ingreso',v_quantity,
        'Devolución venta '||v_sale.numero::text,gen_random_uuid(),v_row.lote_codigo,v_expiry);
    end if;
    insert into public.ventas_ajustes_lineas(empresa_id,ajuste_id,venta_id,
      venta_linea,cantidad,credito_importe,reingresado,operacion_stock_id)
    values(p_company,v_adjustment,p_sale,v_row.linea,v_quantity,v_line_credit,
      v_restock,v_operation);
    v_credit:=v_credit+v_line_credit;
    v_count:=v_count+1;
  end loop;
  if p_kind='anulacion' and v_count<>v_expected then
    raise exception 'Faltan productos por anular'; end if;
  perform pg_catalog.set_config('dromux.venta_ajuste','',true);
  update public.ventas_ajustes set credito_total=v_credit
    where empresa_id=p_company and id=v_adjustment;
  return v_adjustment;
end;
$function$;

CREATE OR REPLACE FUNCTION public.issue_sale_delivery_note(p_company uuid, p_sale uuid, p_recipient text, p_note text, p_lines jsonb, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.ventas%rowtype;
  v_previous public.stock_remitos%rowtype;
  v_line public.ventas_lineas%rowtype;
  v_entry jsonb;
  v_payload jsonb;
  v_id uuid;
  v_number bigint;
  v_line_no integer := 0;
  v_quantity numeric;
  v_already numeric;
  v_returned numeric;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_entregas','crear') then
    raise exception 'Sin permiso para hacer remitos de ventas'
      using errcode = '42501'; end if;
  if p_sale is null or p_request is null
    or length(btrim(coalesce(p_recipient, ''))) not between 3 and 120
    or length(btrim(coalesce(p_note, ''))) not between 3 and 300
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Revisá la venta, el destinatario y los renglones'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('delivery:' || p_company::text || ':' || p_request::text, 0));
  v_payload := jsonb_build_object('kind', 'venta', 'sale', p_sale,
    'recipient', btrim(p_recipient), 'note', btrim(p_note), 'lines', p_lines);
  select * into v_previous from public.stock_remitos
    where empresa_id = p_company and solicitud_id = p_request;
  if found then
    if v_previous.autor_id <> auth.uid() or v_previous.solicitud_datos <> v_payload then
      raise exception 'Esta solicitud ya se usó con otros datos'; end if;
    return v_previous.id;
  end if;
  select * into v_sale from public.ventas
    where empresa_id = p_company and id = p_sale and (v_autor is null or autor_id=v_autor) for update;
  if not found then raise exception 'Venta inexistente'; end if;
  if exists (select 1 from public.ventas_ajustes a
    where a.empresa_id = p_company and a.venta_id = p_sale and a.tipo = 'anulacion') then
    raise exception 'Una venta anulada no puede generar nuevos remitos'; end if;
  perform 1 from public.empresas where id = p_company and activo for share;
  if not found then raise exception 'La empresa está suspendida'; end if;
  insert into public.empresas_numeradores(empresa_id,documento) values (p_company,'remito')
    on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_company and documento = 'remito' returning proximo_numero - 1 into v_number;
  insert into public.stock_remitos(empresa_id, numero, solicitud_id,
    solicitud_datos, tipo, venta_id, destinatario, nota, autor_id)
  values (p_company, v_number, p_request, v_payload, 'venta', p_sale,
    btrim(p_recipient), btrim(p_note), auth.uid()) returning id into v_id;
  for v_entry in select value from jsonb_array_elements(p_lines) x(value) loop
    v_line_no := v_line_no + 1;
    if jsonb_typeof(v_entry) <> 'object' then
      raise exception 'Renglón de venta inválido'; end if;
    v_quantity := (v_entry ->> 'quantity')::numeric;
    if (v_entry ->> 'line_no') is null or v_quantity is null
      or v_quantity <= 0 or v_quantity >= 1000000000000
      or v_quantity <> round(v_quantity, 6) then
      raise exception 'Revisá las cantidades entregadas'; end if;
    select * into v_line from public.ventas_lineas
      where empresa_id = p_company and venta_id = p_sale
        and linea = (v_entry ->> 'line_no')::smallint;
    if not found then raise exception 'Producto no incluido en la venta'; end if;
    if exists (select 1 from public.stock_remitos_lineas l
      where l.empresa_id = p_company and l.remito_id = v_id
        and l.venta_linea = v_line.linea) then
      raise exception 'Cada producto de la venta puede figurar una vez por remito'; end if;
    select coalesce(sum(l.cantidad), 0) into v_already
      from public.stock_remitos_lineas l
      join public.stock_remitos d on d.empresa_id = l.empresa_id and d.id = l.remito_id
      where d.empresa_id = p_company and d.venta_id = p_sale
        and d.estado = 'emitido' and l.venta_linea = v_line.linea;
    select coalesce(sum(a.cantidad), 0) into v_returned
      from public.ventas_ajustes_lineas a
      where a.empresa_id = p_company and a.venta_id = p_sale
        and a.venta_linea = v_line.linea;
    if v_quantity > v_line.cantidad - v_returned - v_already then
      raise exception 'Esta entrega supera el saldo disponible del producto vendido'; end if;
    insert into public.stock_remitos_lineas(empresa_id, remito_id, linea,
      item_id, item_codigo, item_nombre, unidad_simbolo, deposito_id, deposito_nombre,
      lote_codigo, cantidad, operacion_stock_id, venta_id, venta_linea)
    values (p_company, v_id, v_line_no, v_line.item_id, v_line.item_codigo,
      v_line.item_nombre, v_line.unidad_simbolo, v_line.deposito_id,
      v_line.deposito_codigo, v_line.lote_codigo, v_quantity,
      v_line.operacion_stock_id, p_sale, v_line.linea);
  end loop;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.void_delivery_note(p_company uuid, p_note uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_note public.stock_remitos%rowtype;
  v_line public.stock_remitos_lineas%rowtype;
  v_operation uuid;
  v_event uuid;
  v_expiry date;
  v_stock boolean := private.has_permission(p_company, 'stock', 'crear')
    and private.has_permission(p_company, 'stock', 'eliminar');
  v_ventas boolean := private.has_permission(p_company,'ventas_entregas','gestionar');
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not (v_stock or v_ventas) then
    raise exception 'Necesitás permiso para anular entregas'
      using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 5 and 300 then
    raise exception 'Escribí un motivo de al menos cinco caracteres'; end if;
  select * into v_note from public.stock_remitos
    where empresa_id = p_company and id = p_note for update;
  if not found then raise exception 'Remito inexistente'; end if;
  -- El remito de una venta se anula con permisos de Ventas; los demás, con los de Stock.
  if v_note.tipo = 'venta' then
    if not v_ventas or not exists (select 1 from public.ventas s
      where s.empresa_id = p_company and s.id = v_note.venta_id and (v_autor is null or s.autor_id=v_autor)) then
      raise exception 'Sin permiso para anular remitos de esta venta' using errcode = '42501'; end if;
  elsif not v_stock then
    raise exception 'Necesitás permiso para anular entregas y reingresar stock' using errcode = '42501';
  end if;
  if v_note.estado = 'anulado' then
    if v_note.motivo_anulacion <> btrim(p_reason) then
      raise exception 'El remito ya fue anulado con otro motivo'; end if;
    return v_note.id;
  end if;
  if v_note.tipo = 'venta' then
    update public.stock_remitos set estado = 'anulado',
      motivo_anulacion = btrim(p_reason), anulado_en = clock_timestamp()
      where empresa_id = p_company and id = p_note;
    return p_note;
  end if;
  if v_note.tipo = 'produccion' then
    if not private.has_permission(p_company,'produccion_ordenes','editar') then
      raise exception 'Necesitás permiso para devolver insumos de producción'
        using errcode = '42501'; end if;
    perform 1 from public.produccion_ordenes
      where empresa_id = p_company and id = v_note.orden_id
        and estado = 'en_proceso' for update;
    if not found then
      raise exception 'La fabricación ya fue cerrada. No se puede anular esta entrega'; end if;
  end if;
  for v_line in select * from public.stock_remitos_lineas
    where empresa_id = p_company and remito_id = p_note order by linea loop
    if v_note.tipo = 'produccion' then
      if exists(select 1 from public.produccion_ordenes_eventos e
        where e.empresa_id = p_company and e.entrega_id = v_line.evento_produccion_id) then
        raise exception 'Ya se devolvió parte de esta entrega. Ajustá la orden manualmente';
      end if;
      v_event := public.return_production_material(p_company, v_note.orden_id,
        v_line.evento_produccion_id, v_line.cantidad,
        'Anulación remito Nº ' || v_note.numero || ' · ' || left(btrim(p_reason), 245),
        gen_random_uuid());
      select operacion_stock_id into v_operation from public.produccion_ordenes_eventos
        where empresa_id = p_company and id = v_event;
    else
      v_event := null;
      v_expiry := null;
      if v_line.lote_codigo is not null then
        select l.vencimiento into v_expiry from public.stock_lotes l
          where l.empresa_id = p_company and l.item_id = v_line.item_id
            and lower(l.codigo) = lower(v_line.lote_codigo);
        if not found then raise exception 'No se encuentra el lote de origen'; end if;
      end if;
      v_operation := public.post_stock_operation(p_company, v_line.item_id,
        v_line.deposito_id, null, 'ingreso', v_line.cantidad,
        'Anulación remito Nº ' || v_note.numero || ' · ' || left(btrim(p_reason), 245),
        gen_random_uuid(), v_line.lote_codigo, v_expiry);
    end if;
    insert into public.stock_remitos_reversiones(empresa_id, remito_id, linea,
      operacion_stock_id, evento_produccion_id)
    values (p_company, p_note, v_line.linea, v_operation, v_event);
  end loop;
  update public.stock_remitos set estado = 'anulado',
    motivo_anulacion = btrim(p_reason), anulado_en = clock_timestamp()
    where empresa_id = p_company and id = p_note;
  return p_note;
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_sale_payment(p_company uuid, p_sale uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text, p_note text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.ventas_cobros%rowtype;
  v_sale public.ventas%rowtype;
  v_paid numeric;
  v_payment uuid;
  v_reference text := btrim(p_reference);
  v_note text := btrim(p_note);
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','crear') then
    raise exception 'Sin permiso para registrar cobros' using errcode='42501';
  end if;
  if p_sale is null or p_request_id is null or p_amount is null or p_amount <= 0
    or p_amount >= 10000000000000000 or p_amount <> round(p_amount,2)
    or p_method is null or p_method not in ('efectivo','transferencia','tarjeta','cheque','otro')
    or p_paid_on is null or v_reference is null or length(v_reference) > 100
    or v_note is null or length(v_note) > 500 then
    raise exception 'Revisá monto, fecha, medio de pago y referencia';
  end if;
  -- Bloquea cobros y anulaciones de una misma venta, también si hay dos operadores.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('receivable:'||p_company::text||':'||p_sale::text,0));
  select * into v_existing from public.ventas_cobros
  where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id <> auth.uid() or v_existing.venta_id <> p_sale
      or v_existing.importe <> p_amount or v_existing.medio_pago <> p_method
      or v_existing.fecha_pago <> p_paid_on or v_existing.referencia <> v_reference
      or v_existing.nota <> v_note then
      raise exception 'La solicitud ya fue utilizada con otros datos';
    end if;
    return v_existing.id;
  end if;
  select * into v_sale from public.ventas
    where empresa_id=p_company and id=p_sale and (v_autor is null or autor_id=v_autor);
  if not found then raise exception 'Venta inexistente'; end if;
  select coalesce(sum(p.importe),0) into v_paid from public.ventas_cobros p
  where p.empresa_id=p_company and p.venta_id=p_sale
    and not exists(select 1 from public.ventas_cobros_reversiones r
      where r.empresa_id=p.empresa_id and r.cobro_id=p.id);
  if p_amount > v_sale.total-v_paid then
    raise exception 'El cobro supera el saldo pendiente de la venta';
  end if;
  insert into public.ventas_cobros(empresa_id,venta_id,solicitud_id,importe,medio_pago,
    fecha_pago,referencia,nota,autor_id)
  values(p_company,p_sale,p_request_id,p_amount,p_method,
    p_paid_on,v_reference,v_note,auth.uid()) returning id into v_payment;
  return v_payment;
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_sale_payment_to_account(p_company uuid, p_sale uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text, p_note text, p_request_id uuid, p_account uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_saved uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','crear')
    or not private.has_permission(p_company,'finanzas','crear') then
    raise exception 'Sin permiso para registrar cobros en una cuenta' using errcode='42501'; end if;
  perform 1 from public.finanzas_cuentas where empresa_id=p_company and id=p_account and activo;
  if not found then raise exception 'Elegí una cuenta activa'; end if;
  v_id := public.post_sale_payment(p_company,p_sale,p_amount,p_method,p_paid_on,
    p_reference,p_note,p_request_id);
  select cuenta_id into v_saved from public.finanzas_cobros_cuentas
    where empresa_id=p_company and cobro_id=v_id;
  if found and v_saved<>p_account then raise exception 'Este cobro ya pertenece a otra cuenta'; end if;
  insert into public.finanzas_cobros_cuentas(empresa_id,cobro_id,cuenta_id,autor_id)
  values(p_company,v_id,p_account,auth.uid()) on conflict do nothing;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_sale_with_payment(p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_payment_request_id uuid, p_payment_mode text, p_amount numeric, p_method text, p_account uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_sale uuid; v_total numeric; v_previous public.ventas_cobros_antiduplicado%rowtype;
begin
  if p_payment_mode not in ('pendiente','parcial','pagado') or p_payment_mode is null then
    raise exception 'Elegí cómo quedará el cobro de la venta'; end if;
  if p_payment_mode='pendiente' then
    if p_amount is not null or p_method is not null or p_account is not null
      or p_payment_request_id is not null then
      raise exception 'La venta pendiente no debe incluir datos de cobro'; end if;
  else
    if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','crear') then
      raise exception 'Necesitás permiso para registrar cobros' using errcode='42501'; end if;
    if p_payment_request_id is null or p_amount is null or p_amount<=0
      or p_amount<>round(p_amount,2)
      -- Quien no maneja cuentas de Finanzas cobra sin elegirla; después se asigna.
      or (p_account is null and private.has_permission(p_company,'finanzas','crear'))
      or p_method is null
      or p_method not in ('efectivo','transferencia','tarjeta','cheque','otro') then
      raise exception 'Indicá monto, medio de pago y cuenta'; end if;
    if p_account is not null then
      perform 1 from public.finanzas_cuentas a
        where a.empresa_id=p_company and a.id=p_account and a.activo
          and (p_method<>'efectivo' or a.tipo='caja');
      if not found then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
    end if;
  end if;
  -- La función original comprueba idempotencia, precios y stock en la misma transacción.
  v_sale:=public.post_sale(p_company,p_customer,p_note,p_lines,p_request_id);
  select * into v_previous from public.ventas_cobros_antiduplicado
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_previous.autor_id<>auth.uid() or v_previous.venta_id<>v_sale
      or v_previous.solicitud_cobro_id is distinct from p_payment_request_id
      or v_previous.modo_pago<>p_payment_mode
      or v_previous.importe is distinct from p_amount
      or v_previous.medio_pago is distinct from p_method
      or v_previous.cuenta_id is distinct from p_account then
      raise exception 'Esta solicitud ya se usó con otra forma de cobro'; end if;
    return v_sale;
  end if;
  select total into v_total from public.ventas where empresa_id=p_company and id=v_sale;
  if p_payment_mode<>'pendiente' then
    if p_amount>v_total or (p_payment_mode='pagado' and p_amount<>v_total)
      or (p_payment_mode='parcial' and p_amount>=v_total) then
      raise exception 'El cobro no coincide con el total de la venta'; end if;
  end if;
  insert into public.ventas_cobros_antiduplicado(empresa_id,solicitud_id,venta_id,solicitud_cobro_id,
    modo_pago,importe,medio_pago,cuenta_id,autor_id)
  values(p_company,p_request_id,v_sale,p_payment_request_id,p_payment_mode,
    p_amount,p_method,p_account,auth.uid());
  if p_payment_mode<>'pendiente' and p_account is null then
    perform public.post_sale_payment(p_company,v_sale,p_amount,p_method,
      (now() at time zone 'America/Argentina/Buenos_Aires')::date,
      '','Cobro al registrar la venta',p_payment_request_id);
  elsif p_payment_mode<>'pendiente' then
    perform public.post_sale_payment_to_account(p_company,v_sale,p_amount,p_method,
      (now() at time zone 'America/Argentina/Buenos_Aires')::date,
      '','Cobro al registrar la venta',p_payment_request_id,p_account);
  end if;
  return v_sale;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_sale_payment(p_company uuid, p_payment uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.ventas_cobros%rowtype;
  v_id uuid;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','gestionar') then
    raise exception 'Sin permiso para anular cobros' using errcode='42501';
  end if;
  if p_payment is null or p_reason is null or length(btrim(p_reason)) not between 5 and 300 then
    raise exception 'Indicá un motivo de anulación de al menos cinco caracteres';
  end if;
  select p.* into v_payment from public.ventas_cobros p
    join public.ventas s on s.empresa_id=p.empresa_id and s.id=p.venta_id
    where p.empresa_id=p_company and p.id=p_payment and (v_autor is null or s.autor_id=v_autor);
  if not found then raise exception 'Cobro inexistente'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('receivable:'||p_company::text||':'||v_payment.venta_id::text,0));
  -- Si entró en una caja o banco, anularlo cambia ese saldo.
  if not private.has_permission(p_company,'finanzas','editar')
    and exists(select 1 from public.finanzas_cobros_cuentas
      where empresa_id=p_company and cobro_id=p_payment) then
    raise exception 'Este cobro ya entró en una cuenta: lo anula alguien con permiso de Finanzas'
      using errcode='42501'; end if;
  if exists(select 1 from public.ventas_cobros_reversiones
    where empresa_id=p_company and cobro_id=p_payment) then
    raise exception 'Este cobro ya fue anulado';
  end if;
  insert into public.ventas_cobros_reversiones(empresa_id,venta_id,cobro_id,motivo,autor_id)
  values(p_company,v_payment.venta_id,p_payment,btrim(p_reason),auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.refund_sale_credit(p_company uuid, p_sale uuid, p_account uuid, p_amount numeric, p_reason text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_existing public.ventas_reintegros%rowtype; v_available numeric;
  v_entry uuid; v_id uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','crear')
    or not private.has_permission(p_company,'finanzas','ver')
    or not private.has_permission(p_company,'ventas_cobranzas','gestionar') then
    raise exception 'Sin permiso para registrar devoluciones de dinero' using errcode='42501'; end if;
  if p_sale is null or p_account is null or p_request_id is null or p_amount is null
    or p_amount<=0 or p_amount<>round(p_amount,2)
    or length(btrim(coalesce(p_reason,''))) not between 5 and 240 then
    raise exception 'Indicá cuenta, importe y motivo del reintegro'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('receivable:'||p_company::text||':'||p_sale::text,0));
  select * into v_existing from public.ventas_reintegros
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id<>auth.uid() or v_existing.venta_id<>p_sale
      or v_existing.cuenta_id<>p_account or v_existing.importe<>p_amount
      or v_existing.motivo<>btrim(p_reason) then
      raise exception 'Esta solicitud ya se usó con otros datos'; end if;
    return v_existing.id;
  end if;
  select b.credit_due into v_available from public.sale_credit_balance(p_company,p_sale) b;
  if v_available is null or p_amount>v_available then
    raise exception 'El reintegro supera el crédito disponible'; end if;
  v_entry:=public.post_treasury_entry(p_company,p_account,'egreso',p_amount,
    null,'Reintegro venta '||p_sale::text,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date,p_request_id,null);
  insert into public.ventas_reintegros(empresa_id,venta_id,solicitud_id,cuenta_id,
    movimiento_finanzas_id,importe,motivo,autor_id)
  values(p_company,p_sale,p_request_id,p_account,v_entry,p_amount,btrim(p_reason),auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sale_credit_balance(p_company uuid, p_sale uuid)
 RETURNS TABLE(net_total numeric, paid numeric, refunded numeric, credit_due numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','ver') then
    raise exception 'Sin permiso para consultar saldos' using errcode='42501'; end if;
  return query select greatest(0,s.total-coalesce((select sum(a.credito_total)
      from public.ventas_ajustes a where a.empresa_id=p_company and a.venta_id=p_sale),0)),
    coalesce((select sum(p.importe) from public.ventas_cobros p
      where p.empresa_id=p_company and p.venta_id=p_sale and not exists(
        select 1 from public.ventas_cobros_reversiones r
        where r.empresa_id=p.empresa_id and r.cobro_id=p.id)),0),
    coalesce((select sum(f.importe) from public.ventas_reintegros f
      where f.empresa_id=p_company and f.venta_id=p_sale),0),
    greatest(0,
      coalesce((select sum(p.importe) from public.ventas_cobros p
        where p.empresa_id=p_company and p.venta_id=p_sale and not exists(
          select 1 from public.ventas_cobros_reversiones r
          where r.empresa_id=p.empresa_id and r.cobro_id=p.id)),0)
      - greatest(0,s.total-coalesce((select sum(a.credito_total)
        from public.ventas_ajustes a where a.empresa_id=p_company and a.venta_id=p_sale),0))
      - coalesce((select sum(f.importe) from public.ventas_reintegros f
        where f.empresa_id=p_company and f.venta_id=p_sale),0))
  from public.ventas s where s.empresa_id=p_company and s.id=p_sale
    and (v_autor is null or s.autor_id=v_autor);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sale_receivables(p_company uuid, p_page integer DEFAULT 0, p_search text DEFAULT ''::text)
 RETURNS TABLE(sale_id uuid, sale_number bigint, customer_name text, total numeric, paid numeric, outstanding numeric, created_at timestamp with time zone, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_cobranzas','ver') then
    raise exception 'Sin permiso para ver cobros a clientes' using errcode='42501'; end if;
  if p_page is null or p_page<0 or p_page>100000
    or length(coalesce(p_search,''))>100 then
    raise exception 'Página o búsqueda inválida'; end if;
  return query with amounts as (
    select p.venta_id,sum(p.importe) paid_amount from public.ventas_cobros p
    where p.empresa_id=p_company and not exists(
      select 1 from public.ventas_cobros_reversiones r
      where r.empresa_id=p.empresa_id and r.cobro_id=p.id)
    group by p.venta_id
  ), credits as (
    select a.venta_id,sum(a.credito_total) credit_amount
    from public.ventas_ajustes a where a.empresa_id=p_company group by a.venta_id
  ), filtered as (
    select s.id,s.numero,s.cliente_nombre,
      greatest(0,s.total-coalesce(c.credit_amount,0)) net,
      coalesce(a.paid_amount,0) paid_amount,s.creado_en
    from public.ventas s
    left join amounts a on a.venta_id=s.id
    left join credits c on c.venta_id=s.id
    where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor) and (btrim(coalesce(p_search,''))=''
      or s.cliente_nombre ilike '%'||btrim(p_search)||'%'
      or s.numero::text ilike '%'||btrim(p_search)||'%')
  )
  select f.id,f.numero,f.cliente_nombre,f.net,f.paid_amount,
    greatest(0,f.net-f.paid_amount),f.creado_en,count(*) over()
  from filtered f order by f.creado_en desc,f.id desc
  limit 25 offset p_page*25;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_quote(p_company uuid, p_customer uuid, p_name text, p_tax_id text, p_email text, p_phone text, p_address text, p_valid_until date, p_note text, p_show_tax boolean, p_lines jsonb, p_request_id uuid, p_tax_included boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_payload jsonb; v_existing public.ventas_presupuestos%rowtype; v_customer public.ventas_clientes%rowtype;
  v_name text; v_tax_id text; v_email text; v_phone text; v_address text;
  v_line jsonb; v_item public.stock_items%rowtype; v_res record; v_unit_symbol text;
  v_qty numeric; v_disc numeric; v_reason text; v_cap numeric; v_unit numeric; v_total numeric;
  v_lines jsonb := '[]'::jsonb; v_seen uuid[] := '{}'; v_n smallint := 0;
  v_net numeric := 0; v_tax numeric := 0; v_breakdown jsonb; v_id uuid := gen_random_uuid(); v_number bigint;
  v_label text; v_item_id uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','crear')
     or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Necesitás permiso para crear presupuestos' using errcode = '42501';
  end if;
  if p_request_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Revisá los productos del presupuesto (entre 1 y 200)';
  end if;
  if coalesce(p_show_tax, true) and coalesce(p_tax_included, false) then
    raise exception 'Elegí mostrar el IVA discriminado o sumarlo sin discriminar, no las dos cosas';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('quote:' || p_company::text || ':' || p_request_id::text, 0));
  v_payload := jsonb_build_object('customer', p_customer, 'name', btrim(coalesce(p_name, '')),
    'tax_id', btrim(coalesce(p_tax_id, '')), 'email', btrim(coalesce(p_email, '')),
    'phone', btrim(coalesce(p_phone, '')), 'address', btrim(coalesce(p_address, '')),
    'valid_until', p_valid_until, 'note', btrim(coalesce(p_note, '')),
    'show_tax', coalesce(p_show_tax, true), 'lines', p_lines)
    || case when coalesce(p_tax_included, false) then jsonb_build_object('tax_included', true) else '{}'::jsonb end;
  select * into v_existing from public.ventas_presupuestos where empresa_id = p_company and solicitud_id = p_request_id;
  if found then
    if v_existing.creado_por <> auth.uid() or v_existing.solicitud_datos <> v_payload then
      raise exception 'Esta solicitud ya se utilizó con otros datos';
    end if;
    return v_existing.id;
  end if;
  -- Estas validaciones van DESPUÉS de la idempotencia: un reintento tardío devuelve el presupuesto ya creado.
  if p_valid_until is null or p_valid_until < v_today or p_valid_until > v_today + 365 then
    raise exception 'La vigencia debe estar entre hoy y un año';
  end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Las condiciones son demasiado largas'; end if;
  perform 1 from public.empresas where id = p_company and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;

  if p_customer is not null then
    select * into v_customer from public.ventas_clientes
    where empresa_id = p_company and id = p_customer and activo for share;
    if not found then raise exception 'Elegí un cliente activo'; end if;
    v_name := v_customer.nombre; v_tax_id := v_customer.identificacion_fiscal; v_email := v_customer.email;
    v_phone := v_customer.telefono; v_address := v_customer.direccion;
  else
    v_name := btrim(coalesce(p_name, '')); v_tax_id := btrim(coalesce(p_tax_id, ''));
    v_email := btrim(coalesce(p_email, '')); v_phone := btrim(coalesce(p_phone, ''));
    v_address := btrim(coalesce(p_address, ''));
    if length(v_name) not between 2 and 160 or length(v_tax_id) > 30 or length(v_email) > 160
       or length(v_phone) > 40 or length(v_address) > 240 then
      raise exception 'Indicá el nombre del interesado (hasta 160 caracteres) y revisá sus datos';
    end if;
  end if;

  select coalesce(s.descuento_maximo_porcentaje, 0) into v_cap from (select 1) x
  left join public.ventas_precios_config s on s.empresa_id = p_company;

  -- Se conserva el orden en que se cargaron las líneas (es el orden que ve el cliente en el PDF).
  for v_line in select t.value from jsonb_array_elements(p_lines) with ordinality as t(value, ord) order by t.ord loop
    v_n := v_n + 1;
    begin
      v_qty := (v_line ->> 'quantity')::numeric;
    exception when others then v_qty := null;
    end;
    if v_qty is null or v_qty <= 0 or v_qty >= 1000000000000 or v_qty <> round(v_qty, 6) then
      raise exception 'La cantidad de la línea % es inválida', v_n;
    end if;
    begin
      v_item_id := (v_line ->> 'item_id')::uuid;
    exception when others then v_item_id := null;
    end;
    select * into v_item from public.stock_items
    where empresa_id = p_company and id = v_item_id and activo and tipo_item = 'producto_terminado';
    if v_item_id is null or not found then raise exception 'La línea % tiene un producto inactivo o que no es terminado', v_n; end if;
    if v_item.id = any (v_seen) then raise exception 'Cada producto puede figurar una sola vez'; end if;
    v_seen := v_seen || v_item.id;
    select * into v_res from private.sale_resolve_price(p_company, p_customer, v_item.id);
    if v_res.price is null or v_res.price <= 0 then raise exception 'Definí el precio de venta de %', v_item.nombre; end if;

    begin
      v_disc := coalesce(nullif(btrim(v_line ->> 'discount_percent'), '')::numeric, 0);
    exception when others then v_disc := -1;
    end;
    v_reason := nullif(btrim(v_line ->> 'discount_reason'), '');
    if v_disc = 0 then v_reason := null; end if;
    if v_disc < 0 or v_disc >= 100 or v_disc <> round(v_disc, 2) then
      raise exception 'El descuento de % es inválido', v_item.nombre;
    end if;
    if length(coalesce(v_reason, '')) > 200 then raise exception 'El motivo del descuento es demasiado largo'; end if;
    if v_disc > v_cap then
      if private.get_user_role(p_company) is distinct from 'administrador' then
        raise exception 'El descuento de % supera el máximo permitido (% %%)', v_item.nombre, v_cap;
      end if;
      if length(regexp_replace(coalesce(v_reason, ''), '[^[:alnum:]]', '', 'g')) < 3 then
        raise exception 'Indicá el motivo del descuento de %', v_item.nombre;
      end if;
    end if;
    v_unit := round(v_res.price * (1 - v_disc / 100), 2);
    if v_disc > 0 and v_unit <= 0 then raise exception 'El descuento de % deja el precio en cero', v_item.nombre; end if;
    v_total := round(v_qty * v_unit, 2);
    v_net := v_net + v_total;
    if v_net >= 10000000000000000 then raise exception 'El total supera el máximo permitido'; end if;
    select simbolo into v_unit_symbol from public.stock_unidades where empresa_id = p_company and id = v_item.unidad_id;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'item_id', v_item.id, 'item_code', v_item.codigo, 'item_name', v_item.nombre, 'unit_symbol', v_unit_symbol,
      'quantity', v_qty, 'price_list_id', v_res.list_id, 'list_unit_price', v_res.price,
      'discount_percent', v_disc, 'discount_reason', v_reason, 'unit_price', v_unit,
      'line_total', v_total, 'tax_percent', v_res.tax_percent));
  end loop;

  -- IVA por alícuota. Discriminado: sobre la base de cada alícuota. Sumado sin discriminar (consumidor final):
  -- línea por línea, para que los precios con IVA que ve el cliente sumen exactamente el total.
  select coalesce(jsonb_agg(jsonb_build_object('rate', g.rate, 'base', g.base, 'tax', g.tax) order by g.rate), '[]'::jsonb)
  into v_breakdown
  from (select (e ->> 'tax_percent')::numeric as rate, sum((e ->> 'line_total')::numeric) as base,
          case when coalesce(p_tax_included, false)
            then sum(round((e ->> 'line_total')::numeric * (e ->> 'tax_percent')::numeric / 100, 2))
            else round(sum((e ->> 'line_total')::numeric) * (e ->> 'tax_percent')::numeric / 100, 2) end as tax
        from jsonb_array_elements(v_lines) e group by 1) g;
  select coalesce(sum((b ->> 'tax')::numeric), 0) into v_tax from jsonb_array_elements(v_breakdown) b;
  if v_net + v_tax >= 10000000000000000 then raise exception 'El total supera el máximo permitido'; end if;

  insert into public.empresas_numeradores(empresa_id,documento) values (p_company,'presupuesto') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
  where empresa_id = p_company and documento = 'presupuesto' returning proximo_numero - 1 into v_number;
  -- Si el perfil guarda un identificador en vez de un nombre, se muestra "Usuario".
  select coalesce(nullif(btrim(case when p.nombre ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    then null else p.nombre end), ''), 'Usuario') into v_label
  from (select 1) x left join public.ajustes_perfiles p on p.id = auth.uid();
  v_label := coalesce(private.etiqueta_soporte(p_company, auth.uid()), v_label);

  insert into public.ventas_presupuestos(id, empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, cliente_email, cliente_telefono, cliente_direccion, vigente_hasta, nota, mostrar_impuesto,
    impuesto_incluido, total_neto, total_impuesto, total_bruto, impuestos_detalle, creado_por, creado_por_nombre)
  values (v_id, p_company, v_number, p_request_id, v_payload, p_customer, v_name, v_tax_id, v_email, v_phone,
    v_address, p_valid_until, btrim(coalesce(p_note, '')), coalesce(p_show_tax, true),
    coalesce(p_tax_included, false), v_net, v_tax,
    v_net + v_tax, v_breakdown, auth.uid(), coalesce(v_label, 'Usuario'));

  v_n := 0;
  for v_line in select value from jsonb_array_elements(v_lines) loop
    v_n := v_n + 1;
    insert into public.ventas_presupuestos_lineas(empresa_id, presupuesto_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo,
      cantidad, lista_precio_id, precio_unitario_lista, descuento_porcentaje, descuento_motivo, precio_unitario, total_linea,
      impuesto_porcentaje)
    values (p_company, v_id, v_n, (v_line ->> 'item_id')::uuid, v_line ->> 'item_code', v_line ->> 'item_name',
      v_line ->> 'unit_symbol', (v_line ->> 'quantity')::numeric, (v_line ->> 'price_list_id')::uuid,
      (v_line ->> 'list_unit_price')::numeric, (v_line ->> 'discount_percent')::numeric,
      v_line ->> 'discount_reason', (v_line ->> 'unit_price')::numeric, (v_line ->> 'line_total')::numeric,
      (v_line ->> 'tax_percent')::numeric);
  end loop;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_quote_detail(p_company uuid, p_quote uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_q public.ventas_presupuestos%rowtype;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  select * into v_q from public.ventas_presupuestos where empresa_id = p_company and id = p_quote
    and (v_autor is null or creado_por=v_autor);
  if not found then raise exception 'Presupuesto inexistente'; end if;
  return jsonb_build_object(
    'id', v_q.id, 'number', v_q.numero, 'customer_name', v_q.cliente_nombre, 'customer_tax_id', v_q.cliente_identificacion_fiscal,
    'customer_email', v_q.cliente_email, 'customer_phone', v_q.cliente_telefono,
    'customer_address', v_q.cliente_direccion, 'status', v_q.estado,
    'effective_status', case when v_q.estado = 'abierto' and v_q.vigente_hasta < v_today then 'vencido' else v_q.estado end,
    'valid_until', v_q.vigente_hasta, 'note', v_q.nota, 'show_tax', v_q.mostrar_impuesto, 'tax_included', v_q.impuesto_incluido, 'net_total', v_q.total_neto,
    'tax_total', v_q.total_impuesto, 'gross_total', v_q.total_bruto, 'tax_breakdown', v_q.impuestos_detalle,
    'created_at', v_q.creado_en, 'created_by_label', v_q.creado_por_nombre,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'line_no', l.linea, 'item_code', l.item_codigo, 'item_name', l.item_nombre, 'unit_symbol', l.unidad_simbolo,
        'quantity', l.cantidad, 'list_unit_price', l.precio_unitario_lista, 'discount_percent', l.descuento_porcentaje,
        'unit_price', l.precio_unitario, 'line_total', l.total_linea, 'tax_percent', l.impuesto_porcentaje,
        'line_gross', case when v_q.impuesto_incluido then round(l.total_linea * (1 + l.impuesto_porcentaje / 100), 2) end) order by l.linea)
      from public.ventas_presupuestos_lineas l where l.empresa_id = v_q.empresa_id and l.presupuesto_id = v_q.id), '[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_quotes_page(p_company uuid, p_search text DEFAULT ''::text, p_status text DEFAULT 'all'::text, p_page integer DEFAULT 0, p_size integer DEFAULT 25)
 RETURNS TABLE(id uuid, number bigint, customer_name text, customer_tax_id text, status text, effective_status text, valid_until date, net_total numeric, gross_total numeric, created_at timestamp with time zone, created_by_label text, line_count bigint, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_term text := lower(btrim(coalesce(p_search, ''))); v_size integer := least(greatest(coalesce(p_size, 25), 1), 100);
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('all', 'abierto', 'vencido', 'aceptado', 'rechazado', 'cancelado') then
    raise exception 'Filtro inválido';
  end if;
  return query
  select q.id, q.numero, q.cliente_nombre, q.cliente_identificacion_fiscal, q.estado,
    case when q.estado = 'abierto' and q.vigente_hasta < v_today then 'vencido' else q.estado end,
    q.vigente_hasta, q.total_neto, q.total_bruto, q.creado_en, q.creado_por_nombre,
    (select count(*) from public.ventas_presupuestos_lineas l where l.empresa_id = q.empresa_id and l.presupuesto_id = q.id),
    count(*) over ()
  from public.ventas_presupuestos q
  where q.empresa_id = p_company
    and (v_autor is null or q.creado_por=v_autor)
    and (v_term = '' or q.numero::text = v_term or position(v_term in lower(q.cliente_nombre)) > 0
         or position(v_term in lower(q.cliente_identificacion_fiscal)) > 0)
    and (p_status = 'all'
         or (p_status = 'vencido' and q.estado = 'abierto' and q.vigente_hasta < v_today)
         or (p_status = 'abierto' and q.estado = 'abierto' and q.vigente_hasta >= v_today)
         or (p_status in ('aceptado', 'rechazado', 'cancelado') and q.estado = p_status))
  order by q.creado_en desc, q.id
  limit v_size offset greatest(coalesce(p_page, 0), 0) * v_size;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_quote_status(p_company uuid, p_quote uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.ventas_presupuestos%rowtype;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','editar') then
    raise exception 'Sin permiso para cambiar presupuestos' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('abierto', 'aceptado', 'rechazado', 'cancelado') then
    raise exception 'Estado inválido';
  end if;
  select * into v_row from public.ventas_presupuestos where empresa_id = p_company and id = p_quote
    and (v_autor is null or creado_por=v_autor) for update;
  if not found then raise exception 'Presupuesto inexistente'; end if;
  if v_row.estado = p_status then return; end if;
  if p_status = 'aceptado' and v_row.vigente_hasta < (now() at time zone 'America/Argentina/Buenos_Aires')::date
     and private.get_user_role(p_company) is distinct from 'administrador' then
    raise exception 'El presupuesto está vencido: solo un administrador puede aceptarlo';
  end if;
  if v_row.estado <> 'abierto' and (p_status <> 'abierto'
     or private.get_user_role(p_company) is distinct from 'administrador') then
    raise exception 'Ese presupuesto ya está resuelto; solo un administrador puede reabrirlo';
  end if;
  update public.ventas_presupuestos set estado = p_status, estado_cambiado_en = clock_timestamp(), estado_cambiado_por = auth.uid()
  where empresa_id = p_company and id = p_quote;
  insert into public.ventas_presupuestos_estados(empresa_id, presupuesto_id, estado_anterior, estado_nuevo, cambiado_por)
  values (p_company, p_quote, v_row.estado, p_status, auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_sale_prices(p_company uuid, p_customer uuid, p_items uuid[])
 RETURNS TABLE(item_id uuid, net_price numeric, price_list_id uuid, list_name text, source text, tax_percent numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  if p_items is null or cardinality(p_items) > 200 then
    raise exception 'Consultá hasta 200 productos por vez';
  end if;
  return query
  select i.id, r.price, r.list_id, l.nombre, r.source, r.tax_percent
  from public.stock_items i
  cross join lateral private.sale_resolve_price(p_company, p_customer, i.id) r
  left join public.ventas_listas_precios l on l.empresa_id = p_company and l.id = r.list_id
  where i.empresa_id = p_company and i.id = any (p_items);
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_resolve_sale_price(p_company uuid, p_customer uuid, p_item uuid)
 RETURNS TABLE(net_price numeric, currency text, tax_percent numeric, gross_price numeric, price_list_id uuid, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  return query select r.price, 'ARS'::text, r.tax_percent,
    case when r.price is not null then round(r.price * (1 + r.tax_percent / 100), 2) end, r.list_id, r.source
  from private.sale_resolve_price(p_company, p_customer, p_item) r;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_sale_discount_policy(p_company uuid)
 RETURNS TABLE(max_discount_percent numeric, can_exceed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  return query select coalesce((select s.descuento_maximo_porcentaje from public.ventas_precios_config s
      where s.empresa_id = p_company), 0::numeric),
    (private.get_user_role(p_company) is not distinct from 'administrador'
      and private.has_permission(p_company,'ventas_pedidos','crear'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_price_list_rows(p_company uuid, p_list uuid, p_search text DEFAULT ''::text, p_only_missing boolean DEFAULT false, p_page integer DEFAULT 0, p_page_size integer DEFAULT 50)
 RETURNS TABLE(item_id uuid, code text, name text, unit_symbol text, net_price numeric, source text, tax_percent numeric, gross_price numeric, content_quantity numeric, content_unit_symbol text, price_per_content numeric, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_tax numeric; v_size integer; v_term text;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_precios','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ventas_listas_precios where empresa_id = p_company and id = p_list) then
    raise exception 'Lista inexistente';
  end if;
  select coalesce((select s.impuesto_porcentaje_predeterminado from public.ventas_precios_config s where s.empresa_id = p_company), 21)
    into v_tax;
  v_size := least(greatest(coalesce(p_page_size, 50), 1), 200);
  v_term := lower(btrim(coalesce(p_search, '')));
  return query
  select e.item_id, e.code, e.name, e.unit_symbol, e.net_price, e.source, coalesce(s.impuesto_porcentaje, v_tax),
    round(e.net_price * (1 + coalesce(s.impuesto_porcentaje, v_tax) / 100), 2), s.contenido_cantidad, cu.simbolo,
    case when s.contenido_cantidad is not null and e.net_price is not null
      then round(e.net_price / s.contenido_cantidad, 4) end,
    count(*) over ()
  from private.price_effective(p_company, p_list, v_term) e
  left join public.ventas_items_config s on s.empresa_id = p_company and s.item_id = e.item_id
  left join public.stock_unidades cu on cu.empresa_id = s.empresa_id and cu.id = s.contenido_unidad_id
  where (not coalesce(p_only_missing, false) or e.net_price is null)
  order by (e.net_price is null) desc, e.name, e.item_id
  limit v_size offset greatest(coalesce(p_page, 0), 0) * v_size;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_public_price_list(p_company uuid, p_search text DEFAULT ''::text)
 RETURNS TABLE(id uuid, code text, name text, unit_symbol text, price numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_precios','ver') then
    raise exception 'Sin permiso para consultar precios' using errcode='42501'; end if;
  if length(coalesce(p_search,''))>100 then raise exception 'Búsqueda demasiado larga'; end if;
  return query select i.id,i.codigo,i.nombre,u.simbolo,i.precio_venta_unitario
    from public.stock_items i join public.stock_unidades u
      on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    where i.empresa_id=p_company and i.activo and i.tipo_item='producto_terminado'
      and (p_search='' or i.codigo ilike '%'||p_search||'%'
        or i.nombre ilike '%'||p_search||'%')
    order by i.nombre,i.id limit 300;
end;
$function$;

CREATE OR REPLACE FUNCTION private.price_require_admin(p_company uuid, p_cost boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
     or not private.has_permission(p_company,'ventas_precios','editar')
     or (p_cost and not private.has_permission(p_company,'costos_produccion','ver')) then
    raise exception 'Sin permiso para cambiar precios' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.price_require_cost_view(p_company uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
     or not private.has_permission(p_company,'costos_produccion','ver')
     or not private.has_permission(p_company, 'items', 'ver')
     or not private.has_permission(p_company,'ventas_precios','ver') then
    raise exception 'Sin permiso para ver costos y márgenes' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_set_finished_product_price(p_company uuid, p_item uuid, p_price numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
    or not private.has_permission(p_company,'ventas_precios','editar') then
    raise exception 'Sin permiso para cambiar precios'
      using errcode='42501'; end if;
  if p_price is null or p_price<0 or p_price>=10000000000000000
    or p_price<>round(p_price,2) then
    raise exception 'Indicá un precio válido en pesos con dos decimales'; end if;
  update public.stock_items set precio_venta_unitario=p_price
    where empresa_id=p_company and id=p_item and activo
      and tipo_item='producto_terminado';
  if not found then raise exception 'Producto terminado inexistente o inactivo'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.prepare_item_import(p_company uuid, p_rows jsonb, p_existing uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row jsonb; v_index integer:=0; v_unit uuid; v_category uuid;
  v_code text; v_name text; v_type text; v_barcode text;
  v_cost numeric; v_price numeric; v_min numeric; v_lots boolean;
  v_infinite boolean; v_active boolean; v_description text;
  v_supplier uuid; v_fx_type uuid; v_usd numeric; v_rate numeric; v_matches integer;
  v_supplier_name text; v_fx_name text;
  v_result jsonb := '[]'::jsonb; v_codes text[] := '{}'; v_barcodes text[] := '{}';
begin
  if auth.uid() is null or not private.has_permission(p_company,'items',case when p_existing is null then 'crear' else 'editar' end) then
    raise exception 'No tenés permiso para importar ítems' using errcode='42501';
  end if;
  perform 1 from public.empresas where id=p_company and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array'
    or jsonb_array_length(p_rows) not between 1 and 200 then
    raise exception 'Importá entre 1 y 200 ítems por archivo';
  end if;
  if p_existing is not null and jsonb_array_length(p_rows)<>1 then
    raise exception 'La edición debe contener un solo ítem';
  end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_index:=v_index+1;
    if jsonb_typeof(v_row)<>'object' then
      raise exception 'Fila %: formato inválido',v_index+1;
    end if;
    v_code:=btrim(coalesce(v_row->>'codigo',''));
    v_name:=btrim(coalesce(v_row->>'nombre',''));
    v_type:=btrim(coalesce(v_row->>'tipo',''));
    v_barcode:=nullif(btrim(coalesce(v_row->>'codigo_barras','')),'');
    v_description:=btrim(coalesce(v_row->>'descripcion',''));
    if v_code !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$'
      or length(v_name) not between 2 and 160
      or v_type not in ('materia_prima','semielaborado','producto_terminado','insumo')
      or length(v_description)>1500
      or (v_barcode is not null and length(v_barcode) not between 4 and 80) then
      raise exception 'Fila %: revisá código, nombre, tipo, descripción y código de barras',v_index+1;
    end if;
    if coalesce(v_row->>'stock_minimo','') !~ '^\d+(\.\d{1,6})?$'
      or coalesce(v_row->>'costo_referencia_ars','') !~ '^\d+(\.\d{1,2})?$'
      and nullif(v_row->>'costo_referencia_ars','') is not null
      or coalesce(v_row->>'precio_venta_ars','') !~ '^\d+(\.\d{1,2})?$'
      and nullif(v_row->>'precio_venta_ars','') is not null then
      raise exception 'Fila %: números inválidos (usá punto decimal)',v_index+1;
    end if;
    v_min:=(v_row->>'stock_minimo')::numeric;
    v_cost:=nullif(v_row->>'costo_referencia_ars','')::numeric;
    v_price:=nullif(v_row->>'precio_venta_ars','')::numeric;
    if v_min>=1000000000000 or coalesce(v_cost,0)>=1000000000000
      or coalesce(v_price,0)>=1000000000000 then
      raise exception 'Fila %: importe o cantidad fuera de rango',v_index+1;
    end if;
    if coalesce(v_row->>'seguir_lotes','') not in ('true','false')
      or coalesce(v_row->>'stock_infinito','') not in ('true','false')
      or coalesce(v_row->>'activo','') not in ('true','false') then
      raise exception 'Fila %: usá SI o NO en las columnas de opciones',v_index+1;
    end if;
    v_lots:=(v_row->>'seguir_lotes')::boolean;
    v_infinite:=(v_row->>'stock_infinito')::boolean;
    v_active:=(v_row->>'activo')::boolean;
    if v_infinite and (v_lots or v_min<>0) then
      raise exception 'Fila %: stock infinito requiere sin lotes y stock mínimo cero',v_index+1;
    end if;
    if v_price is not null and (v_type<>'producto_terminado'
      or not private.has_permission(p_company,'ventas_precios','editar')) then
      raise exception 'Fila %: solo quien puede cambiar precios los carga, y solo en productos terminados',v_index+1;
    end if;
    v_supplier:=null; v_fx_type:=null; v_usd:=null; v_rate:=null;
    v_supplier_name:=nullif(btrim(coalesce(v_row->>'proveedor','')),'');
    v_fx_name:=nullif(btrim(coalesce(v_row->>'tipo_dolar','')),'');
    if nullif(btrim(coalesce(v_row->>'costo_usd','')),'') is not null then
      if btrim(v_row->>'costo_usd') !~ '^\d+(\.\d{1,2})?$' then
        raise exception 'Fila %: costo en dólares inválido, hasta dos decimales',v_index+1;
      end if;
      v_usd:=btrim(v_row->>'costo_usd')::numeric;
      if v_usd>=1000000000000 then raise exception 'Fila %: costo en dólares fuera de rango',v_index+1; end if;
      if v_fx_name is null then raise exception 'Fila %: indicá el tipo de dólar para el costo en dólares',v_index+1; end if;
    elsif v_fx_name is not null then
      raise exception 'Fila %: el tipo de dólar requiere un costo en dólares',v_index+1;
    end if;
    if v_fx_name is not null then
      select count(*), min(t.id::text)::uuid into v_matches,v_fx_type
        from public.finanzas_tipos_cambio t where t.empresa_id=p_company and t.activo
          and lower(btrim(t.nombre))=lower(v_fx_name);
      if v_matches<>1 then raise exception 'Fila %: el tipo de dólar no existe, está inactivo o su nombre es ambiguo',v_index+1; end if;
      v_rate:=private.current_fx_rate(p_company,v_fx_type);
      if v_rate is null then raise exception 'Fila %: cargá una cotización vigente para %',v_index+1,v_fx_name; end if;
      v_cost:=round(v_usd*v_rate,2);
      if v_cost>=1000000000000 then raise exception 'Fila %: costo convertido fuera de rango',v_index+1; end if;
    end if;
    if v_supplier_name is not null then
      if not private.has_permission(p_company,'compras_proveedores','editar') then
        raise exception 'Necesitás permiso para editar Compras para asociar proveedores' using errcode='42501';
      end if;
      select count(*),min(s.id::text)::uuid into v_matches,v_supplier from public.compras_proveedores s
        where s.empresa_id=p_company and s.activo and lower(btrim(s.nombre))=lower(v_supplier_name);
      if v_matches<>1 then raise exception 'Fila %: el proveedor no existe, está inactivo o su nombre es ambiguo',v_index+1; end if;
      if v_cost is null then raise exception 'Fila %: indicá un costo en pesos o dólares para asociar el proveedor',v_index+1; end if;
      if not v_active then raise exception 'Fila %: el ítem debe estar activo para asociar un proveedor',v_index+1; end if;
      if p_existing is not null and exists(select 1 from public.compras_proveedores_items q
        where q.empresa_id=p_company and q.item_id=p_existing and q.proveedor_id=v_supplier) then
        raise exception 'Este ítem ya está asociado al proveedor. Editá su precio en Compras';
      end if;
    end if;
    if v_type='materia_prima' and v_cost is null then
      raise exception 'Fila %: la materia prima necesita costo de referencia',v_index+1;
    end if;
    select u.id into v_unit from public.stock_unidades u
      where u.empresa_id=p_company and u.activo
        and lower(u.codigo)=lower(btrim(coalesce(v_row->>'unidad_codigo','')));
    if v_unit is null then
      raise exception 'Fila %: la unidad no existe o está inactiva',v_index+1;
    end if;
    v_category:=null;
    if nullif(btrim(coalesce(v_row->>'categoria_codigo','')),'') is not null then
      select c.id into v_category from public.stock_categorias c
        where c.empresa_id=p_company and c.activo
          and lower(c.codigo)=lower(btrim(v_row->>'categoria_codigo'));
      if v_category is null then
        raise exception 'Fila %: la categoría no existe o está inactiva',v_index+1;
      end if;
    end if;
    if exists (select 1 from public.stock_items i where i.empresa_id=p_company
      and i.id is distinct from p_existing and lower(i.codigo)=lower(v_code)) then
      raise exception 'Fila %: el código % ya existe o está repetido',v_index+1,v_code;
    end if;
    if v_barcode is not null and exists (select 1 from public.stock_items i
      where i.empresa_id=p_company and i.id is distinct from p_existing and i.codigo_barras=v_barcode) then
      raise exception 'Fila %: el código de barras % ya existe o está repetido',v_index+1,v_barcode;
    end if;
    if lower(v_code)=any(v_codes) or (v_barcode is not null and v_barcode=any(v_barcodes)) then
      raise exception 'Fila %: código o código de barras repetido en el archivo',v_index+1;
    end if;
    v_codes:=array_append(v_codes,lower(v_code));
    if v_barcode is not null then v_barcodes:=array_append(v_barcodes,v_barcode); end if;
    v_result:=v_result || jsonb_build_array(v_row || jsonb_build_object(
      'unit_id',v_unit,'category_id',v_category,'supplier_id',v_supplier,
      'exchange_type_id',v_fx_type,'cost_ars',v_cost,'cost_usd',v_usd,'exchange_rate',v_rate));
  end loop;
  return v_result;
end; $function$;

CREATE OR REPLACE FUNCTION public.save_company_profile(p_company uuid, p_legal_name text, p_tax_id text, p_tax_condition text, p_address text, p_phone text, p_email text, p_website text, p_logo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_head bytea;
begin
  if auth.uid() is null or private.get_user_role(p_company) is distinct from 'administrador'
     or not private.has_permission(p_company,'ventas_pedidos','editar') then
    raise exception 'Solo un administrador puede editar los datos de la empresa' using errcode = '42501';
  end if;
  if length(coalesce(p_legal_name, '')) > 160 or length(coalesce(p_tax_id, '')) > 30
     or length(coalesce(p_tax_condition, '')) > 60 or length(coalesce(p_address, '')) > 240
     or length(coalesce(p_phone, '')) > 40 or length(coalesce(p_email, '')) > 160
     or length(coalesce(p_website, '')) > 160 then
    raise exception 'Algún dato de la empresa es demasiado largo';
  end if;
  -- p_logo nulo = conservar el logo actual; '' = quitarlo.
  if coalesce(p_logo, '') <> '' then
    if p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' or length(p_logo) > 3000000 then
      raise exception 'El logo debe ser una imagen PNG, JPG o WebP de hasta 2 MB';
    end if;
    v_head := decode(substr(split_part(p_logo, ',', 2), 1, 16), 'base64');
    if not ((p_logo like 'data:image/png;%' and substring(v_head from 1 for 4) = '\x89504e47'::bytea)
         or (p_logo like 'data:image/jpeg;%' and substring(v_head from 1 for 3) = '\xffd8ff'::bytea)
         or (p_logo like 'data:image/webp;%' and substring(v_head from 1 for 4) = 'RIFF'::bytea
             and substring(v_head from 9 for 4) = 'WEBP'::bytea)) then
      raise exception 'El archivo del logo no es una imagen válida';
    end if;
  end if;
  insert into public.empresas_perfil(empresa_id, razon_social, identificacion_fiscal, condicion_fiscal, direccion, telefono, email,
    sitio_web, logo, actualizado_por)
  values (p_company, btrim(coalesce(p_legal_name, '')), btrim(coalesce(p_tax_id, '')),
    btrim(coalesce(p_tax_condition, '')), btrim(coalesce(p_address, '')), btrim(coalesce(p_phone, '')),
    btrim(coalesce(p_email, '')), btrim(coalesce(p_website, '')), coalesce(p_logo, ''), auth.uid())
  on conflict (empresa_id) do update set razon_social = excluded.razon_social, identificacion_fiscal = excluded.identificacion_fiscal,
    condicion_fiscal = excluded.condicion_fiscal, direccion = excluded.direccion, telefono = excluded.telefono,
    email = excluded.email, sitio_web = excluded.sitio_web,
    logo = case when p_logo is null then public.empresas_perfil.logo else excluded.logo end,
    actualizado_en = clock_timestamp(), actualizado_por = auth.uid();
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_company_profile(p_company uuid)
 RETURNS TABLE(legal_name text, tax_id text, tax_condition text, address text, phone text, email text, website text, logo_data text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not (private.has_permission(p_company,'ventas_pedidos','ver')
     or private.has_permission(p_company,'produccion_ordenes','ver')) then
    raise exception 'Sin acceso a los datos de la empresa' using errcode = '42501';
  end if;
  return query
  select coalesce(nullif(p.razon_social, ''), c.nombre), coalesce(p.identificacion_fiscal, ''), coalesce(p.condicion_fiscal, ''),
    coalesce(p.direccion, ''), coalesce(p.telefono, ''), coalesce(p.email, ''), coalesce(p.sitio_web, ''),
    coalesce(p.logo, '')
  from public.empresas c left join public.empresas_perfil p on p.empresa_id = c.id
  where c.id = p_company;
end;
$function$;

CREATE OR REPLACE FUNCTION public.empresa_logo_documentos(p_empresa uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not (
    private.has_permission(p_empresa,'stock_remitos','ver')
    or private.has_permission(p_empresa,'produccion_ordenes','ver')
    or private.has_permission(p_empresa,'compras_ordenes','ver')
    or private.has_permission(p_empresa,'ventas_pedidos','ver')
    or private.has_permission(p_empresa,'ventas_entregas','ver')) then
    raise exception 'Sin acceso a los documentos de la empresa' using errcode='42501';
  end if;
  return coalesce(
    (select nullif(c.logo,'') from public.produccion_documentos_config c where c.empresa_id=p_empresa),
    (select nullif(p.logo,'') from public.empresas_perfil p where p.empresa_id=p_empresa),
    '');
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_dashboard(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb:='{}'::jsonb;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'inicio','ver') then
    raise exception 'Sin acceso al inicio' using errcode='42501'; end if;
  if private.has_permission(p_company,'items','ver') then
    v_result:=v_result||jsonb_build_object('items',
      (select count(*) from public.stock_items where empresa_id=p_company and activo));
  end if;
  if private.has_permission(p_company,'compras_resumen','ver') then
    v_result:=v_result||jsonb_build_object('purchases',
      (select count(*) from public.compras_ordenes where empresa_id=p_company and estado='abierta'));
  end if;
  if private.has_permission(p_company,'produccion_resumen','ver') then
    v_result:=v_result||jsonb_build_object('formulas',
      (select count(*) from public.produccion_formulas where empresa_id=p_company));
  end if;
  if private.has_permission(p_company,'ventas_pedidos','ver') then
    v_result:=v_result||jsonb_build_object('sales',
      (select count(*) from public.ventas s where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor)));
  end if;
  if private.has_permission(p_company,'ventas_cobranzas','ver') then
    v_result:=v_result||jsonb_build_object('receivables',
      (select coalesce(sum(s.total-coalesce(p.paid,0)),0)
        from public.ventas s left join lateral (
          select sum(sp.importe) paid from public.ventas_cobros sp
          where sp.empresa_id=s.empresa_id and sp.venta_id=s.id and not exists(
            select 1 from public.ventas_cobros_reversiones r
            where r.empresa_id=sp.empresa_id and r.cobro_id=sp.id)
        ) p on true where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor)));
  end if;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_operational_dashboard(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb:='{}'::jsonb;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'inicio','ver') then
    raise exception 'Sin acceso al inicio' using errcode='42501'; end if;
  if private.has_permission(p_company,'ventas_pedidos','ver') then
    v_result:=v_result||jsonb_build_object(
      'sales_30d',(select count(*) from public.ventas s
        where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor) and s.creado_en>=now()-interval '30 days'
          and s.total>coalesce((select sum(a.credito_total) from public.ventas_ajustes a
            where a.empresa_id=s.empresa_id and a.venta_id=s.id),0)),
      'revenue_30d',(select coalesce(sum(s.total-coalesce(a.credit,0)),0)
        from public.ventas s left join lateral (
          select sum(sa.credito_total) credit from public.ventas_ajustes sa
          where sa.empresa_id=s.empresa_id and sa.venta_id=s.id
        ) a on true
        where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor) and s.creado_en>=now()-interval '30 days')
    );
  end if;
  if private.has_permission(p_company,'ventas_cobranzas','ver') then
    v_result:=v_result||jsonb_build_object(
      'receivables',(select coalesce(sum(greatest(0,s.total-coalesce(a.credit,0)
        -coalesce(p.paid,0))),0)
        from public.ventas s
        left join lateral (select sum(sa.credito_total) credit
          from public.ventas_ajustes sa
          where sa.empresa_id=s.empresa_id and sa.venta_id=s.id) a on true
        left join lateral (select sum(sp.importe) paid from public.ventas_cobros sp
          where sp.empresa_id=s.empresa_id and sp.venta_id=s.id
          and not exists(select 1 from public.ventas_cobros_reversiones r
            where r.empresa_id=sp.empresa_id and r.cobro_id=sp.id)) p on true
        where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor))
    );
    if private.get_user_role(p_company)='administrador'
      and private.has_permission(p_company,'finanzas','ver') then
      v_result:=v_result||jsonb_build_object(
        'profit_30d',(select coalesce(sum(
          (l.total_linea-coalesce(a.credit,0))
          -(l.cantidad-coalesce(a.quantity,0))*l.costo_unitario_estimado),0)
          from public.ventas_lineas l
          join public.ventas s on s.empresa_id=l.empresa_id and s.id=l.venta_id
          left join lateral (select sum(al.credito_importe) credit,
            sum(al.cantidad) filter(where al.reingresado) quantity
            from public.ventas_ajustes_lineas al where al.empresa_id=l.empresa_id
              and al.venta_id=l.venta_id and al.venta_linea=l.linea) a on true
          where s.empresa_id=p_company and (v_autor is null or s.autor_id=v_autor) and s.creado_en>=now()-interval '30 days'
            and l.costo_unitario_estimado is not null)
      );
    end if;
  end if;
  if private.has_permission(p_company,'compras_resumen','ver') then
    v_result:=v_result||jsonb_build_object(
      'open_orders',(select count(*) from public.compras_ordenes o
        where o.empresa_id=p_company and o.estado in ('abierta','parcial')));
  end if;
  if private.has_permission(p_company,'produccion_resumen','ver') then
    v_result:=v_result||jsonb_build_object(
      'planned_runs',(select count(*) from public.produccion_planes p
        where p.empresa_id=p_company and p.estado='planificado'));
  end if;
  if private.has_permission(p_company,'items','ver')
    and private.has_permission(p_company,'stock_saldos','ver') then
    v_result:=v_result||jsonb_build_object(
      'low_stock',(select count(*) from public.stock_items i
        where i.empresa_id=p_company and i.activo and i.stock_minimo>0
          and i.stock_minimo>(select coalesce(sum(b.cantidad),0)
            from public.stock_saldos b where b.empresa_id=i.empresa_id
              and b.item_id=i.id)));
  end if;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_operational_report(p_company uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb := '{}'::jsonb;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company, 'reportes', 'ver') then
    raise exception 'Sin acceso a informes' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Elegí un período de hasta un año';
  end if;
  if private.has_permission(p_company,'ventas_pedidos','ver') then
    v_result := v_result || jsonb_build_object(
      'sales', (select count(*) from public.ventas s
        where s.empresa_id = p_company and (v_autor is null or s.autor_id=v_autor)
          and s.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
          and s.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')),
      'revenue', (select coalesce(sum(s.total - coalesce(a.credits, 0)), 0)
        from public.ventas s
        left join lateral (select sum(sa.credito_total) as credits
          from public.ventas_ajustes sa
          where sa.empresa_id = s.empresa_id and sa.venta_id = s.id) a on true
        where s.empresa_id = p_company and (v_autor is null or s.autor_id=v_autor)
          and s.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
          and s.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')),
      'top_products', (select coalesce(jsonb_agg(t.entry order by t.qty desc), '[]'::jsonb)
        from (select jsonb_build_object('name', l.item_nombre,
            'quantity', sum(l.cantidad - coalesce(a.returned, 0))) as entry,
            sum(l.cantidad - coalesce(a.returned, 0)) as qty
          from public.ventas_lineas l
          join public.ventas s on s.empresa_id = l.empresa_id and s.id = l.venta_id
          left join lateral (select sum(al.cantidad) as returned
            from public.ventas_ajustes_lineas al
            where al.empresa_id = l.empresa_id and al.venta_id = l.venta_id
              and al.venta_linea = l.linea) a on true
          where s.empresa_id = p_company and (v_autor is null or s.autor_id=v_autor)
            and s.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
            and s.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
          group by l.item_id, l.item_nombre
          order by qty desc limit 5) t)
    );
  end if;
  if private.has_permission(p_company,'produccion_resumen','ver') then
    v_result := v_result || jsonb_build_object(
      'finished_jobs', (select count(*) from public.produccion_fabricaciones r
        where r.empresa_id = p_company
          and r.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
          and r.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')),
      'jobs_in_progress', (select count(*) from public.produccion_ordenes j
        where j.empresa_id = p_company
          and j.estado in ('pendiente', 'en_proceso'))
    );
  end if;
  if private.has_permission(p_company,'compras_resumen','ver') then
    v_result := v_result || jsonb_build_object(
      'purchase_orders', (select count(*) from public.compras_ordenes o
        where o.empresa_id = p_company
          and o.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
          and o.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'))
    );
  end if;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_admin_sales_profit_detail(p_company uuid, p_from date, p_to date, p_search text DEFAULT ''::text, p_page integer DEFAULT 0)
 RETURNS TABLE(sale_id uuid, sale_number bigint, customer_name text, sold_at timestamp with time zone, product_summary text, net_revenue numeric, known_cost numeric, gross_profit numeric, missing_lines bigint, cancelled boolean, total_rows bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or private.get_user_role(p_company) <> 'administrador'
    or not private.has_permission(p_company, 'finanzas', 'ver')
    or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Solo el administrador puede consultar la rentabilidad por venta'
      using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from
    or p_to - p_from > 366 or p_page is null or p_page < 0 or p_page > 10000
    or length(coalesce(p_search, '')) > 100 then
    raise exception 'Revisá el período y la búsqueda';
  end if;

  return query
  with selected_sales as (
    select s.id, s.numero, s.cliente_nombre, s.creado_en
    from public.ventas s
    where s.empresa_id = p_company
      and s.creado_en >= (p_from::timestamp at time zone 'America/Argentina/Buenos_Aires')
      and s.creado_en < ((p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      and (btrim(coalesce(p_search, '')) = ''
        or s.cliente_nombre ilike '%' || btrim(p_search) || '%'
        or s.numero::text ilike '%' || btrim(p_search) || '%'
        or exists (
          select 1 from public.ventas_lineas sl
          where sl.empresa_id = p_company and sl.venta_id = s.id
            and (sl.item_nombre ilike '%' || btrim(p_search) || '%'
              or sl.item_codigo ilike '%' || btrim(p_search) || '%')
        ))
  ), line_values as (
    select sl.venta_id, sl.item_nombre, sl.linea,
      sl.total_linea - coalesce(adj.credit_amount, 0) as revenue,
      sl.cantidad - coalesce(adj.restocked_quantity, 0) as retained_quantity,
      sl.costo_unitario_estimado
    from public.ventas_lineas sl
    join selected_sales ss on ss.id = sl.venta_id
    left join lateral (
      select sum(al.credito_importe) as credit_amount,
        sum(al.cantidad) filter (where al.reingresado) as restocked_quantity
      from public.ventas_ajustes_lineas al
      where al.empresa_id = sl.empresa_id
        and al.venta_id = sl.venta_id and al.venta_linea = sl.linea
    ) adj on true
    where sl.empresa_id = p_company
  ), amounts as (
    select lv.venta_id,
      string_agg(lv.item_nombre, ', ' order by lv.linea) as products,
      sum(lv.revenue) as revenue,
      sum(lv.retained_quantity * lv.costo_unitario_estimado)
        filter (where lv.costo_unitario_estimado is not null) as cost,
      count(*) filter (where lv.costo_unitario_estimado is null
        and lv.retained_quantity > 0) as missing
    from line_values lv group by lv.venta_id
  ), details as (
    select ss.id, ss.numero, ss.cliente_nombre, ss.creado_en,
      a.products, a.revenue, a.cost, a.missing,
      exists (select 1 from public.ventas_ajustes sa
        where sa.empresa_id = p_company and sa.venta_id = ss.id
          and sa.tipo = 'anulacion') as is_cancelled
    from selected_sales ss join amounts a on a.venta_id = ss.id
  )
  select d.id, d.numero, d.cliente_nombre, d.creado_en, d.products,
    d.revenue, d.cost,
    case when d.missing = 0 then d.revenue - coalesce(d.cost, 0)
      else null end,
    d.missing, d.is_cancelled, count(*) over()
  from details d
  order by d.creado_en desc, d.id desc
  limit 25 offset p_page * 25;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_admin_sales_profit_summary(p_company uuid)
 RETURNS TABLE(sales_total numeric, covered_revenue numeric, covered_cost numeric, estimated_profit numeric, missing_lines bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or private.get_user_role(p_company) <> 'administrador'
    or not private.has_permission(p_company, 'finanzas', 'ver')
    or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Solo el administrador puede consultar ganancias'
      using errcode = '42501';
  end if;
  return query
  with line_values as (
    select l.venta_id,
      l.total_linea - coalesce(a.credit_amount, 0) as revenue,
      l.cantidad - coalesce(a.restocked_quantity, 0) as retained_quantity,
      l.costo_unitario_estimado
    from public.ventas_lineas l
    left join lateral (
      select sum(al.credito_importe) credit_amount,
        sum(al.cantidad) filter (where al.reingresado) restocked_quantity
      from public.ventas_ajustes_lineas al
      where al.empresa_id = l.empresa_id and al.venta_id = l.venta_id
        and al.venta_linea = l.linea
    ) a on true
    where l.empresa_id = p_company
  ), sale_totals as (
    select lv.venta_id, sum(lv.revenue) revenue,
      sum(lv.retained_quantity * lv.costo_unitario_estimado)
        filter (where lv.costo_unitario_estimado is not null) cost,
      count(*) filter (where lv.costo_unitario_estimado is null
        and lv.retained_quantity > 0) missing
    from line_values lv group by lv.venta_id
  )
  select coalesce(sum(st.revenue), 0),
    coalesce(sum(st.revenue) filter (where st.missing = 0), 0),
    coalesce(sum(st.cost) filter (where st.missing = 0), 0),
    coalesce(sum(st.revenue - coalesce(st.cost, 0)) filter (where st.missing = 0), 0),
    coalesce(sum(st.missing), 0)::bigint
  from sale_totals st;
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_sales_profit_summary(p_company uuid)
 RETURNS TABLE(sales_total numeric, covered_revenue numeric, covered_cost numeric, estimated_profit numeric, missing_lines bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','ver')
    or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Necesitás acceso a finanzas y ventas' using errcode='42501'; end if;
  return query with net_lines as (
    select l.total_linea-coalesce(a.credit,0) revenue,
      l.cantidad-coalesce(a.quantity,0) quantity,
      l.costo_unitario_estimado cost
    from public.ventas_lineas l
    left join lateral (
      select sum(al.cantidad) filter(where al.reingresado) quantity,
        sum(al.credito_importe) credit
      from public.ventas_ajustes_lineas al
      where al.empresa_id=l.empresa_id and al.venta_id=l.venta_id
        and al.venta_linea=l.linea
    ) a on true where l.empresa_id=p_company
  ) select coalesce(sum(n.revenue),0),
    coalesce(sum(n.revenue) filter(where n.cost is not null),0),
    coalesce(sum(n.quantity*n.cost),0),
    coalesce(sum(n.revenue-n.quantity*n.cost) filter(where n.cost is not null),0),
    count(*) filter(where n.cost is null and n.quantity>0)
  from net_lines n;
end;
$function$;

-- ---------- Reglas de lectura ----------
drop policy ventas_read on public.ventas;
create policy ventas_read on public.ventas
  as permissive for select to authenticated
  using (((select private.has_permission(ventas.empresa_id, 'ventas_pedidos', 'ver')) or (select private.has_permission(ventas.empresa_id, 'ventas_cobranzas', 'ver'))
      or (select private.has_permission(ventas.empresa_id, 'ventas_entregas', 'ver')))
    and (autor_id = (select auth.uid()) or (select private.has_permission(ventas.empresa_id, 'ventas_de_todos', 'ver'))));

drop policy ventas_lineas_read on public.ventas_lineas;
create policy ventas_lineas_read on public.ventas_lineas
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_lineas.empresa_id, 'ventas_pedidos', 'ver')) and exists (select 1 from public.ventas v
      where v.empresa_id = ventas_lineas.empresa_id and v.id = ventas_lineas.venta_id));

drop policy ventas_ajustes_read on public.ventas_ajustes;
create policy ventas_ajustes_read on public.ventas_ajustes
  as permissive for select to authenticated
  using (((select private.has_permission(ventas_ajustes.empresa_id, 'ventas_pedidos', 'ver')) or (select private.has_permission(ventas_ajustes.empresa_id, 'ventas_cobranzas', 'ver')))
    and exists (select 1 from public.ventas v
      where v.empresa_id = ventas_ajustes.empresa_id and v.id = ventas_ajustes.venta_id));

drop policy ventas_ajustes_lineas_read on public.ventas_ajustes_lineas;
create policy ventas_ajustes_lineas_read on public.ventas_ajustes_lineas
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_ajustes_lineas.empresa_id, 'ventas_pedidos', 'ver')) and exists (select 1 from public.ventas v
      where v.empresa_id = ventas_ajustes_lineas.empresa_id and v.id = ventas_ajustes_lineas.venta_id));

drop policy ventas_cobros_read on public.ventas_cobros;
create policy ventas_cobros_read on public.ventas_cobros
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_cobros.empresa_id, 'finanzas', 'ver'))
    or ((select private.has_permission(ventas_cobros.empresa_id, 'ventas_cobranzas', 'ver')) and exists (select 1 from public.ventas v
      where v.empresa_id = ventas_cobros.empresa_id and v.id = ventas_cobros.venta_id)));

drop policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones;
create policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_cobros_reversiones.empresa_id, 'finanzas', 'ver'))
    or ((select private.has_permission(ventas_cobros_reversiones.empresa_id, 'ventas_cobranzas', 'ver')) and exists (select 1 from public.ventas v
      where v.empresa_id = ventas_cobros_reversiones.empresa_id and v.id = ventas_cobros_reversiones.venta_id)));

drop policy ventas_presupuestos_read on public.ventas_presupuestos;
create policy ventas_presupuestos_read on public.ventas_presupuestos
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_presupuestos.empresa_id, 'ventas_pedidos', 'ver'))
    and (creado_por = (select auth.uid()) or (select private.has_permission(ventas_presupuestos.empresa_id, 'ventas_de_todos', 'ver'))));

drop policy ventas_presupuestos_lineas_read on public.ventas_presupuestos_lineas;
create policy ventas_presupuestos_lineas_read on public.ventas_presupuestos_lineas
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_presupuestos_lineas.empresa_id, 'ventas_pedidos', 'ver'))
    and exists (select 1 from public.ventas_presupuestos q
      where q.empresa_id = ventas_presupuestos_lineas.empresa_id and q.id = ventas_presupuestos_lineas.presupuesto_id));

drop policy ventas_presupuestos_estados_read on public.ventas_presupuestos_estados;
create policy ventas_presupuestos_estados_read on public.ventas_presupuestos_estados
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_presupuestos_estados.empresa_id, 'ventas_pedidos', 'ver'))
    and exists (select 1 from public.ventas_presupuestos q
      where q.empresa_id = ventas_presupuestos_estados.empresa_id and q.id = ventas_presupuestos_estados.presupuesto_id));

drop policy ventas_items_config_read on public.ventas_items_config;
create policy ventas_items_config_read on public.ventas_items_config
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_items_config.empresa_id, 'ventas_precios', 'ver')));

drop policy ventas_listas_items_read on public.ventas_listas_items;
create policy ventas_listas_items_read on public.ventas_listas_items
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_listas_items.empresa_id, 'ventas_precios', 'ver')));

drop policy ventas_listas_precios_read on public.ventas_listas_precios;
create policy ventas_listas_precios_read on public.ventas_listas_precios
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_listas_precios.empresa_id, 'ventas_precios', 'ver')));

drop policy stock_remitos_read on public.stock_remitos;
create policy stock_remitos_read on public.stock_remitos
  as permissive for select to authenticated
  using ((select private.has_permission(stock_remitos.empresa_id, 'stock_remitos', 'ver'))
    or (tipo = 'produccion' and (select private.has_permission(stock_remitos.empresa_id, 'produccion_ordenes', 'ver')))
    or (tipo = 'venta' and (select private.has_permission(stock_remitos.empresa_id, 'ventas_entregas', 'ver'))
      and exists (select 1 from public.ventas v where v.empresa_id = stock_remitos.empresa_id and v.id = stock_remitos.venta_id)));

drop policy stock_remitos_lineas_delivery_lines_read on public.stock_remitos_lineas;
create policy stock_remitos_lineas_delivery_lines_read on public.stock_remitos_lineas
  as permissive for select to authenticated
  using (exists (select 1 from public.stock_remitos d
      where d.empresa_id = stock_remitos_lineas.empresa_id and d.id = stock_remitos_lineas.remito_id));

drop policy stock_remitos_reversiones_delivery_reversals_read on public.stock_remitos_reversiones;
create policy stock_remitos_reversiones_delivery_reversals_read on public.stock_remitos_reversiones
  as permissive for select to authenticated
  using (exists (select 1 from public.stock_remitos d
      where d.empresa_id = stock_remitos_reversiones.empresa_id and d.id = stock_remitos_reversiones.remito_id));

drop policy stock_depositos_lectura_operativa on public.stock_depositos;
create policy stock_depositos_lectura_operativa on public.stock_depositos
  as permissive for select to authenticated
  using (exists (
      select 1 from unnest(array['inventario', 'stock_saldos', 'stock_movimientos', 'stock_remitos', 'produccion_ordenes', 'produccion_planificacion', 'produccion_disponibilidad', 'compras_ordenes', 'ventas_pedidos']) as permitido(recurso)
      where private.has_permission(stock_depositos.empresa_id, permitido.recurso, 'ver')));

drop policy stock_unidades_lectura_operativa on public.stock_unidades;
create policy stock_unidades_lectura_operativa on public.stock_unidades
  as permissive for select to authenticated
  using (exists (
      select 1 from unnest(array['items', 'inventario', 'stock_saldos', 'stock_movimientos', 'stock_remitos', 'produccion_ordenes', 'produccion_formulas', 'produccion_planificacion', 'produccion_disponibilidad', 'produccion_envasado', 'compras_ordenes', 'ventas_pedidos', 'ventas_precios']) as permitido(recurso)
      where private.has_permission(stock_unidades.empresa_id, permitido.recurso, 'ver')));

drop policy ventas_clientes_insert on public.ventas_clientes;
create policy ventas_clientes_insert on public.ventas_clientes
  as permissive for insert to authenticated
  with check (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'crear'::text) AS has_permission));

drop policy ventas_clientes_read on public.ventas_clientes;
create policy ventas_clientes_read on public.ventas_clientes
  as permissive for select to authenticated
  using (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'ver'::text) AS has_permission));

drop policy ventas_clientes_update on public.ventas_clientes;
create policy ventas_clientes_update on public.ventas_clientes
  as permissive for update to authenticated
  using (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'editar'::text) AS has_permission))
  with check (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'editar'::text) AS has_permission));

commit;
