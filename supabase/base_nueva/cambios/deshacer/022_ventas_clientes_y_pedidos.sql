-- Deshacer 022. Quita los pedidos y la ficha comercial del cliente; todo vuelve a funcionar como en 021.
-- Se niega si ya hay pedidos o clientes con datos nuevos: se perderían.
begin;

do $$
begin
  if exists (select 1 from public.ventas_pedidos) then
    raise exception 'Hay pedidos cargados: no se puede deshacer sin perderlos';
  end if;
  if exists (select 1 from public.ventas_clientes_tipos) or exists (select 1 from public.ventas_clientes_listas)
    or exists (select 1 from public.ventas_clientes where condicion_iva is not null or documento_tipo is not null
      or vendedor_id is not null or plazo_dias is not null or anticipo_porcentaje is not null or limite_credito is not null
      or contactos <> '[]' or direcciones <> '[]') then
    raise exception 'Hay clientes con datos nuevos: no se puede deshacer sin perderlos';
  end if;
end $$;

drop policy ventas_clientes_read on public.ventas_clientes;
create policy ventas_clientes_read on public.ventas_clientes
  as permissive for select to authenticated
  using (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'ver'::text) AS has_permission));
revoke select on table public.ventas_clientes from authenticated;
grant select on table public.ventas_clientes to authenticated;
drop policy ventas_clientes_update on public.ventas_clientes;
create policy ventas_clientes_update on public.ventas_clientes
  as permissive for update to authenticated
  using (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'editar'::text) AS has_permission))
  with check (( SELECT private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes'::text, 'editar'::text) AS has_permission));

drop trigger ventas_asignar_fabricado on public.produccion_ordenes;
drop trigger ventas_clientes_documento on public.ventas_clientes;
drop table public.ventas_pedidos_fabricaciones, public.ventas_pedidos_estados, public.ventas_pedidos_lineas, public.ventas_pedidos;
drop table public.ventas_clientes_listas;
drop index public.ventas_clientes_documento_key;
alter table public.ventas_clientes
  drop column condicion_iva, drop column documento_tipo, drop column tipo_cliente_id, drop column vendedor_id,
  drop column plazo_dias, drop column anticipo_porcentaje, drop column limite_credito, drop column contactos,
  drop column direcciones, drop column actualizado_en, drop column actualizado_por;
drop table public.ventas_clientes_tipos;

drop function public.create_quote(uuid, uuid, text, text, text, text, text, date, text, boolean, jsonb, uuid, boolean, uuid);
drop function public.erp_sale_prices(uuid, uuid, uuid[], uuid);
drop function private.sale_resolve_price(uuid, uuid, uuid, uuid);
do $$
declare v_funcion regprocedure;
begin
  for v_funcion in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname || '.' || p.proname in ('private.leer_numero',
      'private.leer_uuid',
      'private.documento_normalizado',
      'private.ventas_cliente_documento',
      'private.puede_autorizar_ventas',
      'private.ventas_de_persona_visible',
      'private.nombre_de_usuario',
      'private.ventas_configuracion',
      'private.lista_vigente',
      'private.ventas_listas_permitidas',
      'private.precio_en_lista',
      'private.precio_habitual',
      'private.ventas_reserva_activa',
      'private.stock_utilizable',
      'private.ventas_reservado',
      'private.produccion_reservado',
      'private.ventas_ajustar_reservas',
      'private.ventas_completar_reservas',
      'private.ventas_asignar_fabricado',
      'public.ventas_dar_de_baja_apartado',
      'private.ventas_pedido_protegido',
      'private.ventas_lista_de_datos',
      'public.ventas_guardar_cliente',
      'public.ventas_eliminar_cliente',
      'public.ventas_guardar_tipo_cliente',
      'public.ventas_eliminar_tipo_cliente',
      'public.ventas_personas',
      'public.ventas_listas_para_cliente',
      'private.ventas_deuda',
      'public.ventas_situacion_cliente',
      'public.ventas_opciones',
      'public.ventas_guardar_opciones',
      'private.ventas_calcular_pedido',
      'public.ventas_revisar_pedido',
      'private.ventas_apartar_pedido',
      'public.ventas_crear_pedido',
      'private.ventas_pedido_visible',
      'public.ventas_autorizar_pedido',
      'public.ventas_cancelar_pedido',
      'private.ventas_faltantes',
      'public.ventas_fabricar_faltante',
      'public.ventas_detalle_pedido',
      'public.ventas_pagina_pedidos') loop
    execute format('drop function %s', v_funcion);
  end loop;
end $$;

CREATE OR REPLACE FUNCTION private.sale_resolve_price(p_company uuid, p_customer uuid, p_item uuid)
 RETURNS TABLE(price numeric, list_id uuid, tax_percent numeric, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_tax numeric; v_price numeric; v_list public.ventas_listas_precios%rowtype; r record;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  select coalesce(s.impuesto_porcentaje, (select ps.impuesto_porcentaje_predeterminado from public.ventas_precios_config ps
    where ps.empresa_id = p_company), 21)
    into v_tax from (select 1) x
    left join public.ventas_items_config s on s.empresa_id = p_company and s.item_id = p_item;
  for r in
    select l.lista_precio_id as id, 1 as ord from public.ventas_clientes l
      where l.empresa_id = p_company and l.id = p_customer and l.lista_precio_id is not null
    union all
    select d.id, 2 from public.ventas_listas_precios d where d.empresa_id = p_company and d.es_predeterminada
    order by 2
  loop
    select * into v_list from public.ventas_listas_precios pl
    where pl.empresa_id = p_company and pl.id = r.id and not pl.archivado and pl.moneda = 'ARS'
      and (pl.vigente_desde is null or pl.vigente_desde <= v_today) and (pl.vigente_hasta is null or pl.vigente_hasta >= v_today);
    if not found then continue; end if;
    select coalesce(own.precio_neto,
        private.price_round(b.precio_neto * (1 - v_list.descuento_base_porcentaje / 100), v_list.redondeo))
      into v_price
    from (select 1) x
    left join public.ventas_listas_items own
      on own.empresa_id = p_company and own.lista_precio_id = v_list.id and own.item_id = p_item
    left join public.ventas_listas_items b
      on b.empresa_id = p_company and b.lista_precio_id = v_list.lista_base_id and b.item_id = p_item;
    if v_price is not null then
      price := v_price; list_id := v_list.id; tax_percent := v_tax;
      source := case when r.ord = 1 then 'customer' else 'default' end;
      return next; return;
    end if;
  end loop;
  select i.precio_venta_unitario into v_price from public.stock_items i where i.empresa_id = p_company and i.id = p_item;
  price := v_price; list_id := null; tax_percent := v_tax; source := 'item';
  return next;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rebalance_production_reservations_item(p_company uuid, p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row record; v_slot record; v_infinite boolean; v_tracks boolean;
  v_directed boolean:=false;
  v_delivered numeric; v_remaining numeric; v_reserved numeric;
  v_taken numeric; v_assign numeric;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  delete from public.produccion_reservas_ubicaciones
    where empresa_id=p_company and componente_id=p_item;
  select i.stock_infinito,i.usa_lotes into v_infinite,v_tracks from public.stock_items i
    where i.empresa_id=p_company and i.id=p_item;
  v_infinite:=coalesce(v_infinite,false);
  -- Prioridad de la madre sobre lo fabricado por sus etapas.
  if not v_infinite and exists(select 1 from public.produccion_ordenes e
    where e.empresa_id=p_company and e.producto_id=p_item and e.estado='terminada'
      and e.orden_madre_id is not null) then
    for v_row in
      select r.orden_id,r.cantidad_requerida,h.fabricado,h.lotes
      from public.produccion_ordenes_reservas r
      join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
      cross join lateral (
        select sum(e.cantidad_real) fabricado,
          array_agg(lower(e.producto_lote)) filter(where e.producto_lote is not null) lotes
        from public.produccion_ordenes e
        where e.empresa_id=r.empresa_id and e.orden_madre_id=r.orden_id
          and e.producto_id=p_item and e.estado='terminada') h
      where r.empresa_id=p_company and r.componente_id=p_item
        and j.estado in ('pendiente','en_proceso') and h.fabricado>0
      order by j.fecha_limite asc nulls last,j.creado_en,j.id
    loop
      select coalesce(sum(case when e.tipo='entrega' then e.cantidad else -e.cantidad end),0)
        into v_delivered from public.produccion_ordenes_eventos e
        where e.empresa_id=p_company and e.orden_id=v_row.orden_id and e.componente_id=p_item;
      v_remaining:=least(v_row.cantidad_requerida,v_row.fabricado)-v_delivered;
      for v_slot in
        select slots.deposito_id,slots.lote_id,slots.lote_codigo,slots.cantidad
        from (
          select b.deposito_id,null::uuid lote_id,null::text lote_codigo,
            null::date vencimiento,b.cantidad,w.nombre warehouse_name
          from public.stock_saldos b
          join public.stock_items i on i.empresa_id=b.empresa_id and i.id=b.item_id
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=p_item
            and not i.usa_lotes and b.cantidad>0
          union all
          select lb.deposito_id,lb.lote_id,l.codigo,l.vencimiento,
            lb.cantidad,w.nombre
          from public.stock_lotes_saldos lb
          join public.stock_items i on i.empresa_id=lb.empresa_id and i.id=lb.item_id
          join public.stock_lotes l on l.empresa_id=lb.empresa_id
            and l.item_id=lb.item_id and l.id=lb.lote_id
          join public.stock_depositos w on w.empresa_id=lb.empresa_id
            and w.id=lb.deposito_id and w.activo
          where lb.empresa_id=p_company and lb.item_id=p_item
            and i.usa_lotes and lb.cantidad>0
            and (l.vencimiento is null or l.vencimiento>=v_today)
        ) slots
        where not v_tracks or lower(slots.lote_codigo)=any(v_row.lotes)
        order by coalesce(lower(slots.lote_codigo)=any(v_row.lotes),false) desc,
          slots.vencimiento asc nulls last,slots.warehouse_name,
          slots.deposito_id,slots.lote_codigo nulls last
      loop
        exit when v_remaining<=0;
          select coalesce(sum(a.cantidad),0) into v_taken
            from public.produccion_reservas_ubicaciones a
            where a.empresa_id=p_company and a.componente_id=p_item
              and a.deposito_id=v_slot.deposito_id
              and a.lote_id is not distinct from v_slot.lote_id;
          v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken));
        if v_assign>0 then
          insert into public.produccion_reservas_ubicaciones(
            empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
          values(p_company,v_row.orden_id,p_item,v_slot.deposito_id,
            v_slot.lote_id,v_slot.lote_codigo,v_assign);
          v_directed:=true;
          v_remaining:=v_remaining-v_assign;
        end if;
      end loop;
    end loop;
  end if;
  for v_row in
    select r.orden_id,r.cantidad_requerida,j.estado
    from public.produccion_ordenes_reservas r
    join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
    left join public.produccion_ordenes z on z.empresa_id=j.empresa_id and z.id=j.orden_raiz_id
    where r.empresa_id=p_company and r.componente_id=p_item
      and (j.estado in ('pendiente','en_proceso') or r.cantidad_reservada<>0)
    order by j.fecha_limite asc nulls last,coalesce(z.creado_en,j.creado_en),
      coalesce(j.orden_raiz_id,j.id),j.nivel desc,j.creado_en,j.id
  loop
    v_reserved:=0;
    if v_directed then
      select coalesce(sum(a.cantidad),0) into v_reserved
        from public.produccion_reservas_ubicaciones a
        where a.empresa_id=p_company and a.orden_id=v_row.orden_id and a.componente_id=p_item;
    end if;
    if v_row.estado in ('pendiente','en_proceso') and not v_infinite then
      select coalesce(sum(case when e.tipo='entrega' then e.cantidad else -e.cantidad end),0)
        into v_delivered from public.produccion_ordenes_eventos e
        where e.empresa_id=p_company and e.orden_id=v_row.orden_id and e.componente_id=p_item;
      v_remaining:=greatest(0,v_row.cantidad_requerida-v_delivered)-v_reserved;
      for v_slot in
        select slots.deposito_id,slots.lote_id,slots.lote_codigo,slots.cantidad
        from (
          select b.deposito_id,null::uuid lote_id,null::text lote_codigo,
            null::date vencimiento,b.cantidad,w.nombre warehouse_name
          from public.stock_saldos b
          join public.stock_items i on i.empresa_id=b.empresa_id and i.id=b.item_id
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=p_item
            and not i.usa_lotes and b.cantidad>0
          union all
          select lb.deposito_id,lb.lote_id,l.codigo,l.vencimiento,
            lb.cantidad,w.nombre
          from public.stock_lotes_saldos lb
          join public.stock_items i on i.empresa_id=lb.empresa_id and i.id=lb.item_id
          join public.stock_lotes l on l.empresa_id=lb.empresa_id
            and l.item_id=lb.item_id and l.id=lb.lote_id
          join public.stock_depositos w on w.empresa_id=lb.empresa_id
            and w.id=lb.deposito_id and w.activo
          where lb.empresa_id=p_company and lb.item_id=p_item
            and i.usa_lotes and lb.cantidad>0
            and (l.vencimiento is null or l.vencimiento>=v_today)
        ) slots
        order by slots.vencimiento asc nulls last,slots.warehouse_name,
          slots.deposito_id,slots.lote_codigo nulls last
      loop
        exit when v_remaining<=0;
          select coalesce(sum(a.cantidad),0) into v_taken
            from public.produccion_reservas_ubicaciones a
            where a.empresa_id=p_company and a.componente_id=p_item
              and a.deposito_id=v_slot.deposito_id
              and a.lote_id is not distinct from v_slot.lote_id;
          v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken));
        if v_assign>0 then
          -- Solo puede haber una fila previa de la orden si antes tomó lo de sus etapas.
          if v_directed then
            update public.produccion_reservas_ubicaciones a set cantidad=a.cantidad+v_assign
              where a.empresa_id=p_company and a.orden_id=v_row.orden_id and a.componente_id=p_item
                and a.deposito_id=v_slot.deposito_id
                and a.lote_id is not distinct from v_slot.lote_id;
            if not found then
              insert into public.produccion_reservas_ubicaciones(
                empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
              values(p_company,v_row.orden_id,p_item,v_slot.deposito_id,
                v_slot.lote_id,v_slot.lote_codigo,v_assign);
            end if;
          else
            insert into public.produccion_reservas_ubicaciones(
              empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
            values(p_company,v_row.orden_id,p_item,v_slot.deposito_id,
              v_slot.lote_id,v_slot.lote_codigo,v_assign);
          end if;
          v_reserved:=v_reserved+v_assign;
          v_remaining:=v_remaining-v_assign;
        end if;
      end loop;
    end if;
    update public.produccion_ordenes_reservas
      set cantidad_reservada=v_reserved,actualizado_en=clock_timestamp()
      where empresa_id=p_company and orden_id=v_row.orden_id
        and componente_id=p_item
        and cantidad_reservada is distinct from v_reserved;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_stock_operation(p_company uuid, p_item uuid, p_warehouse uuid, p_to_warehouse uuid, p_kind text, p_quantity numeric, p_note text, p_request_id uuid, p_lot_code text, p_expires_on date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_reserved numeric; v_own numeric; v_usable numeric;
  v_slot_reserved numeric; v_slot_own numeric; v_slot_physical numeric;
  v_track boolean; v_lot uuid; v_expiry date;
  v_job uuid; v_operation uuid; v_infinite boolean; v_existing public.stock_operaciones%rowtype;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.can_post_stock(p_company) then
    raise exception 'Sin permiso para registrar movimientos' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  if p_request_id is not null and exists (
    select 1 from public.stock_operaciones o
    where o.empresa_id=p_company and o.solicitud_id=p_request_id
  ) then
    return private.post_stock_operation(p_company,p_item,p_warehouse,
      p_to_warehouse,p_kind,p_quantity,p_note,p_request_id,p_lot_code,p_expires_on);
  end if;
  select i.stock_infinito into v_infinite from public.stock_items i
    where i.empresa_id=p_company and i.id=p_item and i.activo for share;
  if coalesce(v_infinite,false) then
    if p_request_id is null or p_warehouse is null or p_kind not in ('ingreso','egreso')
      or p_to_warehouse is not null or p_quantity is null or p_quantity<=0
      or p_quantity>=1000000000000 or p_quantity<>round(p_quantity,6)
      or length(btrim(coalesce(p_note,''))) not between 3 and 500
      or nullif(btrim(coalesce(p_lot_code,'')),'') is not null
      or p_expires_on is not null then
      raise exception 'Movimiento inválido para un ítem de stock infinito';
    end if;
    perform 1 from public.empresas c where c.id=p_company and c.activo for share;
    if not found then raise exception 'La empresa está suspendida'; end if;
    perform 1 from public.stock_depositos w where w.empresa_id=p_company
      and w.id=p_warehouse and w.activo for share;
    if not found then raise exception 'Elegí un depósito activo'; end if;
    v_job:=nullif(pg_catalog.current_setting('dromux.production_job',true),'')::uuid;
    if v_job is not null and p_kind='egreso' and not exists (
      select 1 from public.produccion_ordenes j where j.empresa_id=p_company
        and j.id=v_job and j.estado in ('pendiente','en_proceso')) then
      raise exception 'Orden de fabricación no activa';
    end if;
    insert into public.stock_operaciones(empresa_id,solicitud_id,item_id,deposito_id,
      tipo,cantidad,nota,autor_id)
    values(p_company,p_request_id,p_item,p_warehouse,p_kind,p_quantity,btrim(p_note),auth.uid())
    on conflict(empresa_id,solicitud_id) do nothing returning id into v_operation;
    if v_operation is null then
      select * into v_existing from public.stock_operaciones o
        where o.empresa_id=p_company and o.solicitud_id=p_request_id;
      if v_existing.item_id is distinct from p_item
        or v_existing.deposito_id is distinct from p_warehouse
        or v_existing.deposito_destino_id is not null or v_existing.tipo<>p_kind
        or v_existing.cantidad<>p_quantity or v_existing.nota<>btrim(p_note)
        or v_existing.autor_id<>auth.uid() then
        raise exception 'Esta solicitud ya se usó con otros datos';
      end if;
      return v_existing.id;
    end if;
    return v_operation;
  end if;
  perform private.rebalance_production_reservations_item(p_company,p_item);
  if p_kind in ('egreso','transferencia') and p_item is not null
    and p_warehouse is not null and p_quantity>0 then
    v_job:=nullif(pg_catalog.current_setting('dromux.production_job',true),'')::uuid;
    if v_job is not null and p_kind='egreso' then
      perform 1 from public.produccion_ordenes j where j.empresa_id=p_company
        and j.id=v_job and j.estado in ('pendiente','en_proceso');
      if not found then raise exception 'Orden de fabricación no activa'; end if;
    end if;
    select i.usa_lotes into v_track from public.stock_items i
      where i.empresa_id=p_company and i.id=p_item;
    if v_track then
      select l.id,l.vencimiento into v_lot,v_expiry from public.stock_lotes l
        where l.empresa_id=p_company and l.item_id=p_item
          and lower(l.codigo)=lower(btrim(p_lot_code));
      if v_lot is null then raise exception 'Elegí un lote existente'; end if;
      if p_kind='egreso' and v_expiry<v_today then
        raise exception 'El lote está vencido. Elegí uno vigente'; end if;
      select coalesce(b.cantidad,0) into v_slot_physical
        from public.stock_lotes_saldos b where b.empresa_id=p_company
          and b.item_id=p_item and b.deposito_id=p_warehouse and b.lote_id=v_lot;
    else
      select coalesce(b.cantidad,0) into v_slot_physical
        from public.stock_saldos b where b.empresa_id=p_company
          and b.item_id=p_item and b.deposito_id=p_warehouse;
    end if;
    v_slot_physical:=coalesce(v_slot_physical,0);
    select coalesce(sum(a.cantidad),0),
      coalesce(sum(a.cantidad) filter(where a.orden_id=v_job),0)
      into v_slot_reserved,v_slot_own
      from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_company and a.componente_id=p_item
        and a.deposito_id=p_warehouse
        and a.lote_id is not distinct from v_lot
        and j.estado in ('pendiente','en_proceso');
    if p_quantity>greatest(0,v_slot_physical-v_slot_reserved
      +case when p_kind='egreso' then v_slot_own else 0 end) then
      raise exception 'Stock libre insuficiente en el depósito y lote elegidos';
    end if;
    if p_kind='egreso' then
      select coalesce(sum(a.cantidad),0),
        coalesce(sum(a.cantidad) filter(where a.orden_id=v_job),0)
        into v_reserved,v_own from public.produccion_reservas_ubicaciones a
        join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
        where a.empresa_id=p_company and a.componente_id=p_item
          and j.estado in ('pendiente','en_proceso');
      if v_track then
        select coalesce(sum(lb.cantidad),0) into v_usable
          from public.stock_lotes_saldos lb
          join public.stock_depositos w on w.empresa_id=lb.empresa_id
            and w.id=lb.deposito_id and w.activo
          join public.stock_lotes l on l.empresa_id=lb.empresa_id
            and l.item_id=lb.item_id and l.id=lb.lote_id
          where lb.empresa_id=p_company and lb.item_id=p_item
            and (l.vencimiento is null or l.vencimiento>=v_today);
      else
        select coalesce(sum(b.cantidad),0) into v_usable
          from public.stock_saldos b
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=p_item;
      end if;
      if p_quantity>greatest(0,v_usable-v_reserved+v_own) then
        raise exception 'Stock comprometido para fabricación: saldo libre insuficiente';
      end if;
    end if;
  end if;
  v_operation:=private.post_stock_operation(p_company,p_item,p_warehouse,
    p_to_warehouse,p_kind,p_quantity,p_note,p_request_id,p_lot_code,p_expires_on);
  if p_kind in ('ingreso','egreso','transferencia') then
    perform private.rebalance_production_reservations_item(p_company,p_item);
  end if;
  return v_operation;
end;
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

CREATE OR REPLACE FUNCTION public.save_price_settings(p_company uuid, p_default_tax numeric, p_min_margin numeric, p_commission numeric, p_structure numeric, p_max_discount numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.price_require_admin(p_company, true);
  if p_default_tax is null or p_default_tax not between 0 and 100
     or p_min_margin is null or p_min_margin < 0 or p_min_margin >= 100
     or p_commission is null or p_commission not between 0 and 100
     or p_structure is null or p_structure not between 0 and 100
     or (p_max_discount is not null and (p_max_discount < 0 or p_max_discount >= 100)) then
    raise exception 'Revisá los porcentajes (IVA 0–100, margen mínimo y descuento máximo menores a 100)';
  end if;
  insert into public.ventas_precios_config(empresa_id, impuesto_porcentaje_predeterminado, margen_minimo_porcentaje,
    comision_porcentaje, estructura_porcentaje, descuento_maximo_porcentaje, actualizado_por)
  values (p_company, p_default_tax, p_min_margin, p_commission, p_structure, coalesce(p_max_discount, 0), auth.uid())
  on conflict (empresa_id) do update set impuesto_porcentaje_predeterminado = excluded.impuesto_porcentaje_predeterminado,
    margen_minimo_porcentaje = excluded.margen_minimo_porcentaje, comision_porcentaje = excluded.comision_porcentaje,
    estructura_porcentaje = excluded.estructura_porcentaje,
    descuento_maximo_porcentaje = coalesce(p_max_discount, public.ventas_precios_config.descuento_maximo_porcentaje),
    actualizado_en = clock_timestamp(), actualizado_por = auth.uid();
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

CREATE OR REPLACE FUNCTION public.assign_customer_price_list(p_company uuid, p_customer uuid, p_list uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.price_require_admin(p_company);
  if not exists (select 1 from public.ventas_clientes where empresa_id = p_company and id = p_customer) then
    raise exception 'Cliente inexistente';
  end if;
  if p_list is null then
    update public.ventas_clientes set lista_precio_id = null where empresa_id = p_company and id = p_customer;
    return;
  end if;
  if not exists (select 1 from public.ventas_listas_precios where empresa_id = p_company and id = p_list and not archivado) then
    raise exception 'Lista inexistente o archivada';
  end if;
  update public.ventas_clientes set lista_precio_id = p_list where empresa_id = p_company and id = p_customer;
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

CREATE OR REPLACE FUNCTION public.erp_can_manufacture(p_company uuid, p_product uuid, p_quantity numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_formula public.produccion_formulas%rowtype; v_lines jsonb;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null
    or not private.has_permission(p_company,'produccion_disponibilidad','ver')
    or not private.has_permission(p_company,'stock_saldos','ver') then
    raise exception 'Necesitás acceso a producción y stock' using errcode='42501';
  end if;
  if p_product is null or p_quantity is null or p_quantity<=0
    or p_quantity>=1000000000000 or p_quantity<>round(p_quantity,6) then
    raise exception 'Indicá una cantidad válida con hasta seis decimales';
  end if;
  select * into v_formula from public.produccion_formulas
    where empresa_id=p_company and producto_id=p_product;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  select jsonb_agg(jsonb_build_object(
    'item_id',n.item_id,'item_code',n.item_code,'item_name',n.item_name,
    'item_type',n.tipo_item,'unit_symbol',n.unit_symbol,
    'required',n.required,'infinite_stock',n.stock_infinito,'physical',coalesce(b.physical,0),
    'usable',coalesce(sl.usable,0),'reserved',coalesce(r.reserved,0),
    'free',case when n.stock_infinito then n.required else greatest(0,coalesce(sl.usable,0)-coalesce(r.reserved,0)) end,
    'locations',coalesce(sl.locations,'[]'::jsonb)) order by n.item_name)
    into v_lines
  from (
    select i.empresa_id,i.id item_id,i.codigo item_code,i.nombre item_name,
      i.tipo_item,i.usa_lotes,i.stock_infinito,u.simbolo unit_symbol,
      round(sum(l.cantidad)*p_quantity/v_formula.cantidad_base,6) required
    from public.produccion_formulas_lineas l
    join public.stock_items i on i.empresa_id=l.empresa_id and i.id=l.componente_id
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    where l.empresa_id=p_company and l.producto_id=p_product
    group by i.empresa_id,i.id,u.simbolo
  ) n
  left join lateral (
    select sum(b.cantidad) physical from public.stock_saldos b
    where b.empresa_id=p_company and b.item_id=n.item_id
  ) b on true
  left join lateral (
    select sum(a.cantidad) reserved from public.produccion_reservas_ubicaciones a
    join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
    where a.empresa_id=p_company and a.componente_id=n.item_id
      and j.estado in ('pendiente','en_proceso')
  ) r on true
  left join lateral (
    select sum(s.cantidad) usable,
      jsonb_agg(jsonb_build_object(
        'warehouse_id',s.deposito_id,'warehouse_name',s.warehouse_name,
        'lot_code',s.lote_codigo,'expires_on',s.vencimiento,
        'physical',s.cantidad,'reserved',coalesce(ar.reserved,0),
        'free',greatest(0,s.cantidad-coalesce(ar.reserved,0)))
        order by s.vencimiento asc nulls last,s.warehouse_name,s.lote_codigo) locations
    from (
      select sb.deposito_id,w.nombre warehouse_name,
        null::uuid lote_id,null::text lote_codigo,null::date vencimiento,sb.cantidad
      from public.stock_saldos sb
      join public.stock_depositos w on w.empresa_id=sb.empresa_id
        and w.id=sb.deposito_id and w.activo
      where sb.empresa_id=p_company and sb.item_id=n.item_id
        and not n.usa_lotes and sb.cantidad>0
      union all
      select lb.deposito_id,w.nombre,lb.lote_id,l.codigo,l.vencimiento,lb.cantidad
      from public.stock_lotes_saldos lb
      join public.stock_lotes l on l.empresa_id=lb.empresa_id
        and l.item_id=lb.item_id and l.id=lb.lote_id
      join public.stock_depositos w on w.empresa_id=lb.empresa_id
        and w.id=lb.deposito_id and w.activo
      where lb.empresa_id=p_company and lb.item_id=n.item_id
        and n.usa_lotes and lb.cantidad>0
        and (l.vencimiento is null or l.vencimiento>=v_today)
    ) s
    left join lateral (
      select sum(a.cantidad) reserved from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_company and a.componente_id=n.item_id
        and a.deposito_id=s.deposito_id
        and a.lote_id is not distinct from s.lote_id
        and j.estado in ('pendiente','en_proceso')
    ) ar on true
  ) sl on true;
  return jsonb_build_object('product_id',p_product,'quantity',p_quantity,
    'formula_version',v_formula.version,'lines',coalesce(v_lines,'[]'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.produccion_disponibilidad_por_etapas(p_empresa uuid, p_producto uuid, p_cantidad numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_formula public.produccion_formulas%rowtype; v_raiz jsonb; v_etapas jsonb;
  v_resultado jsonb;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null
    or not private.has_permission(p_empresa,'produccion_disponibilidad','ver')
    or not private.has_permission(p_empresa,'stock_saldos','ver') then
    raise exception 'Necesitás acceso a producción y stock' using errcode='42501';
  end if;
  if p_producto is null or p_cantidad is null or p_cantidad<=0
    or p_cantidad>=1000000000000 or p_cantidad<>round(p_cantidad,6) then
    raise exception 'Indicá una cantidad válida con hasta seis decimales';
  end if;
  select * into v_formula from public.produccion_formulas
    where empresa_id=p_empresa and producto_id=p_producto;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  if v_formula.archivado then
    raise exception 'La fórmula está archivada. Recuperala antes de fabricar o planificar'; end if;
  -- Las mismas cantidades y los mismos rechazos que al crear la orden.
  select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
    'quantity',greatest(round(l.cantidad*p_cantidad/v_formula.cantidad_base,6),0.000001)) order by l.componente_id) into v_raiz
  from public.produccion_formulas_lineas l
  where l.empresa_id=p_empresa and l.producto_id=p_producto;
  if v_raiz is null
    or exists(select 1 from jsonb_array_elements(v_raiz) x
      where (x->>'quantity')::numeric<=0
        or (x->>'quantity')::numeric<>round((x->>'quantity')::numeric,6)) then
    raise exception 'La fórmula necesita componentes con hasta seis decimales'; end if;
  v_etapas:=private.produccion_expandir_etapas(
    p_empresa,v_raiz,array[p_producto],1,0,'[]'::jsonb);

  with etapas as (
    select (n->>'index')::integer indice,(n->>'parent')::integer madre,
      (n->>'level')::integer nivel,(n->>'product_id')::uuid producto_id,
      (n->>'required')::numeric requerido,(n->>'planned')::numeric a_fabricar,
      n->>'load_unit' unidad_carga,n->'lines' lineas
    from jsonb_array_elements(v_etapas) n
  ), fuentes as (
    select p_producto producto_id,v_raiz lineas
    union all
    select e.producto_id,e.lineas from etapas e
  ), usos as (
    -- Lo que se fabrica en una etapa no se cuenta como material: se cuentan sus componentes.
    select (x->>'component_id')::uuid item_id,f.producto_id,
      sum((x->>'quantity')::numeric) cantidad,count(*) ordenes
    from fuentes f cross join lateral jsonb_array_elements(f.lineas) x
    where not exists (select 1 from etapas e where e.producto_id=(x->>'component_id')::uuid)
    group by 1,2
  ), necesarios as (
    select u.item_id from usos u
    union
    select e.producto_id from etapas e
  ), existencias as (
    select i.id item_id,i.codigo,i.nombre,i.tipo_item,i.stock_infinito,u.simbolo unidad,
      coalesce(b.fisico,0) fisico,coalesce(s.utilizable,0) utilizable,
      coalesce(r.reservado,0) reservado,coalesce(s.ubicaciones,'[]'::jsonb) ubicaciones
    from necesarios n
    join public.stock_items i on i.empresa_id=p_empresa and i.id=n.item_id
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    left join lateral (
      select sum(sb.cantidad) fisico from public.stock_saldos sb
      where sb.empresa_id=p_empresa and sb.item_id=i.id
    ) b on true
    left join lateral (
      select sum(a.cantidad) reservado from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_empresa and a.componente_id=i.id
        and j.estado in ('pendiente','en_proceso')
    ) r on true
    left join lateral (
      select sum(l.cantidad) utilizable,
        jsonb_agg(jsonb_build_object(
          'deposito_id',l.deposito_id,'deposito',l.deposito,
          'lote',l.lote_codigo,'vence',l.vencimiento,
          'fisico',l.cantidad,'reservado',coalesce(ar.reservado,0),
          'libre',greatest(0,l.cantidad-coalesce(ar.reservado,0)))
          order by l.vencimiento asc nulls last,l.deposito,l.lote_codigo) ubicaciones
      from (
        select sb.deposito_id,w.nombre deposito,
          null::uuid lote_id,null::text lote_codigo,null::date vencimiento,sb.cantidad
        from public.stock_saldos sb
        join public.stock_depositos w on w.empresa_id=sb.empresa_id
          and w.id=sb.deposito_id and w.activo
        where sb.empresa_id=p_empresa and sb.item_id=i.id
          and not i.usa_lotes and sb.cantidad>0
        union all
        select lb.deposito_id,w.nombre,lb.lote_id,lo.codigo,lo.vencimiento,lb.cantidad
        from public.stock_lotes_saldos lb
        join public.stock_lotes lo on lo.empresa_id=lb.empresa_id
          and lo.item_id=lb.item_id and lo.id=lb.lote_id
        join public.stock_depositos w on w.empresa_id=lb.empresa_id
          and w.id=lb.deposito_id and w.activo
        where lb.empresa_id=p_empresa and lb.item_id=i.id
          and i.usa_lotes and lb.cantidad>0
          and (lo.vencimiento is null or lo.vencimiento>=v_hoy)
      ) l
      left join lateral (
        select sum(a.cantidad) reservado from public.produccion_reservas_ubicaciones a
        join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
        where a.empresa_id=p_empresa and a.componente_id=i.id
          and a.deposito_id=l.deposito_id
          and a.lote_id is not distinct from l.lote_id
          and j.estado in ('pendiente','en_proceso')
      ) ar on true
    ) s on true
  ), materiales as (
    select x.item_id,x.nombre,jsonb_build_object(
      'item_id',x.item_id,'codigo',x.codigo,'nombre',x.nombre,'tipo',x.tipo_item,
      'unidad',x.unidad,'requerido',t.requerido,'stock_infinito',x.stock_infinito,
      'fisico',x.fisico,'utilizable',x.utilizable,'reservado',x.reservado,
      'libre',case when x.stock_infinito then t.requerido
        else greatest(0,x.utilizable-x.reservado) end,
      'ubicaciones',x.ubicaciones,'usado_en',t.usado_en) dato
    from existencias x
    join (
      select u.item_id,round(sum(u.cantidad),6) requerido,
        jsonb_agg(jsonb_build_object('producto_id',u.producto_id,'codigo',p.codigo,
          'nombre',p.nombre,'cantidad',round(u.cantidad,6),'ordenes',u.ordenes)
          order by p.nombre,u.producto_id) usado_en
      from usos u
      join public.stock_items p on p.empresa_id=p_empresa and p.id=u.producto_id
      group by u.item_id
    ) t on t.item_id=x.item_id
  )
  select jsonb_build_object(
    'producto_id',p_producto,'cantidad',p_cantidad,'version_formula',v_formula.version,
    'materiales',coalesce((select jsonb_agg(m.dato order by m.nombre,m.item_id)
      from materiales m),'[]'::jsonb),
    'etapas',coalesce((select jsonb_agg(jsonb_build_object(
        'indice',e.indice,'madre',e.madre,'nivel',e.nivel,'producto_id',e.producto_id,
        'codigo',x.codigo,'nombre',x.nombre,'unidad',x.unidad,'requerido',e.requerido,
        'a_fabricar',e.a_fabricar,'unidad_carga',e.unidad_carga,'libre',greatest(0,x.utilizable-x.reservado))
        order by e.indice)
      from etapas e join existencias x on x.item_id=e.producto_id),'[]'::jsonb))
  into v_resultado;
  return v_resultado;
end;
$function$;

revoke all on function private.sale_resolve_price(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_quote(uuid, uuid, text, text, text, text, text, date, text, boolean, jsonb, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.create_quote(uuid, uuid, text, text, text, text, text, date, text, boolean, jsonb, uuid, boolean) to authenticated;
revoke all on function public.erp_sale_prices(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.erp_sale_prices(uuid, uuid, uuid[]) to authenticated;

alter table public.ventas_precios_config
  drop column permite_fuera_de_lista, drop column reserva_stock, drop column plazo_dias_habitual,
  drop column anticipo_habitual_porcentaje, drop column marca_requiere_autorizacion;
delete from public.empresas_numeradores where documento = 'pedido';
delete from public.ajustes_roles_permisos where recurso = 'ventas_autorizaciones';
delete from public.ajustes_permisos_catalogo where recurso = 'ventas_autorizaciones';
-- «Ventas» completo vuelve a quien tiene «ver» en todas sus pantallas.
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
select r.empresa_id, r.id, 'ventas', 'ver' from public.ajustes_roles r
where not exists (select 1 from public.ajustes_permisos_catalogo c where c.padre = 'ventas' and 'ver' = any (c.acciones)
  and not exists (select 1 from public.ajustes_roles_permisos p where p.rol_id = r.id and p.recurso = c.recurso and p.accion = 'ver'))
on conflict do nothing;

commit;
