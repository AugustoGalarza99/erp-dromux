-- 011 · Órdenes por etapas: al ordenar un producto se crean también las órdenes de sus
-- semielaborados (todos los niveles), unidas a la orden principal. Lo fabricado en una etapa
-- queda reservado para su orden madre. La aplicación anterior sigue creando órdenes simples.
begin;

-- Vínculo entre órdenes. La clave incluye la empresa: no se puede unir órdenes de dos empresas.
alter table public.produccion_ordenes
  add column orden_madre_id uuid,
  add column orden_raiz_id uuid,
  add column nivel smallint not null default 0;
alter table public.produccion_ordenes
  add constraint produccion_ordenes_etapa_check check (
    (orden_madre_id is null) = (nivel = 0)
    and (orden_madre_id is null) = (orden_raiz_id is null)
    and orden_madre_id is distinct from id
    and nivel between 0 and 15),
  add constraint produccion_ordenes_madre_fkey foreign key (empresa_id, orden_madre_id)
    references public.produccion_ordenes (empresa_id, id),
  add constraint produccion_ordenes_raiz_fkey foreign key (empresa_id, orden_raiz_id)
    references public.produccion_ordenes (empresa_id, id);
create index produccion_ordenes_madre_idx on public.produccion_ordenes (empresa_id, orden_madre_id);
create index produccion_ordenes_raiz_idx on public.produccion_ordenes (empresa_id, orden_raiz_id);
grant select (orden_madre_id, orden_raiz_id, nivel) on table public.produccion_ordenes to authenticated;

-- Reservas de un material. Primero cada orden madre toma lo que fabricaron sus etapas (si el
-- material usa lotes, solo esos lotes). Después se reparte el resto por fecha prevista y antigüedad
-- de la familia y, dentro de una familia, las etapas más profundas antes: la madre no puede dejar
-- sin material a quienes la abastecen. Sin etapas, el resultado es el de antes.
create or replace function private.rebalance_production_reservations_item(p_company uuid, p_item uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

-- El recálculo completo usa el mismo cálculo, material por material.
create or replace function private.rebalance_production_reservations(p_company uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_item record;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  for v_item in
    select r.componente_id from public.produccion_ordenes_reservas r
      join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
      where r.empresa_id=p_company
        and (j.estado in ('pendiente','en_proceso') or r.cantidad_reservada<>0)
    union
    select a.componente_id from public.produccion_reservas_ubicaciones a where a.empresa_id=p_company
    order by 1
  loop
    perform private.rebalance_production_reservations_item(p_company,v_item.componente_id);
  end loop;
end;
$function$;

-- Al crear o cancelar varias órdenes juntas se recalcula una sola vez, al final.
create or replace function private.reserve_new_production_job()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  insert into public.produccion_ordenes_reservas
    (empresa_id,orden_id,componente_id,cantidad_requerida)
  select new.empresa_id,new.id,(x->>'component_id')::uuid,
    sum((x->>'quantity')::numeric)
  from jsonb_array_elements(new.formula_copia) x
  group by (x->>'component_id')::uuid;
  if coalesce(pg_catalog.current_setting('dromux.sin_recalculo',true),'')<>'1' then
    perform private.rebalance_production_reservations(new.empresa_id);
  end if;
  return new;
end;
$function$;

create or replace function private.release_closed_production_job()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if new.estado in ('terminada','cancelada') and old.estado <> new.estado
    and coalesce(pg_catalog.current_setting('dromux.sin_recalculo',true),'')<>'1' then
    perform private.rebalance_production_reservations(new.empresa_id);
  end if;
  return new;
end;
$function$;

-- Árbol de etapas de una lista de componentes: una por cada semielaborado con fórmula, y las de
-- sus semielaborados. Las madres quedan siempre antes que sus etapas. «madre» = 0 es la principal.
create or replace function private.produccion_expandir_etapas(
  p_company uuid, p_lineas jsonb, p_ruta uuid[], p_nivel integer, p_madre integer, p_nodos jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_line record; v_item public.stock_items%rowtype;
  v_formula public.produccion_formulas%rowtype;
  v_planned numeric; v_lines jsonb; v_index integer;
begin
  for v_line in
    select (x->>'component_id')::uuid componente_id,sum((x->>'quantity')::numeric) cantidad
    from jsonb_array_elements(p_lineas) x group by 1 order by 1
  loop
    select * into v_item from public.stock_items i
      where i.empresa_id=p_company and i.id=v_line.componente_id;
    if not found or v_item.tipo_item<>'semielaborado' or v_item.stock_infinito then continue; end if;
    select * into v_formula from public.produccion_formulas f
      where f.empresa_id=p_company and f.producto_id=v_line.componente_id for share;
    -- Sin fórmula se trata como un material más: no hay etapa que fabricar.
    if not found then continue; end if;
    if v_formula.archivado then
      raise exception 'La fórmula de «%» está archivada. Recuperala o creá la orden sin etapas',v_item.nombre; end if;
    if not v_item.activo then
      raise exception '«%» está inactivo. Activalo o creá la orden sin etapas',v_item.nombre; end if;
    if v_line.componente_id=any(p_ruta) or p_nivel>15 then
      raise exception 'Se detectó un ciclo o demasiados niveles en la fórmula de «%»',v_item.nombre; end if;
    v_index:=jsonb_array_length(p_nodos)+1;
    if v_index>49 then
      raise exception 'Se necesitarían más de 50 órdenes. Dividí el pedido o creá las etapas por separado'; end if;
    -- Cantidad a fabricar para obtener lo que pide la madre, según el rendimiento.
    v_planned:=ceil(v_line.cantidad
      /case when v_item.usa_rendimiento then v_item.factor_rendimiento else 1 end*1000000)/1000000;
    if v_planned<=0 or v_planned>=1000000000000 then
      raise exception 'La cantidad de «%» queda fuera de rango',v_item.nombre; end if;
    select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
      'quantity',greatest(round(l.cantidad*v_planned/v_formula.cantidad_base,6),0.000001))
      order by l.componente_id) into v_lines
    from public.produccion_formulas_lineas l
    where l.empresa_id=p_company and l.producto_id=v_line.componente_id;
    if v_lines is null then raise exception 'La fórmula de «%» no tiene componentes',v_item.nombre; end if;
    p_nodos:=p_nodos||jsonb_build_array(jsonb_build_object(
      'index',v_index,'parent',p_madre,'level',p_nivel,'product_id',v_line.componente_id,
      'required',v_line.cantidad,'planned',v_planned,'version',v_formula.version,'lines',v_lines));
    p_nodos:=private.produccion_expandir_etapas(p_company,v_lines,
      array_append(p_ruta,v_line.componente_id),p_nivel+1,v_index,p_nodos);
  end loop;
  return p_nodos;
end;
$function$;

-- Vista previa de las etapas, sin costos y sin crear nada.
create or replace function public.produccion_previsualizar_etapas(
  p_empresa uuid, p_producto uuid, p_cantidad numeric)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_lines jsonb;
begin
  if auth.uid() is null or not (private.has_permission(p_empresa,'produccion_ordenes','crear')
      or private.has_permission(p_empresa,'produccion_planificacion','ver')) then
    raise exception 'Sin permiso para consultar las etapas' using errcode='42501'; end if;
  if p_producto is null or p_cantidad is null or p_cantidad<=0 or p_cantidad>=1000000000000 then
    raise exception 'Revisá producto y cantidad'; end if;
  select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
    'quantity',l.cantidad*p_cantidad/f.cantidad_base) order by l.componente_id) into v_lines
  from public.produccion_formulas f
  join public.produccion_formulas_lineas l on l.empresa_id=f.empresa_id and l.producto_id=f.producto_id
  where f.empresa_id=p_empresa and f.producto_id=p_producto;
  if v_lines is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(n.value-'lines' order by n.ord)
    from jsonb_array_elements(private.produccion_expandir_etapas(
      p_empresa,v_lines,array[p_producto],1,0,'[]'::jsonb)) with ordinality n(value,ord)),'[]'::jsonb);
end;
$function$;

-- Crea la orden principal y las de sus semielaborados en un solo paso (todo o nada).
create or replace function public.produccion_crear_orden_con_etapas(
  p_empresa uuid, p_producto uuid, p_cantidad numeric, p_deposito uuid, p_fecha date,
  p_nota text, p_solicitud uuid, p_plan uuid, p_opciones jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_root public.produccion_ordenes%rowtype; v_node jsonb; v_nodes jsonb;
  v_ids uuid[]:='{}'; v_numbers bigint[]:='{}';
  v_id uuid; v_number bigint; v_parent uuid; v_parent_number bigint;
  v_parent_index integer; v_product uuid; v_snapshot jsonb; v_request uuid; v_note text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa,'produccion_ordenes','crear') then
    raise exception 'Sin permiso para crear órdenes' using errcode='42501'; end if;
  if p_solicitud is null then raise exception 'Falta el identificador de la solicitud'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('work-order:'||p_empresa::text||':'||p_solicitud::text,0));
  -- Reintento: la orden y sus etapas ya existen. La función original valida que sean los mismos datos.
  if exists(select 1 from public.produccion_ordenes
    where empresa_id=p_empresa and solicitud_id=p_solicitud) then
    return public.create_production_work_order(p_empresa,p_producto,p_cantidad,p_deposito,
      p_fecha,p_nota,p_solicitud,p_plan,p_opciones,null);
  end if;
  perform pg_catalog.set_config('dromux.sin_recalculo','1',true);
  v_id:=public.create_production_work_order(p_empresa,p_producto,p_cantidad,p_deposito,
    p_fecha,p_nota,p_solicitud,p_plan,p_opciones,null);
  select * into v_root from public.produccion_ordenes where empresa_id=p_empresa and id=v_id;
  v_nodes:=private.produccion_expandir_etapas(p_empresa,v_root.formula_copia,
    array[v_root.producto_id],1,0,'[]'::jsonb);
  -- Las etapas no heredan el envasado ni las observaciones de la orden principal.
  perform pg_catalog.set_config('dromux.work_options','',true);
  for v_node in select n.value from jsonb_array_elements(v_nodes) with ordinality n(value,ord)
    order by n.ord loop
    v_parent_index:=(v_node->>'parent')::integer;
    v_parent:=case when v_parent_index=0 then v_root.id else v_ids[v_parent_index] end;
    v_parent_number:=case when v_parent_index=0 then v_root.numero else v_numbers[v_parent_index] end;
    v_product:=(v_node->>'product_id')::uuid;
    select jsonb_agg(x.value||jsonb_build_object('unit_cost',
        private.production_unit_cost(p_empresa,(x.value->>'component_id')::uuid))
      order by x.ord) into v_snapshot
    from jsonb_array_elements(v_node->'lines') with ordinality x(value,ord);
    v_request:=md5('etapa:'||v_parent::text||':'||v_product::text)::uuid;
    v_note:='Etapa de OF '||v_parent_number::text;
    insert into public.produccion_ordenes(empresa_id,solicitud_id,solicitud_datos,producto_id,
      cantidad_planificada,deposito_id,fecha_limite,formula_version,formula_copia,nota,autor_id,
      orden_madre_id,orden_raiz_id,nivel)
    values(p_empresa,v_request,
      jsonb_build_object('product',v_product,'quantity',(v_node->>'planned')::numeric,
        'warehouse',p_deposito,'date',p_fecha,'note',v_note,'plan',null),
      v_product,(v_node->>'planned')::numeric,p_deposito,p_fecha,(v_node->>'version')::integer,
      v_snapshot,v_note,auth.uid(),v_parent,v_root.id,(v_node->>'level')::smallint)
    returning id,numero into v_id,v_number;
    v_ids:=array_append(v_ids,v_id);
    v_numbers:=array_append(v_numbers,v_number);
  end loop;
  perform pg_catalog.set_config('dromux.sin_recalculo','',true);
  perform private.rebalance_production_reservations(p_empresa);
  return v_root.id;
end;
$function$;

-- Cancela una orden y, en cascada, sus etapas en cola que no usaron material.
create or replace function public.produccion_cancelar_orden_con_etapas(
  p_empresa uuid, p_orden uuid, p_motivo text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_frontier uuid[]:=array[p_orden]; v_next uuid[]; v_child record;
  v_cancelled integer:=0; v_active jsonb:='[]'::jsonb; v_status text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa,'produccion_ordenes','gestionar') then
    raise exception 'Sin permiso para cancelar órdenes' using errcode='42501'; end if;
  if length(btrim(coalesce(p_motivo,''))) not between 5 and 300 then
    raise exception 'Indicá un motivo de al menos cinco caracteres'; end if;
  select j.estado into v_status from public.produccion_ordenes j
    where j.empresa_id=p_empresa and j.id=p_orden for update;
  if not found then raise exception 'La orden no existe en esta empresa'; end if;
  perform pg_catalog.set_config('dromux.sin_recalculo','1',true);
  -- Si la orden sigue abierta se cancela (valida materiales devueltos). Si ya se terminó o se
  -- canceló, solo se resuelven sus etapas en cola.
  if v_status in ('pendiente','en_proceso') then
    perform public.cancel_production_job(p_empresa,p_orden,p_motivo);
  end if;
  while coalesce(array_length(v_frontier,1),0)>0 loop
    v_next:='{}';
    for v_child in select j.id,j.numero,j.estado from public.produccion_ordenes j
      where j.empresa_id=p_empresa and j.orden_madre_id=any(v_frontier)
      order by j.numero for update loop
      if v_child.estado='pendiente' and not exists(select 1 from public.produccion_ordenes_eventos e
        where e.empresa_id=p_empresa and e.orden_id=v_child.id) then
        perform public.cancel_production_job(p_empresa,v_child.id,p_motivo);
        v_cancelled:=v_cancelled+1;
        v_next:=array_append(v_next,v_child.id);
      elsif v_child.estado='cancelada' then
        v_next:=array_append(v_next,v_child.id);
      elsif v_child.estado in ('pendiente','en_proceso') then
        v_active:=v_active||to_jsonb(v_child.numero);
      end if;
    end loop;
    v_frontier:=v_next;
  end loop;
  perform pg_catalog.set_config('dromux.sin_recalculo','',true);
  perform private.rebalance_production_reservations(p_empresa);
  return jsonb_build_object('cancelled',v_cancelled,'active',v_active);
end;
$function$;

-- La lista trae familias completas (orden principal y etapas): primero las que tienen trabajo activo.
create or replace function public.list_production_jobs(p_company uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_costs boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión' using errcode='42501'; end if;
  -- Sin permiso devuelve lista vacía, igual que la consulta anterior bajo RLS.
  if not (private.has_permission(p_company,'produccion_ordenes','ver') or private.has_permission(p_company,'produccion_resumen','ver')) then return '[]'::jsonb; end if;
  v_costs:=private.can_see_production_costs(p_company);
  return coalesce((
    with familias as (
      select coalesce(o.orden_raiz_id,o.id) familia,
        bool_or(o.estado in ('pendiente','en_proceso')) activa,
        max(o.creado_en) reciente,count(*) ordenes
      from public.produccion_ordenes o
      where o.empresa_id=p_company and not o.archivado
      group by 1),
    elegidas as (
      select t.familia from (
        select f.familia,
          row_number() over w puesto,
          coalesce(sum(f.ordenes) over (w rows between unbounded preceding and 1 preceding),0) previas
        from familias f
        window w as (order by f.activa desc,f.reciente desc,f.familia)) t
      where t.puesto<=70 and t.previas<250)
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
      'parent_id',j.orden_madre_id,'root_id',j.orden_raiz_id,'level',j.nivel,
      'parent_number',m.numero,'parent_status',m.estado,
      'production_job_events',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',e.id,'kind',e.tipo,'issue_id',e.entrega_id,'component_id',e.componente_id,
          'warehouse_id',e.deposito_id,'lot_code',e.lote_codigo,'quantity',e.cantidad,
          'unit_cost',case when v_costs then e.costo_unitario end,'note',e.nota,'created_at',e.creado_en)
          order by e.creado_en,e.id)
        from public.produccion_ordenes_eventos e where e.empresa_id=j.empresa_id and e.orden_id=j.id),'[]'::jsonb)
    ) order by j.creado_en desc,j.id)
    from public.produccion_ordenes j
    left join public.produccion_ordenes m on m.empresa_id=j.empresa_id and m.id=j.orden_madre_id
    where j.empresa_id=p_company and not j.archivado
      and coalesce(j.orden_raiz_id,j.id) in (select e.familia from elegidas e)),'[]'::jsonb);
end;
$function$;

-- Una orden con etapas vigentes no se retira hasta resolverlas.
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
    elsif exists(select 1 from public.produccion_ordenes where empresa_id=p_company
      and orden_madre_id=p_id and not archivado and estado<>'cancelada') then
      v_action:='blocked'; v_message:='La orden tiene etapas de semielaborados. Cancelalas o retiralas primero.';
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

revoke all on function private.produccion_expandir_etapas(uuid,jsonb,uuid[],integer,integer,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.produccion_previsualizar_etapas(uuid,uuid,numeric)
  from public, anon, authenticated, service_role;
revoke all on function public.produccion_crear_orden_con_etapas(uuid,uuid,numeric,uuid,date,text,uuid,uuid,jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.produccion_cancelar_orden_con_etapas(uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.produccion_previsualizar_etapas(uuid,uuid,numeric) to authenticated;
grant execute on function public.produccion_crear_orden_con_etapas(uuid,uuid,numeric,uuid,date,text,uuid,uuid,jsonb)
  to authenticated;
grant execute on function public.produccion_cancelar_orden_con_etapas(uuid,uuid,text) to authenticated;

-- Deja las reservas calculadas con el criterio nuevo.
select private.rebalance_production_reservations(e.id) from public.empresas e;

commit;
