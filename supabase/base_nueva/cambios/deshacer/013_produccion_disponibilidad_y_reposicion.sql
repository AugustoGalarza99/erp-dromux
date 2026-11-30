-- Deshace el cambio 013: vuelve la reposición anterior y se quita la disponibilidad por etapas.
-- No toca datos. La aplicación nueva sigue funcionando sin estas dos mejoras.
begin;

drop function public.produccion_disponibilidad_por_etapas(uuid, uuid, numeric);
drop function public.erp_replenishment_forecast(uuid);

CREATE OR REPLACE FUNCTION public.erp_replenishment_forecast(p_company uuid)
 RETURNS TABLE(item_id uuid, item_code text, item_name text, unit_symbol text, physical numeric, usable numeric, reserved numeric, free numeric, pending_purchase numeric, minimum_stock numeric, consumed_60d numeric, history_days integer, daily_use numeric, days_left numeric, supplier_id uuid, supplier_name text, lead_time_days integer, suggested_quantity numeric, alert_level text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with scope as (
    select i.id, i.codigo, i.nombre, i.stock_minimo, i.usa_lotes, u.simbolo
    from public.stock_items i
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    where i.empresa_id=p_company and i.activo and not i.stock_infinito
      and i.tipo_item in ('materia_prima','semielaborado','insumo')
      and auth.uid() is not null
      and private.has_permission(p_company,'stock_saldos','ver')
      and true
      and private.has_permission(p_company,'produccion_reposicion','ver')
  ), snapshot as (
    select i.*,
      coalesce(b.physical,0) as physical,
      coalesce(us.usable,0) as usable,
      coalesce(r.reserved,0) as reserved,
      coalesce(po.pending,0) as pending_purchase,
      coalesce(m.consumed,0) as consumed_60d,
      m.first_issue,
      s.proveedor_id,s.supplier_name,coalesce(s.lead_days,7) as lead_days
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
  )
  select d.id,d.codigo,d.nombre,d.simbolo,d.physical,d.usable,d.reserved,d.free_stock,
    d.pending_purchase,d.stock_minimo,d.consumed_60d,d.observation_days,d.rate,
    case when d.rate>0 then round(d.free_stock/d.rate,1) else null end,
    d.proveedor_id,d.supplier_name,d.lead_days,
    greatest(0,ceil(greatest(d.stock_minimo,
      d.rate*(d.lead_days+7)) - d.free_stock-d.pending_purchase)),
    case
      when d.free_stock<=0 and d.pending_purchase<=0 then 'critical'
      when d.rate>0 and d.free_stock/d.rate<=d.lead_days then 'critical'
      when d.free_stock<d.stock_minimo then 'warning'
      when d.rate>0 and d.free_stock/d.rate<=d.lead_days+7 then 'warning'
      else 'ok'
    end
  from demand d
  order by case
    when d.free_stock<=0 and d.pending_purchase<=0 then 0
    when d.rate>0 and d.free_stock/d.rate<=d.lead_days then 0
    when d.free_stock<d.stock_minimo then 1
    when d.rate>0 and d.free_stock/d.rate<=d.lead_days+7 then 1
    else 2 end,d.nombre;
$function$;

revoke all on function public.erp_replenishment_forecast(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.erp_replenishment_forecast(uuid) to authenticated;

commit;
