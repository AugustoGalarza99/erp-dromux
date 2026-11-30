-- Deshace el cambio 011. Las órdenes se conservan, pero se pierde el vínculo con sus etapas.
begin;

CREATE OR REPLACE FUNCTION private.rebalance_production_reservations(p_company uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row record; v_slot record;
  v_needed numeric; v_remaining numeric; v_reserved numeric;
  v_taken numeric; v_assign numeric;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  delete from public.produccion_reservas_ubicaciones where empresa_id=p_company;
  for v_row in
    select r.empresa_id,r.orden_id,r.componente_id,r.cantidad_requerida,j.estado
    from public.produccion_ordenes_reservas r
    join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
    where r.empresa_id=p_company
    order by r.componente_id,j.fecha_limite asc nulls last,j.creado_en,j.id
  loop
    v_reserved:=0;
    if v_row.estado in ('pendiente','en_proceso') and not exists (
      select 1 from public.stock_items i where i.empresa_id=p_company
        and i.id=v_row.componente_id and i.stock_infinito) then
      select coalesce(sum(case when e.tipo='entrega' then e.cantidad else -e.cantidad end),0)
        into v_needed from public.produccion_ordenes_eventos e
        where e.empresa_id=p_company and e.orden_id=v_row.orden_id
          and e.componente_id=v_row.componente_id;
      v_remaining:=greatest(0,v_row.cantidad_requerida-v_needed);
      for v_slot in
        select slots.deposito_id,slots.lote_id,slots.lote_codigo,slots.cantidad
        from (
          select b.deposito_id,null::uuid lote_id,null::text lote_codigo,
            null::date vencimiento,b.cantidad,w.nombre warehouse_name
          from public.stock_saldos b
          join public.stock_items i on i.empresa_id=b.empresa_id and i.id=b.item_id
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=v_row.componente_id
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
          where lb.empresa_id=p_company and lb.item_id=v_row.componente_id
            and i.usa_lotes and lb.cantidad>0
            and (l.vencimiento is null or l.vencimiento>=v_today)
        ) slots
        order by slots.vencimiento asc nulls last,slots.warehouse_name,
          slots.deposito_id,slots.lote_codigo nulls last
      loop
        exit when v_remaining<=0;
        select coalesce(sum(a.cantidad),0) into v_taken
          from public.produccion_reservas_ubicaciones a
          where a.empresa_id=p_company and a.componente_id=v_row.componente_id
            and a.deposito_id=v_slot.deposito_id
            and a.lote_id is not distinct from v_slot.lote_id;
        v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken));
        if v_assign>0 then
          insert into public.produccion_reservas_ubicaciones(
            empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
          values(p_company,v_row.orden_id,v_row.componente_id,v_slot.deposito_id,
            v_slot.lote_id,v_slot.lote_codigo,v_assign);
          v_reserved:=v_reserved+v_assign;
          v_remaining:=v_remaining-v_assign;
        end if;
      end loop;
    end if;
    update public.produccion_ordenes_reservas
      set cantidad_reservada=v_reserved,actualizado_en=clock_timestamp()
      where empresa_id=p_company and orden_id=v_row.orden_id
        and componente_id=v_row.componente_id
        and cantidad_reservada is distinct from v_reserved;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rebalance_production_reservations_item(p_company uuid, p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row record; v_slot record;
  v_needed numeric; v_remaining numeric; v_reserved numeric;
  v_taken numeric; v_assign numeric;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  delete from public.produccion_reservas_ubicaciones
    where empresa_id=p_company and componente_id=p_item;
  for v_row in
    select r.empresa_id,r.orden_id,r.componente_id,r.cantidad_requerida,j.estado
    from public.produccion_ordenes_reservas r
    join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
    where r.empresa_id=p_company and r.componente_id=p_item
    order by r.componente_id,j.fecha_limite asc nulls last,j.creado_en,j.id
  loop
    v_reserved:=0;
    if v_row.estado in ('pendiente','en_proceso') and not exists (
      select 1 from public.stock_items i where i.empresa_id=p_company
        and i.id=v_row.componente_id and i.stock_infinito) then
      select coalesce(sum(case when e.tipo='entrega' then e.cantidad else -e.cantidad end),0)
        into v_needed from public.produccion_ordenes_eventos e
        where e.empresa_id=p_company and e.orden_id=v_row.orden_id
          and e.componente_id=v_row.componente_id;
      v_remaining:=greatest(0,v_row.cantidad_requerida-v_needed);
      for v_slot in
        select slots.deposito_id,slots.lote_id,slots.lote_codigo,slots.cantidad
        from (
          select b.deposito_id,null::uuid lote_id,null::text lote_codigo,
            null::date vencimiento,b.cantidad,w.nombre warehouse_name
          from public.stock_saldos b
          join public.stock_items i on i.empresa_id=b.empresa_id and i.id=b.item_id
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=v_row.componente_id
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
          where lb.empresa_id=p_company and lb.item_id=v_row.componente_id
            and i.usa_lotes and lb.cantidad>0
            and (l.vencimiento is null or l.vencimiento>=v_today)
        ) slots
        order by slots.vencimiento asc nulls last,slots.warehouse_name,
          slots.deposito_id,slots.lote_codigo nulls last
      loop
        exit when v_remaining<=0;
        select coalesce(sum(a.cantidad),0) into v_taken
          from public.produccion_reservas_ubicaciones a
          where a.empresa_id=p_company and a.componente_id=v_row.componente_id
            and a.deposito_id=v_slot.deposito_id
            and a.lote_id is not distinct from v_slot.lote_id;
        v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken));
        if v_assign>0 then
          insert into public.produccion_reservas_ubicaciones(
            empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
          values(p_company,v_row.orden_id,v_row.componente_id,v_slot.deposito_id,
            v_slot.lote_id,v_slot.lote_codigo,v_assign);
          v_reserved:=v_reserved+v_assign;
          v_remaining:=v_remaining-v_assign;
        end if;
      end loop;
    end if;
    update public.produccion_ordenes_reservas
      set cantidad_reservada=v_reserved,actualizado_en=clock_timestamp()
      where empresa_id=p_company and orden_id=v_row.orden_id
        and componente_id=v_row.componente_id
        and cantidad_reservada is distinct from v_reserved;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION private.reserve_new_production_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.produccion_ordenes_reservas
    (empresa_id,orden_id,componente_id,cantidad_requerida)
  select new.empresa_id,new.id,(x->>'component_id')::uuid,
    sum((x->>'quantity')::numeric)
  from jsonb_array_elements(new.formula_copia) x
  group by (x->>'component_id')::uuid;
  perform private.rebalance_production_reservations(new.empresa_id);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.release_closed_production_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.estado in ('terminada','cancelada') and old.estado <> new.estado then
    perform private.rebalance_production_reservations(new.empresa_id);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_production_jobs(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_costs boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión' using errcode='42501'; end if;
  -- Sin permiso devuelve lista vacía, igual que la consulta anterior bajo RLS.
  if not (private.has_permission(p_company,'produccion_ordenes','ver') or private.has_permission(p_company,'produccion_resumen','ver')) then return '[]'::jsonb; end if;
  v_costs:=private.can_see_production_costs(p_company);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',j.id,'number',j.numero,'yield_factor',j.factor_rendimiento,'expected_output',j.cantidad_esperada,
      'document_snapshot',j.documento_copia,'work_options',j.opciones_trabajo,
      'details_updated_at',j.detalles_actualizado_en,'product_id',j.producto_id,'plan_id',j.plan_id,
      'planned_quantity',j.cantidad_planificada,'actual_quantity',j.cantidad_real,
      'warehouse_id',j.deposito_id,'due_on',j.fecha_limite,'formula_version',j.formula_version,
      'formula_snapshot',case when v_costs then j.formula_copia
        else private.strip_snapshot_cost(j.formula_copia) end,
      'status',j.estado,'note',j.nota,'cancel_reason',j.motivo_cancelacion,'variance_note',j.nota_diferencia,
      'output_lot',j.producto_lote,'output_expiry',j.producto_vencimiento,'run_id',j.fabricacion_id,
      'created_at',j.creado_en,'started_at',j.iniciado_en,'completed_at',j.terminado_en,
      'production_job_events',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',e.id,'kind',e.tipo,'issue_id',e.entrega_id,'component_id',e.componente_id,
          'warehouse_id',e.deposito_id,'lot_code',e.lote_codigo,'quantity',e.cantidad,
          'unit_cost',case when v_costs then e.costo_unitario end,'note',e.nota,'created_at',e.creado_en)
          order by e.creado_en,e.id)
        from public.produccion_ordenes_eventos e where e.empresa_id=j.empresa_id and e.orden_id=j.id),'[]'::jsonb)
    ) order by j.creado_en desc,j.id)
    from (select * from public.produccion_ordenes
      where empresa_id=p_company and not archivado
      order by creado_en desc,id limit 70) j),'[]'::jsonb);
end;
$function$;

create or replace function public.cleanup_preview(p_company uuid, p_resource text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_target record; v_row jsonb; v_action text:='delete'; v_message text;
begin
  select * into v_target from private.cleanup_target(p_resource);
  if not found then raise exception 'Recurso desconocido'; end if;
  if auth.uid() is null or not private.has_permission(p_company,v_target.permission,'eliminar') then
    raise exception 'Necesitás permiso de eliminar en este módulo' using errcode='42501'; end if;
  execute format('select to_jsonb(t) from public.%I t where empresa_id=$1 and %I=$2',v_target.table_name,v_target.id_field)
    into v_row using p_company,p_id;
  if v_row is null then raise exception 'El registro no existe en esta empresa'; end if;
  if (v_row->>'archivado')::boolean then raise exception 'El registro ya está archivado'; end if;
  if p_resource='items' then
    if exists(select 1 from public.stock_saldos where empresa_id=p_company and item_id=p_id and cantidad<>0) then
      v_action:='blocked'; v_message:='El ítem todavía tiene stock. Regularizá sus existencias antes de retirarlo.';
    elsif exists(select 1 from public.produccion_formulas_lineas l join public.produccion_formulas f
      on f.empresa_id=l.empresa_id and f.producto_id=l.producto_id where l.empresa_id=p_company
        and (l.componente_id=p_id or l.producto_id=p_id) and not f.archivado) then
      v_action:='blocked'; v_message:='El ítem forma parte de una fórmula activa. Modificá o archivá esa fórmula primero.';
    elsif exists(select 1 from public.produccion_ordenes j where j.empresa_id=p_company and j.estado in ('pendiente','en_proceso')
      and (j.producto_id=p_id or exists(select 1 from jsonb_array_elements(j.formula_copia) x where x->>'component_id'=p_id::text)))
      or exists(select 1 from public.produccion_planes p where p.empresa_id=p_company and p.estado='planificado'
        and (p.producto_id=p_id or exists(select 1 from jsonb_array_elements(p.componentes_copia) x where x->>'component_id'=p_id::text)))
      or exists(select 1 from public.compras_ordenes_lineas l join public.compras_ordenes o on o.empresa_id=l.empresa_id and o.id=l.orden_compra_id
        where l.empresa_id=p_company and l.item_id=p_id and o.estado in ('abierta','parcial') and l.cantidad_recibida<l.cantidad) then
      v_action:='blocked'; v_message:='El ítem tiene fabricación, planificación o compras pendientes. Resolvé esas operaciones primero.';
    end if;
  elsif p_resource='tipos_cambio' then
    if exists(select 1 from public.stock_items where empresa_id=p_company and activo and tipo_cambio_referencia_id=p_id)
      or exists(select 1 from public.compras_proveedores_items q join public.stock_items i on i.empresa_id=q.empresa_id and i.id=q.item_id
        join public.compras_proveedores s on s.empresa_id=q.empresa_id and s.id=q.proveedor_id
        where q.empresa_id=p_company and q.tipo_cambio_id=p_id and i.activo and s.activo) then
      v_action:='blocked'; v_message:='Este dólar se usa en costos actuales. Cambiá primero el tipo de dólar de esos ítems o proveedores.';
    end if;
  elsif p_resource='formulas' then
    if exists(select 1 from public.produccion_ordenes where empresa_id=p_company and producto_id=p_id and estado in ('pendiente','en_proceso'))
      or exists(select 1 from public.produccion_planes where empresa_id=p_company and producto_id=p_id and estado='planificado') then
      v_action:='blocked'; v_message:='Hay órdenes o planes pendientes de este producto. Terminá o cancelá el trabajo primero.';
    end if;
  elsif p_resource='ordenes' then
    if v_row->>'estado'='en_proceso' or (v_row->>'estado'='pendiente' and exists(
      select 1 from public.produccion_ordenes_eventos where empresa_id=p_company and orden_id=p_id)) then
      v_action:='blocked'; v_message:='La orden está en proceso o tiene entregas. Completala o devolvé los materiales y cancelala antes de retirarla.';
    end if;
  elsif p_resource='fabricaciones' then v_action:='archive';
  elsif p_resource='planes' and v_row->>'estado'='planificado' and exists(
    select 1 from public.produccion_ordenes where empresa_id=p_company and plan_id=p_id) then
    v_action:='blocked'; v_message:='El plan tiene una orden vinculada. Gestioná primero esa orden.';
  elsif p_resource='remitos' then v_action:='archive';
  end if;
  if v_action='delete' and private.cleanup_has_references(p_company,p_resource,p_id) then v_action:='archive'; end if;
  if v_action='delete' then v_message:='Se eliminará definitivamente este registro sin uso. La acción no se puede deshacer.'; end if;
  if v_action='archive' then v_message:=case when p_resource='remitos'
    then 'El remito saldrá del listado, conservando la entrega y su historial. Archivar NO devuelve mercadería al stock. Para devolverla usá Anular entrega.'
    else 'El registro tiene información relacionada. Saldrá del listado y conservará sus movimientos, costos y vínculos. Podés recuperarlo en Archivados.' end; end if;
  return jsonb_build_object('action',v_action,'message',v_message);
end
$function$;

drop function if exists public.produccion_cancelar_orden_con_etapas(uuid,uuid,text);
drop function if exists public.produccion_crear_orden_con_etapas(uuid,uuid,numeric,uuid,date,text,uuid,uuid,jsonb);
drop function if exists public.produccion_previsualizar_etapas(uuid,uuid,numeric);
drop function if exists private.produccion_expandir_etapas(uuid,jsonb,uuid[],integer,integer,jsonb);

-- Al quitar las columnas se van también sus índices, claves y control.
alter table public.produccion_ordenes
  drop constraint if exists produccion_ordenes_etapa_check,
  drop constraint if exists produccion_ordenes_madre_fkey,
  drop constraint if exists produccion_ordenes_raiz_fkey,
  drop column if exists orden_madre_id,
  drop column if exists orden_raiz_id,
  drop column if exists nivel;

select private.rebalance_production_reservations(e.id) from public.empresas e;

commit;
