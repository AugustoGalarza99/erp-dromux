-- 020 · Correcciones de la revisión de fórmulas (sesión 4 del plan formulas-cliente).
-- a) Los consumos se redondean a seis decimales (mínimo 0,000001), como ya hacían las etapas.
--    Antes, un pedido que daba más decimales se rechazaba (ej.: base 100, componente
--    12,345678 y pedido de 270). Lo que ya entraba en seis decimales da lo mismo que antes.
-- b) Costo previsto del plan y fabricación directa: usan lo que SALE (carga × factor).
--    Sin factor, dan lo mismo que antes.
-- c) Cargar en una unidad distinta de la del producto exige indicar el factor.
-- d) Función nueva para importar: rechaza la fórmula si cambió desde que se revisó el archivo.
-- Las seis primeras son copia de las vigentes con ese agregado y conservan sus permisos.
begin;

CREATE OR REPLACE FUNCTION public.create_production_job(p_company uuid, p_product uuid, p_quantity numeric, p_warehouse uuid, p_due_on date, p_note text, p_request_id uuid, p_plan uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_formula public.produccion_formulas%rowtype;
  v_plan public.produccion_planes%rowtype; v_previous public.produccion_ordenes%rowtype;
  v_payload jsonb; v_snapshot jsonb; v_job uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'produccion_ordenes','crear') then
    raise exception 'Sin permiso para crear órdenes de fabricación' using errcode='42501'; end if;
  if p_product is null or p_warehouse is null or p_request_id is null
    or p_quantity is null or p_quantity<=0 or p_quantity>=1000000000000
    or p_quantity<>round(p_quantity,6)
    or length(btrim(coalesce(p_note,''))) not between 3 and 400 then
    raise exception 'Revisá producto, cantidad, depósito y nota'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('job-create:'||p_company::text||':'||p_request_id::text,0));
  v_payload:=jsonb_build_object('product',p_product,'quantity',p_quantity,
    'warehouse',p_warehouse,'date',p_due_on,'note',btrim(p_note),'plan',p_plan);
  select * into v_previous from public.produccion_ordenes
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_previous.autor_id<>auth.uid() or v_previous.solicitud_datos<>v_payload then
      raise exception 'La solicitud ya se usó con otros datos'; end if;
    return v_previous.id;
  end if;
  select * into v_formula from public.produccion_formulas
    where empresa_id=p_company and producto_id=p_product for share;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  perform 1 from public.stock_items i where i.empresa_id=p_company and i.id=p_product
    and i.activo and i.tipo_item in ('semielaborado','producto_terminado') for share;
  if not found then raise exception 'Producto inactivo o no fabricable'; end if;
  perform 1 from public.stock_depositos w where w.empresa_id=p_company
    and w.id=p_warehouse and w.activo for share;
  if not found then raise exception 'Depósito de destino inactivo'; end if;
  if p_plan is not null then
    select * into v_plan from public.produccion_planes
      where empresa_id=p_company and id=p_plan for update;
    if not found or v_plan.estado<>'planificado' or v_plan.producto_id<>p_product
      or v_plan.deposito_id<>p_warehouse or v_plan.cantidad<>p_quantity
      or v_plan.formula_version<>v_formula.version then
      raise exception 'La planificación cambió. Revisá su fórmula y cantidades'; end if;
    if exists(select 1 from public.produccion_ordenes
      where empresa_id=p_company and plan_id=p_plan) then
      raise exception 'La planificación ya tiene una orden de fabricación'; end if;
    v_snapshot:=v_plan.componentes_copia;
  else
    select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
      'quantity',greatest(round(l.cantidad*p_quantity/v_formula.cantidad_base,6),0.000001),
      'unit_cost',private.production_unit_cost(p_company,l.componente_id))
      order by l.componente_id) into v_snapshot
    from public.produccion_formulas_lineas l
    where l.empresa_id=p_company and l.producto_id=p_product;
  end if;
  if v_snapshot is null or jsonb_array_length(v_snapshot)=0
    or exists(select 1 from jsonb_array_elements(v_snapshot) entry
      where (entry->>'quantity')::numeric<=0
        or (entry->>'quantity')::numeric<>round((entry->>'quantity')::numeric,6)) then
    raise exception 'La fórmula necesita componentes con hasta seis decimales'; end if;
  insert into public.produccion_ordenes(empresa_id,solicitud_id,solicitud_datos,
    producto_id,plan_id,cantidad_planificada,deposito_id,fecha_limite,
    formula_version,formula_copia,nota,autor_id)
  values(p_company,p_request_id,v_payload,p_product,p_plan,p_quantity,p_warehouse,
    p_due_on,v_formula.version,v_snapshot,btrim(p_note),auth.uid())
  returning id into v_job;
  return v_job;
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
    'quantity',greatest(round(l.cantidad*p_quantity/v_formula.cantidad_base,6),0.000001),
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
  -- El costo es por unidad de salida: se multiplica por lo que sale, no por lo que se carga.
  select round(private.production_unit_cost(p_company,p_product)*p_quantity
      *case when i.usa_rendimiento then i.factor_rendimiento else 1 end,2) into v_cost
    from public.stock_items i where i.empresa_id=p_company and i.id=p_product;
  insert into public.produccion_planes(empresa_id,solicitud_id,producto_id,deposito_id,
    cantidad,formula_version,costo_estimado,componentes_copia,fecha_limite,nota,autor_id,unidad_carga)
  values(p_company,p_request_id,p_product,p_warehouse,p_quantity,
    v_formula.version,v_cost,v_snapshot,p_due_on,btrim(p_note),auth.uid(),
    (select u.simbolo from public.stock_unidades u
      where u.empresa_id=p_company and u.id=v_formula.unidad_carga_id))
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_production_run(p_company uuid, p_product uuid, p_request_id uuid, p_quantity numeric, p_warehouse uuid, p_output_lot text, p_expires_on date, p_note text, p_inputs jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payload jsonb;
  v_existing public.produccion_fabricaciones%rowtype;
  v_formula public.produccion_formulas%rowtype;
  v_line record;
  v_input jsonb;
  v_required numeric;
  v_salida numeric;
  v_cost numeric;
  v_run uuid;
  v_operation uuid;
  v_output uuid;
  v_wh uuid;
  v_lot text;
  v_posted jsonb := '[]'::jsonb;
  v_post jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_company,'produccion_ordenes','crear')
    or not private.has_permission(p_company,'stock','crear') then
    raise exception 'Necesitás permisos de producción y movimientos de stock' using errcode='42501';
  end if;
  if p_request_id is null or p_quantity is null or p_quantity <= 0
    or p_quantity >= 1000000000000 or p_quantity <> round(p_quantity,6)
    or p_product is null or p_warehouse is null or p_inputs is null
    or jsonb_typeof(p_inputs) <> 'array' or length(btrim(p_note)) not between 3 and 400 then
    raise exception 'Datos de producción inválidos';
  end if;
  v_payload := jsonb_build_object('product',p_product,'quantity',p_quantity,
    'warehouse',p_warehouse,'lot',nullif(btrim(p_output_lot),''),
    'expiry',p_expires_on,'note',btrim(p_note),'inputs',p_inputs);
  select * into v_existing from public.produccion_fabricaciones
  where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.solicitud_datos <> v_payload or v_existing.autor_id <> auth.uid() then
      raise exception 'Esta solicitud ya se usó con otros datos';
    end if;
    return v_existing.id;
  end if;
  select * into v_formula from public.produccion_formulas
  where empresa_id=p_company and producto_id=p_product for share;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  -- Se consume según lo que se carga y al stock entra lo que sale.
  select round(p_quantity*case when usa_rendimiento then factor_rendimiento else 1 end,6) into v_salida
    from public.stock_items where empresa_id=p_company and id=p_product and activo for share;
  if not found then raise exception 'El producto está inactivo'; end if;
  if jsonb_array_length(p_inputs) <> (select count(*) from public.produccion_formulas_lineas
    where empresa_id=p_company and producto_id=p_product) then
    raise exception 'Seleccioná depósito y lote para cada componente';
  end if;
  v_cost := private.production_unit_cost(p_company,p_product);
  -- Se registra todo dentro de la misma transacción de PostgreSQL.
  v_run := gen_random_uuid();
  for v_line in select l.componente_id,l.cantidad,i.usa_lotes
    from public.produccion_formulas_lineas l join public.stock_items i
      on i.empresa_id=l.empresa_id and i.id=l.componente_id
    where l.empresa_id=p_company and l.producto_id=p_product order by l.componente_id loop
    select value into v_input from jsonb_array_elements(p_inputs) value
    where value->>'component_id'=v_line.componente_id::text;
    if not found or (select count(*) from jsonb_array_elements(p_inputs) value
      where value->>'component_id'=v_line.componente_id::text) <> 1 then
      raise exception 'Cada componente debe figurar una sola vez';
    end if;
    v_wh := (v_input->>'warehouse_id')::uuid;
    v_lot := nullif(btrim(v_input->>'lot_code'),'');
    v_required := greatest(round(v_line.cantidad*p_quantity/v_formula.cantidad_base,6),0.000001);
    if v_required <= 0 or v_required >= 1000000000000 or v_required <> round(v_required,6) then
      raise exception 'La cantidad requerida no admite más de seis decimales';
    end if;
    v_operation := public.post_stock_operation(p_company,v_line.componente_id,v_wh,null,
      'egreso',v_required,'Producción '||v_run::text,gen_random_uuid(),v_lot,null);
    v_posted := v_posted || jsonb_build_array(jsonb_build_object(
      'component',v_line.componente_id,'warehouse',v_wh,'quantity',v_required,
      'lot',v_lot,'cost',private.production_unit_cost(p_company,v_line.componente_id),
      'operation',v_operation));
  end loop;
  v_output := public.post_stock_operation(p_company,p_product,p_warehouse,null,
    'ingreso',v_salida,'Producción '||v_run::text,gen_random_uuid(),
    nullif(btrim(p_output_lot),''),p_expires_on);
  insert into public.produccion_fabricaciones(id,empresa_id,producto_id,formula_version,cantidad,
    deposito_id,operacion_producto_id,costo_estimado,solicitud_id,solicitud_datos,nota,autor_id)
  values(v_run,p_company,p_product,v_formula.version,v_salida,p_warehouse,
    v_output,round(v_cost*v_salida,2),p_request_id,v_payload,btrim(p_note),auth.uid());
  for v_post in select value from jsonb_array_elements(v_posted) loop
    insert into public.produccion_fabricaciones_lineas(empresa_id,fabricacion_id,componente_id,deposito_id,
      cantidad,lote_codigo,costo_unitario,operacion_stock_id)
    values(p_company,v_run,(v_post->>'component')::uuid,(v_post->>'warehouse')::uuid,
      (v_post->>'quantity')::numeric,v_post->>'lot',(v_post->>'cost')::numeric,
      (v_post->>'operation')::uuid);
  end loop;
  return v_run;
end;
$function$;

CREATE OR REPLACE FUNCTION public.produccion_previsualizar_etapas(p_empresa uuid, p_producto uuid, p_cantidad numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_lines jsonb;
begin
  if auth.uid() is null or not (private.has_permission(p_empresa,'produccion_ordenes','crear')
      or private.has_permission(p_empresa,'produccion_planificacion','ver')) then
    raise exception 'Sin permiso para consultar las etapas' using errcode='42501'; end if;
  if p_producto is null or p_cantidad is null or p_cantidad<=0 or p_cantidad>=1000000000000 then
    raise exception 'Revisá producto y cantidad'; end if;
  select jsonb_agg(jsonb_build_object('component_id',l.componente_id,
    'quantity',greatest(round(l.cantidad*p_cantidad/f.cantidad_base,6),0.000001)) order by l.componente_id) into v_lines
  from public.produccion_formulas f
  join public.produccion_formulas_lineas l on l.empresa_id=f.empresa_id and l.producto_id=f.producto_id
  where f.empresa_id=p_empresa and f.producto_id=p_producto;
  if v_lines is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(n.value-'lines' order by n.ord)
    from jsonb_array_elements(private.produccion_expandir_etapas(
      p_empresa,v_lines,array[p_producto],1,0,'[]'::jsonb)) with ordinality n(value,ord)),'[]'::jsonb);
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

CREATE OR REPLACE FUNCTION public.produccion_guardar_formula_con_carga(p_empresa uuid, p_producto uuid, p_cantidad_base numeric, p_unidad_carga uuid, p_usa_rendimiento boolean, p_factor_rendimiento numeric, p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_empresa,'produccion_formulas','editar') then
    raise exception 'Sin permiso para editar fórmulas' using errcode='42501';
  end if;
  if p_unidad_carga is not null then
    -- Una unidad desactivada solo se acepta si la fórmula ya la usaba.
    perform 1 from public.stock_unidades u where u.empresa_id=p_empresa and u.id=p_unidad_carga
      and (u.activo or exists(select 1 from public.produccion_formulas f
        where f.empresa_id=p_empresa and f.producto_id=p_producto and f.unidad_carga_id=u.id)) for share;
    if not found then raise exception 'Elegí una unidad de carga activa de esta empresa'; end if;
  end if;
  -- Sin factor, 100 litros se tomarían como 100 kilos.
  if p_unidad_carga is not null and p_usa_rendimiento is not true and not exists(
    select 1 from public.stock_items i where i.empresa_id=p_empresa and i.id=p_producto
      and i.unidad_id=p_unidad_carga) then
    raise exception 'Se carga en una unidad y sale en otra: indicá el factor'; end if;
  perform public.produccion_guardar_formula_procesos(p_empresa,p_producto,p_cantidad_base,
    p_usa_rendimiento,p_factor_rendimiento,p_usa_procesos,p_lineas,p_procesos);
  update public.produccion_formulas set unidad_carga_id=p_unidad_carga
    where empresa_id=p_empresa and producto_id=p_producto;
end;
$function$;

-- p_version_esperada: la versión que vio quien importa; 0 = la fórmula no existía.
create or replace function public.produccion_importar_formula(
  p_empresa uuid, p_producto uuid, p_version_esperada integer, p_cantidad_base numeric,
  p_unidad_carga uuid, p_usa_rendimiento boolean, p_factor_rendimiento numeric,
  p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_version integer;
begin
  if auth.uid() is null or not private.has_permission(p_empresa,'produccion_formulas','editar') then
    raise exception 'Sin permiso para editar fórmulas' using errcode='42501';
  end if;
  -- El mismo turno que usa el guardado: nadie puede cambiarla entre el control y la escritura.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('formula:'||p_empresa::text,0));
  select f.version into v_version from public.produccion_formulas f
    where f.empresa_id=p_empresa and f.producto_id=p_producto;
  if p_version_esperada is null or coalesce(v_version,0)<>p_version_esperada then
    raise exception 'La fórmula cambió mientras revisabas el archivo. Volvé a elegirlo para compararla de nuevo';
  end if;
  perform public.produccion_guardar_formula_con_carga(p_empresa,p_producto,p_cantidad_base,p_unidad_carga,
    p_usa_rendimiento,p_factor_rendimiento,p_usa_procesos,p_lineas,p_procesos);
end;
$function$;

revoke all on function public.produccion_importar_formula(uuid,uuid,integer,numeric,uuid,boolean,numeric,boolean,jsonb,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.produccion_importar_formula(uuid,uuid,integer,numeric,uuid,boolean,numeric,boolean,jsonb,jsonb)
  to authenticated;

commit;
