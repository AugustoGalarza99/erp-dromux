-- Deshacer 019. Se pierden la unidad de carga de las fórmulas, órdenes y planes, y los controles
-- configurados. Cantidades, stock y costos no cambian. Las órdenes ya creadas conservan la copia
-- de sus controles dentro de `documento_copia`; la aplicación anterior la ignora.
begin;

drop function if exists public.produccion_guardar_formula_con_carga(uuid,uuid,numeric,uuid,boolean,numeric,boolean,jsonb,jsonb);
drop function if exists public.produccion_guardar_controles_documento(uuid,jsonb);

CREATE OR REPLACE FUNCTION private.prepare_production_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_factor numeric; v_options jsonb;
begin
  insert into public.empresas_numeradores(empresa_id,documento,proximo_numero) values(new.empresa_id,'orden_fabricacion',2)
    on conflict(empresa_id,documento) do update set proximo_numero=public.empresas_numeradores.proximo_numero+1
    returning proximo_numero-1 into new.numero;
  select case when usa_rendimiento then factor_rendimiento else 1 end into v_factor
    from public.stock_items where empresa_id=new.empresa_id and id=new.producto_id;
  new.factor_rendimiento:=coalesce(v_factor,1);
  new.cantidad_esperada:=round(new.cantidad_planificada*new.factor_rendimiento,6);
  if new.cantidad_esperada<=0 or new.cantidad_esperada>=1000000000000 then raise exception 'Salida esperada fuera de rango'; end if;
  select jsonb_build_object('code',documento_codigo,'revision',revision,'labels',observaciones_etiquetas)
    into new.documento_copia from public.produccion_documentos_config where empresa_id=new.empresa_id;
  new.documento_copia:=coalesce(new.documento_copia,'{}');
  v_options:=nullif(pg_catalog.current_setting('dromux.work_options',true),'')::jsonb;
  new.opciones_trabajo_solicitadas:=coalesce(v_options,'{}');
  new.opciones_trabajo:=private.snapshot_work_options(new.empresa_id,coalesce(v_options,'{}'));
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.produccion_expandir_etapas(p_company uuid, p_lineas jsonb, p_ruta uuid[], p_nivel integer, p_madre integer, p_nodos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION private.erp_production_alerts(p_company uuid)
 RETURNS TABLE(alert_key text, fingerprint text, severity text, title text, detail text, destination text, occurred_on date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_company, 'inicio', 'ver') then
    raise exception 'Sin acceso al centro operativo' using errcode = '42501';
  end if;

  if private.has_permission(p_company,'produccion_resumen','ver') then
    return query
    select 'job:' || j.id::text,
      j.estado || ':' || coalesce(j.fecha_limite::text, ''),
      case when j.fecha_limite < v_today then 'critical' else 'warning' end,
      case when j.fecha_limite < v_today then 'Fabricación fuera de plazo'
        else 'Fabricación próxima a vencer' end,
      i.nombre || ' · ' || j.cantidad_planificada::text || ' ' || u.simbolo ||
        ' · Fecha prevista: ' || to_char(j.fecha_limite, 'DD/MM/YYYY'),
      '/production/orders?job=' || j.id::text, j.fecha_limite
    from public.produccion_ordenes j
    join public.stock_items i on i.empresa_id = j.empresa_id and i.id = j.producto_id
    join public.stock_unidades u on u.empresa_id = i.empresa_id and u.id = i.unidad_id
    where j.empresa_id = p_company and j.estado in ('pendiente', 'en_proceso')
      and j.fecha_limite <= v_today + 3;
  end if;

  if private.has_permission(p_company,'stock_saldos','ver')
    and private.has_permission(p_company, 'items', 'ver') then
    return query
    select 'stock:' || i.id::text,
      i.stock_minimo::text || ':' || coalesce(b.total, 0)::text,
      case when coalesce(b.total, 0) <= 0 then 'critical' else 'warning' end,
      case when coalesce(b.total, 0) <= 0 then 'Ítem sin existencias'
        else 'Stock bajo el mínimo' end,
      i.nombre || ' · Disponible físico: ' || coalesce(b.total, 0)::text ||
        ' ' || u.simbolo || ' · Mínimo: ' || i.stock_minimo::text || ' ' || u.simbolo,
      '/inventory/stock', v_today
    from public.stock_items i
    join public.stock_unidades u on u.empresa_id = i.empresa_id and u.id = i.unidad_id
    left join lateral (
      select sum(sb.cantidad) as total from public.stock_saldos sb
      where sb.empresa_id = i.empresa_id and sb.item_id = i.id
    ) b on true
    where i.empresa_id = p_company and i.activo
      and i.tipo_item in ('materia_prima', 'semielaborado', 'insumo', 'producto_terminado')
      and i.stock_minimo > 0 and coalesce(b.total, 0) < i.stock_minimo;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_production_plan(p_company uuid, p_product uuid, p_quantity numeric, p_warehouse uuid, p_due_on date, p_note text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_formula public.produccion_formulas%rowtype;
  v_previous public.produccion_planes%rowtype;
  v_snapshot jsonb;
  v_cost numeric;
  v_id uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'produccion_planificacion','crear') then
    raise exception 'Sin permiso para planificar producción' using errcode='42501';
  end if;
  if p_request_id is null or p_product is null or p_warehouse is null
    or p_quantity is null or p_quantity <= 0 or p_quantity >= 1000000000000
    or p_quantity <> round(p_quantity,6)
    or p_note is null or length(btrim(p_note)) not between 3 and 400 then
    raise exception 'Revisá producto, cantidad, depósito y nota';
  end if;
  select * into v_previous from public.produccion_planes
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_previous.autor_id <> auth.uid() or v_previous.producto_id <> p_product
      or v_previous.cantidad <> p_quantity or v_previous.deposito_id <> p_warehouse
      or v_previous.fecha_limite is distinct from p_due_on or v_previous.nota <> btrim(p_note) then
      raise exception 'Esta solicitud ya se utilizó con otros datos';
    end if;
    return v_previous.id;
  end if;
  select * into v_formula from public.produccion_formulas
    where empresa_id=p_company and producto_id=p_product for share;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  perform 1 from public.stock_items where empresa_id=p_company and id=p_product
    and activo and tipo_item in ('semielaborado','producto_terminado') for share;
  if not found then raise exception 'El producto está inactivo'; end if;
  perform 1 from public.stock_depositos where empresa_id=p_company
    and id=p_warehouse and activo for share;
  if not found then raise exception 'El depósito está inactivo'; end if;
  select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
    'quantity',l.cantidad*p_quantity/v_formula.cantidad_base,
    'unit_cost',private.production_unit_cost(p_company,l.componente_id))
    order by l.componente_id)
  into v_snapshot from public.produccion_formulas_lineas l
  where l.empresa_id=p_company and l.producto_id=p_product;
  if v_snapshot is null then raise exception 'La fórmula no tiene componentes'; end if;
  if exists (select 1 from jsonb_array_elements(v_snapshot) component
    where (component->>'quantity')::numeric <= 0
      or (component->>'quantity')::numeric >= 1000000000000
      or (component->>'quantity')::numeric <> round((component->>'quantity')::numeric,6)) then
    raise exception 'Esta cantidad genera consumos con más de seis decimales';
  end if;
  v_cost := round(private.production_unit_cost(p_company,p_product)*p_quantity,2);
  insert into public.produccion_planes(empresa_id,solicitud_id,producto_id,deposito_id,
    cantidad,formula_version,costo_estimado,componentes_copia,fecha_limite,nota,autor_id)
  values(p_company,p_request_id,p_product,p_warehouse,p_quantity,
    v_formula.version,v_cost,v_snapshot,p_due_on,btrim(p_note),auth.uid())
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_production_items(p_company uuid, p_include_inactive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cost boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión' using errcode='42501'; end if;
  if not private.has_permission(p_company,'items','ver') then return '[]'::jsonb; end if;
  v_cost:=private.can_see_reference_cost(p_company);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',i.id,'code',i.codigo,'name',i.nombre,'active',i.activo,'item_type',i.tipo_item,
      'track_lots',i.usa_lotes,'infinite_stock',i.stock_infinito,'yield_enabled',i.usa_rendimiento,
      'yield_factor',i.factor_rendimiento,
      'reference_unit_cost',case when v_cost then i.costo_unitario_referencia end,
      'has_reference_cost',i.costo_unitario_referencia is not null,
      'units',jsonb_build_object('symbol',u.simbolo)
    ) order by i.nombre,i.id)
    from (select * from public.stock_items
      where empresa_id=p_company and (coalesce(p_include_inactive,false) or activo)
        and tipo_item in ('materia_prima','semielaborado','producto_terminado','insumo')
      order by nombre,id limit 500) i
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id),'[]'::jsonb);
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

CREATE OR REPLACE FUNCTION public.list_production_plans(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_costs boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión' using errcode='42501'; end if;
  -- Sin permiso devuelve lista vacía, igual que la consulta anterior bajo RLS.
  if not private.has_permission(p_company,'produccion_planificacion','ver') then return '[]'::jsonb; end if;
  v_costs:=private.can_see_production_costs(p_company);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',p.id,'product_id',p.producto_id,'warehouse_id',p.deposito_id,'quantity',p.cantidad,
      'formula_version',p.formula_version,'estimated_cost',case when v_costs then p.costo_estimado end,
      'component_snapshot',case when v_costs then p.componentes_copia
        else private.strip_snapshot_cost(p.componentes_copia) end,
      'due_on',p.fecha_limite,'note',p.nota,'status',p.estado,'run_id',p.fabricacion_id,'created_at',p.creado_en
    ) order by p.creado_en desc,p.id)
    from (select * from public.produccion_planes
      where empresa_id=p_company and not archivado
      order by creado_en desc,id limit 100) p),'[]'::jsonb);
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
    'quantity',l.cantidad*p_cantidad/v_formula.cantidad_base) order by l.componente_id) into v_raiz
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
      (n->>'required')::numeric requerido,(n->>'planned')::numeric a_fabricar,n->'lines' lineas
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
        'a_fabricar',e.a_fabricar,'libre',greatest(0,x.utilizable-x.reservado))
        order by e.indice)
      from etapas e join existencias x on x.item_id=e.producto_id),'[]'::jsonb))
  into v_resultado;
  return v_resultado;
end;
$function$;

alter table public.produccion_documentos_config drop column if exists controles;
alter table public.produccion_planes drop column if exists unidad_carga;
alter table public.produccion_ordenes drop column if exists unidad_carga;
alter table public.produccion_formulas drop column if exists unidad_carga_id;

commit;
