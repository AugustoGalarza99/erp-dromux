-- 013 · «¿Alcanza el stock?» por todos los niveles y reposición que distingue lo que se compra de
-- lo que se fabrica. La aplicación anterior sigue funcionando: la función nueva no la usa y las
-- columnas nuevas de la reposición se agregan al final.
begin;

-- Materiales necesarios si se fabrican todas las etapas, igual que al crear la orden con etapas.
-- No devuelve costos. No es STABLE porque el árbol de etapas bloquea las fórmulas que lee.
create or replace function public.produccion_disponibilidad_por_etapas(
  p_empresa uuid, p_producto uuid, p_cantidad numeric)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

revoke all on function public.produccion_disponibilidad_por_etapas(uuid, uuid, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.produccion_disponibilidad_por_etapas(uuid, uuid, numeric)
  to authenticated;

-- Reposición. Cambia el tipo de retorno, así que hay que borrar y volver a crear.
-- Un semielaborado con fórmula activa «se fabrica»: no se sugiere comprarlo, y su urgencia mira
-- lo que ya está en fabricación y lo que las órdenes abiertas todavía esperan.
drop function public.erp_replenishment_forecast(uuid);

create function public.erp_replenishment_forecast(p_company uuid)
 returns table(item_id uuid, item_code text, item_name text, unit_symbol text, physical numeric,
   usable numeric, reserved numeric, free numeric, pending_purchase numeric, minimum_stock numeric,
   consumed_60d numeric, history_days integer, daily_use numeric, days_left numeric,
   supplier_id uuid, supplier_name text, lead_time_days integer, suggested_quantity numeric,
   alert_level text, accion text, en_fabricacion numeric, pendiente_ordenes numeric,
   sugerido_fabricar numeric, cantidad_a_ordenar numeric)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with scope as (
    select i.id, i.codigo, i.nombre, i.stock_minimo, i.usa_lotes, u.simbolo,
      case when i.usa_rendimiento then i.factor_rendimiento else 1 end as rendimiento,
      i.tipo_item='semielaborado' and exists(
        select 1 from public.produccion_formulas f
        where f.empresa_id=i.empresa_id and f.producto_id=i.id and not f.archivado) as se_fabrica
    from public.stock_items i
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    where i.empresa_id=p_company and i.activo and not i.stock_infinito
      and i.tipo_item in ('materia_prima','semielaborado','insumo')
      and auth.uid() is not null
      and private.has_permission(p_company,'stock_saldos','ver')
      and private.has_permission(p_company,'produccion_reposicion','ver')
  ), snapshot as (
    select i.*,
      coalesce(b.physical,0) as physical,
      coalesce(us.usable,0) as usable,
      coalesce(r.reserved,0) as reserved,
      coalesce(po.pending,0) as pending_purchase,
      coalesce(m.consumed,0) as consumed_60d,
      m.first_issue,
      -- El plazo del proveedor es de compra: lo que se fabrica usa siete días.
      s.proveedor_id,s.supplier_name,
      case when i.se_fabrica then 7 else coalesce(s.lead_days,7) end as lead_days,
      coalesce(fab.cantidad,0) as fabricando,
      coalesce(dem.cantidad,0) as esperado
    from scope i
    left join lateral (
      select sum(b.cantidad) physical from public.stock_saldos b
      where b.empresa_id=p_company and b.item_id=i.id
    ) b on true
    left join lateral (
      select sum(q.cantidad) usable from (
        select b.cantidad from public.stock_saldos b
        join public.stock_depositos w on w.empresa_id=b.empresa_id
          and w.id=b.deposito_id and w.activo
        where b.empresa_id=p_company and b.item_id=i.id and not i.usa_lotes
        union all
        select lb.cantidad from public.stock_lotes_saldos lb
        join public.stock_depositos w on w.empresa_id=lb.empresa_id
          and w.id=lb.deposito_id and w.activo
        join public.stock_lotes l on l.empresa_id=lb.empresa_id
          and l.item_id=lb.item_id and l.id=lb.lote_id
        where lb.empresa_id=p_company and lb.item_id=i.id and i.usa_lotes
          and (l.vencimiento is null or l.vencimiento >=
            (now() at time zone 'America/Argentina/Buenos_Aires')::date)
      ) q
    ) us on true
    left join lateral (
      select sum(a.cantidad) reserved from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_company and a.componente_id=i.id
        and j.estado in ('pendiente','en_proceso')
    ) r on true
    left join lateral (
      select sum(l.cantidad-l.cantidad_recibida) pending
      from public.compras_ordenes_lineas l
      join public.compras_ordenes o on o.empresa_id=l.empresa_id and o.id=l.orden_compra_id
      where l.empresa_id=p_company and l.item_id=i.id
        and o.estado in ('abierta','parcial')
    ) po on true
    left join lateral (
      select sum(-m.variacion) consumed, min(m.creado_en) first_issue
      from public.stock_movimientos m
      where m.empresa_id=p_company and m.item_id=i.id and m.tipo='egreso'
        and m.creado_en >= now()-interval '60 days'
    ) m on true
    left join lateral (
      select si.proveedor_id,s.nombre supplier_name,s.demora_dias lead_days
      from public.compras_proveedores_items si
      join public.compras_proveedores s on s.empresa_id=si.empresa_id
        and s.id=si.proveedor_id and s.activo
      where si.empresa_id=p_company and si.item_id=i.id
      order by si.preferido desc,s.nombre,s.id limit 1
    ) s on true
    left join lateral (
      select sum(j.cantidad_esperada) cantidad from public.produccion_ordenes j
      where i.se_fabrica and j.empresa_id=p_company and j.producto_id=i.id
        and j.estado in ('pendiente','en_proceso')
    ) fab on true
    left join lateral (
      -- Lo que las órdenes abiertas todavía necesitan y no tienen ni entregado ni reservado.
      select sum(greatest(0,r.cantidad_requerida-r.cantidad_reservada-coalesce(en.cantidad,0))) cantidad
      from public.produccion_ordenes_reservas r
      join public.produccion_ordenes j on j.empresa_id=r.empresa_id and j.id=r.orden_id
        and j.estado in ('pendiente','en_proceso')
      left join lateral (
        select sum(case when e.tipo='entrega' then e.cantidad else -e.cantidad end) cantidad
        from public.produccion_ordenes_eventos e
        where e.empresa_id=r.empresa_id and e.orden_id=r.orden_id and e.componente_id=r.componente_id
      ) en on true
      where i.se_fabrica and r.empresa_id=p_company and r.componente_id=i.id
    ) dem on true
  ), metrics as (
    select x.*,
      greatest(0,x.usable-x.reserved) as free_stock,
      case when x.first_issue is null then 0
        else least(60,greatest(1,
          (now() at time zone 'America/Argentina/Buenos_Aires')::date
            - (x.first_issue at time zone 'America/Argentina/Buenos_Aires')::date + 1))
      end as observation_days
    from snapshot x
  ), demand as (
    select x.*,
      case when observation_days>=14 then round(consumed_60d/observation_days,6)
        else 0::numeric end as rate
    from metrics x
  ), cobertura as (
    -- Con lo libre, lo comprado y lo que se está fabricando, descontando lo que esperan las órdenes.
    select d.*,
      d.free_stock+d.pending_purchase+d.fabricando-d.esperado as disponible_futuro,
      greatest(d.stock_minimo,d.rate*(d.lead_days+7)) as objetivo
    from demand d
  ), niveles as (
    select c.*,
      case
        when c.se_fabrica then case
          when c.disponible_futuro<0 then 'critical'
          when c.disponible_futuro<=0 and (c.stock_minimo>0 or c.rate>0) then 'critical'
          when c.rate>0 and c.disponible_futuro/c.rate<=c.lead_days then 'critical'
          when c.disponible_futuro<c.stock_minimo then 'warning'
          when c.rate>0 and c.disponible_futuro/c.rate<=c.lead_days+7 then 'warning'
          else 'ok' end
        when c.free_stock<=0 and c.pending_purchase<=0 then 'critical'
        when c.rate>0 and c.free_stock/c.rate<=c.lead_days then 'critical'
        when c.free_stock<c.stock_minimo then 'warning'
        when c.rate>0 and c.free_stock/c.rate<=c.lead_days+7 then 'warning'
        else 'ok'
      end as nivel,
      case when c.se_fabrica
        then greatest(0,ceil(c.objetivo-c.disponible_futuro)) else 0::numeric end as a_fabricar
    from cobertura c
  )
  select n.id,n.codigo,n.nombre,n.simbolo,n.physical,n.usable,n.reserved,n.free_stock,
    n.pending_purchase,n.stock_minimo,n.consumed_60d,n.observation_days,n.rate,
    -- La cobertura de lo que se fabrica mira lo mismo que su estado.
    case when n.rate>0 then round(case when n.se_fabrica
      then greatest(0,n.disponible_futuro) else n.free_stock end/n.rate,1) else null end,
    n.proveedor_id,n.supplier_name,n.lead_days,
    case when n.se_fabrica then 0::numeric
      else greatest(0,ceil(n.objetivo-n.free_stock-n.pending_purchase)) end,
    n.nivel,
    case when n.se_fabrica then 'fabricar' else 'comprar' end,
    n.fabricando,n.esperado,n.a_fabricar,
    -- La orden se carga antes del rendimiento: se pide lo necesario para obtener lo sugerido.
    ceil(n.a_fabricar/n.rendimiento*1000000)/1000000
  from niveles n
  order by case n.nivel when 'critical' then 0 when 'warning' then 1 else 2 end,n.nombre;
$function$;

revoke all on function public.erp_replenishment_forecast(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.erp_replenishment_forecast(uuid) to authenticated;

commit;
