-- 030 · Revisión crítica de Ventas. Corrige permisos, dinero y mensajes. No modifica datos guardados.
-- 1. Quien solo despacha deja de poder leer importes de las ventas; nadie lee por la aplicación el pedido original con los precios.
-- 2. El cobro de una venta no admite fechas futuras ni de hace más de dos años, y el efectivo entra solo en una caja (como en los recibos).
-- 3. Una devolución posterior a una bonificación no devuelve más de lo que queda de cada alícuota.
--    Una nota de crédito en curso se termina antes de recibir una devolución: si no, podía quedar autorizada sin acreditarse.
-- 3b. Con Finanzas apagada se puede anular un cobro o un pago de comisión que había pasado por una cuenta.
-- 3c. Dos operaciones a la vez no se traban: órdenes de fabricación, liquidaciones y activar lotes.
-- 3d. La ganancia resta las bonificaciones por nota de crédito. La nota usa la misma clasificación de IVA 0 que su factura.
-- 4. El error de CUIT nombra al cliente (el de la empresa ya se avisa como dato fiscal faltante). 5. Listado de las ventas que quedaron sin vendedor.
begin;

-- ---------- 1. Quién lee las ventas ----------
create function private.venta_visible(p_empresa uuid, p_venta uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = p_venta
    and (v.autor_id = (select auth.uid()) or private.has_permission(p_empresa, 'ventas_de_todos', 'ver')))
$function$;

-- Lo único que un remito necesita de la venta, sin importes.
create function public.ventas_datos_de_remitos(p_empresa uuid, p_ventas uuid[])
returns table(id uuid, numero bigint, cliente_nombre text, pedido_id uuid)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  -- Los remitos también se listan en Stock y Producción: sin permiso de entregas no hay datos, pero no es un error.
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_entregas', 'ver') then return; end if;
  if cardinality(p_ventas) > 200 then raise exception 'Hasta 200 ventas por consulta'; end if;
  return query select v.id, v.numero, v.cliente_nombre, v.pedido_id from public.ventas v
    where v.empresa_id = p_empresa and v.id = any (p_ventas) and private.venta_visible(p_empresa, v.id);
end;
$function$;

-- Leer ventas pide ver Ventas o Cobranzas: despachar no alcanza.
alter policy ventas_read on public.ventas using (((( SELECT private.has_permission(ventas.empresa_id, 'ventas_pedidos'::text, 'ver'::text) AS has_permission) OR ( SELECT private.has_permission(ventas.empresa_id, 'ventas_cobranzas'::text, 'ver'::text) AS has_permission)) AND ((autor_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission(ventas.empresa_id, 'ventas_de_todos'::text, 'ver'::text) AS has_permission))));
alter policy stock_remitos_read on public.stock_remitos using ((( SELECT private.has_permission(stock_remitos.empresa_id, 'stock_remitos'::text, 'ver'::text) AS has_permission) OR ((tipo = 'produccion'::text) AND ( SELECT private.has_permission(stock_remitos.empresa_id, 'produccion_ordenes'::text, 'ver'::text) AS has_permission)) OR ((tipo = 'venta'::text) AND ( SELECT private.has_permission(stock_remitos.empresa_id, 'ventas_entregas'::text, 'ver'::text) AS has_permission) AND private.venta_visible(empresa_id, venta_id))));

-- Todas las columnas menos la solicitud original, que lleva los precios de cada producto.
revoke select on table public.ventas from authenticated;
grant select (id, empresa_id, numero, cliente_id, cliente_nombre, cliente_identificacion_fiscal, nota, total, autor_id, creado_en, pedido_id, entregado_por, vence_en, total_impuesto, impuestos_detalle, total_a_cobrar, marca, clase, mostrador, cliente_documento_tipo) on table public.ventas to authenticated;

-- ---------- 2, 3 y 4. Funciones corregidas ----------
CREATE OR REPLACE FUNCTION public.post_sale_payment(p_company uuid, p_sale uuid, p_amount numeric, p_method text, p_paid_on date, p_reference text, p_note text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.ventas_cobros%rowtype;
  v_sale public.ventas%rowtype;
  v_payment uuid;
  v_reference text := btrim(p_reference);
  v_note text := btrim(p_note);
  v_autor uuid := private.autor_de_ventas_visible(p_company);
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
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
  -- De a un cobro por cliente, también si hay dos operadores.
  perform private.ventas_tomar_cuenta(p_company,(select cliente_id from public.ventas where empresa_id=p_company and id=p_sale));
  select * into v_existing from public.ventas_cobros
  where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id <> auth.uid() or v_existing.venta_id is distinct from p_sale
      or v_existing.importe <> p_amount or v_existing.medio_pago <> p_method
      or v_existing.fecha_pago <> p_paid_on or v_existing.referencia <> v_reference
      or v_existing.nota <> v_note then
      raise exception 'La solicitud ya fue utilizada con otros datos';
    end if;
    return v_existing.id;
  end if;
  -- La misma regla que en los recibos.
  if p_paid_on > v_hoy or p_paid_on < v_hoy - 730 then
    raise exception 'La fecha del cobro no puede ser futura ni de hace más de dos años'; end if;
  select * into v_sale from public.ventas
    where empresa_id=p_company and id=p_sale and (v_autor is null or autor_id=v_autor);
  if not found then raise exception 'Venta inexistente'; end if;
  if p_amount > private.ventas_pendiente(p_company,p_sale) then
    raise exception 'El cobro supera el saldo pendiente de la venta';
  end if;
  perform private.ventas_guardar_recibo(p_company,v_sale.cliente_id,null,p_paid_on,v_note,
    jsonb_build_array(jsonb_build_object('medio_pago',p_method,'importe',p_amount,'referencia',v_reference,'solicitud_id',p_request_id)),
    jsonb_build_array(jsonb_build_object('venta_id',p_sale,'importe',p_amount)),p_request_id,
    jsonb_build_object('venta_id',p_sale));
  select id into v_payment from public.ventas_cobros where empresa_id=p_company and solicitud_id=p_request_id;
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
  perform 1 from public.finanzas_cuentas where empresa_id=p_company and id=p_account and activo
    and (p_method is distinct from 'efectivo' or tipo='caja');
  if not found then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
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

CREATE OR REPLACE FUNCTION public.assign_sale_payment_account(p_company uuid, p_payment uuid, p_account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_medio text;
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','editar') then
    raise exception 'Sin permiso para asignar cobros' using errcode='42501'; end if;
  select medio_pago into v_medio from public.ventas_cobros where empresa_id=p_company and id=p_payment and medio_pago<>'pago_a_tercero';
  if not found then raise exception 'Cobro inexistente o que no pasa por la caja'; end if;
  perform 1 from public.finanzas_cuentas where empresa_id=p_company and id=p_account and activo
    and (v_medio<>'efectivo' or tipo='caja');
  if not found then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
  insert into public.finanzas_cobros_cuentas(empresa_id,cobro_id,cuenta_id,autor_id)
  values(p_company,p_payment,p_account,auth.uid());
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
  v_pedido public.ventas_pedidos%rowtype; v_vuelve boolean; v_estado text;
  v_impuestos jsonb; v_impuesto numeric;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','gestionar') then
    raise exception 'Sin permiso para anular ventas ni recibir devoluciones' using errcode='42501'; end if;
  if p_kind not in ('anulacion','devolucion') or p_kind is null or p_sale is null
    or p_request_id is null or length(btrim(coalesce(p_reason,''))) not between 5 and 300
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'Indicá el motivo y los productos a devolver'; end if;
  perform private.ventas_tomar_cuenta(p_company,(select cliente_id from public.ventas where empresa_id=p_company and id=p_sale));
  select * into v_existing from public.ventas_ajustes
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id<>auth.uid() or v_existing.venta_id<>p_sale
      or v_existing.tipo<>p_kind or v_existing.motivo<>btrim(p_reason)
      or (select jsonb_agg(jsonb_build_object('line_no',l.venta_linea,
        'quantity',l.cantidad,'restock',l.reingresado,'reorder',l.vuelve_al_pedido) order by l.venta_linea)
          from public.ventas_ajustes_lineas l
          where l.empresa_id=p_company and l.ajuste_id=v_existing.id)
        is distinct from (
          select jsonb_agg(jsonb_build_object('line_no',(x.value->>'line_no')::smallint,
            'quantity',(x.value->>'quantity')::numeric,
            'restock',(x.value->>'restock')::boolean,
            'reorder',coalesce((x.value->>'reorder')::boolean,false)) order by (x.value->>'line_no')::smallint)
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
  -- Entrega de un pedido: se toma el pedido para que nadie entregue ni cancele en el medio.
  if v_sale.pedido_id is not null then
    select * into v_pedido from public.ventas_pedidos
      where empresa_id=p_company and id=v_sale.pedido_id for update;
    -- El turno de stock va antes de tocar los renglones: otro movimiento puede estar repartiendo lo apartado.
    if private.module_enabled(p_company,'stock') then
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
    end if;
  end if;
  -- Una nota por importe en curso ya comprometió parte de esta venta: primero se termina o se descarta.
  if private.module_enabled(p_company,'facturacion') and exists(select 1 from public.facturacion_comprobantes c
    where c.empresa_id=p_company and (c.venta_id=p_sale or c.pedido_id=v_sale.pedido_id) and c.clase='nota_credito'
      and c.modo='importe' and c.estado in ('pendiente','enviado')) then
    raise exception 'Hay una nota de crédito sin terminar de esta venta: enviala o descartala en Facturación y después hacé la devolución'; end if;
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
    if jsonb_typeof(v_entry)<>'object' or coalesce(v_entry->>'line_no','') !~ '^[0-9]{1,3}$'
      or coalesce(v_entry->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,6})?$'
      then raise exception 'Revisá los productos y las cantidades devueltas'; end if;
    if jsonb_typeof(v_entry->'restock') is distinct from 'boolean' then
      raise exception 'Indicá si la mercadería vuelve al stock'; end if;
    -- Solo en la entrega de un pedido: si lo devuelto se vuelve a entregar.
    if v_sale.pedido_id is not null and jsonb_typeof(v_entry->'reorder') is distinct from 'boolean' then
      raise exception 'Indicá si lo devuelto se vuelve a entregar'; end if;
    v_vuelve:=coalesce(v_entry->'reorder'='true'::jsonb,false);
    if v_vuelve and v_sale.pedido_id is null then
      raise exception 'Esta venta no salió de un pedido: no hay nada para volver a entregar'; end if;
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
      else least(round(v_quantity*v_row.precio_unitario,2),
        v_row.total_linea-coalesce((select sum(al.credito_importe)
        from public.ventas_ajustes_lineas al where al.empresa_id=p_company
          and al.venta_id=p_sale and al.venta_linea=v_row.linea),0)) end;
    -- El pedido se actualiza antes del reingreso: así lo que vuelve ya puede quedar apartado.
    if v_sale.pedido_id is not null then
      update public.ventas_pedidos_lineas set cantidad_entregada=cantidad_entregada-v_quantity,
        cantidad_pendiente=cantidad_pendiente+case when v_vuelve then v_quantity else 0 end
        where empresa_id=p_company and pedido_id=v_sale.pedido_id
          -- Las entregas anteriores al cambio 028 no guardaron el renglón del pedido.
          and case when v_row.pedido_linea is null then item_id=v_row.item_id else linea=v_row.pedido_linea end;
    end if;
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
      venta_linea,cantidad,credito_importe,reingresado,operacion_stock_id,vuelve_al_pedido)
    values(p_company,v_adjustment,p_sale,v_row.linea,v_quantity,v_line_credit,
      v_restock,v_operation,v_vuelve);
    if v_vuelve and not v_restock and private.ventas_reserva_activa(p_company) then
      perform private.rebalance_production_reservations_item(p_company,v_row.item_id);
    end if;
    v_credit:=v_credit+v_line_credit;
    v_count:=v_count+1;
  end loop;
  if p_kind='anulacion' and v_count<>v_expected then
    raise exception 'Faltan productos por anular'; end if;
  perform pg_catalog.set_config('dromux.venta_ajuste','',true);
  -- Por cada alícuota nunca se devuelve más de lo que queda, contando lo que ya bonificó una nota de crédito por importe.
  -- El IVA vuelve en la misma proporción; cuando no queda nada de una alícuota, vuelve todo lo que restaba.
  with alicuotas as (
    select l.impuesto_porcentaje as porcentaje, sum(l.total_linea) as total, sum(coalesce(d.ahora,0)) as ahora, sum(coalesce(d.antes,0)) as antes
      from public.ventas_lineas l left join lateral (
        select sum(al.credito_importe) filter(where al.ajuste_id=v_adjustment) ahora, sum(al.credito_importe) filter(where al.ajuste_id<>v_adjustment) antes
        from public.ventas_ajustes_lineas al where al.empresa_id=l.empresa_id and al.venta_id=l.venta_id and al.venta_linea=l.linea) d on true
      where l.empresa_id=p_company and l.venta_id=p_sale group by l.impuesto_porcentaje
  ), topes as (
    select a.porcentaje,a.ahora,greatest(0,a.total-a.antes-(select coalesce(sum(d.base),0) from public.ventas_ajustes j
        cross join lateral jsonb_to_recordset(j.impuestos_detalle) d(porcentaje numeric,base numeric)
        where j.empresa_id=p_company and j.venta_id=p_sale and j.comprobante_id is not null and d.porcentaje=a.porcentaje)) queda
      from alicuotas a where a.ahora>0
  ), partes as (
    select p.porcentaje,least(p.ahora,p.queda) base,case when t.porcentaje is null then null when p.ahora>=p.queda then t.impuesto-c.previo
        else least(t.impuesto-c.previo,round(p.ahora*t.porcentaje/100,2)) end impuesto
      from topes p left join jsonb_to_recordset(v_sale.impuestos_detalle) t(porcentaje numeric,impuesto numeric) on t.porcentaje=p.porcentaje
      cross join lateral (select coalesce(sum(d.impuesto),0) previo from public.ventas_ajustes j
        cross join lateral jsonb_to_recordset(j.impuestos_detalle) d(porcentaje numeric,impuesto numeric)
        where j.empresa_id=p_company and j.venta_id=p_sale and d.porcentaje=p.porcentaje) c
  )
  select coalesce(sum(p.base),0),coalesce(sum(p.impuesto),0),
      coalesce(jsonb_agg(jsonb_build_object('porcentaje',p.porcentaje,'base',p.base,'impuesto',p.impuesto) order by p.porcentaje)
        filter(where p.impuesto is not null),'[]'::jsonb)
    into v_credit,v_impuesto,v_impuestos from partes p;
  -- Si una nota de crédito ya descontó una parte, no se devuelve dos veces.
  v_credit:=least(v_credit,v_sale.total-(select coalesce(sum(a.credito_total),0) from public.ventas_ajustes a
    where a.empresa_id=p_company and a.venta_id=p_sale));
  update public.ventas_ajustes set credito_total=v_credit,credito_impuesto=v_impuesto,impuestos_detalle=v_impuestos
    where empresa_id=p_company and id=v_adjustment;
  -- Lo que ya estaba pagado y la venta no necesita más queda a favor del cliente.
  perform private.ventas_liberar_sobrante(p_company,p_sale);
  if v_sale.pedido_id is not null then
    if p_kind='anulacion' then
      update public.stock_remitos set estado='anulado',motivo_anulacion=btrim(p_reason),
        anulado_en=clock_timestamp()
        where empresa_id=p_company and venta_id=p_sale and estado='emitido';
    end if;
    -- Vuelve a quedar abierto si hay algo por entregar; cancelado, si se anuló todo y no se entrega más.
    select case when sum(l.cantidad_pendiente)>0 then 'confirmado'
      when p_kind='anulacion' and sum(l.cantidad_entregada)=0 then 'cancelado' else v_pedido.estado end into v_estado
      from public.ventas_pedidos_lineas l where l.empresa_id=p_company and l.pedido_id=v_sale.pedido_id;
    perform private.ventas_anotar_estado(p_company,v_sale.pedido_id,v_pedido.estado,v_estado,
      case when p_kind='anulacion' then 'Entrega anulada' else 'Devolución' end||' (venta Nº '||v_sale.numero||'): '||btrim(p_reason));
  end if;
  return v_adjustment;
end;
$function$;

CREATE OR REPLACE FUNCTION private.facturacion_calcular(p_empresa uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_clase text := p_datos ->> 'clase'; v_modo text := 'cantidades';
  v_conf public.facturacion_config%rowtype; v_perfil public.empresas_perfil%rowtype; v_punto public.facturacion_puntos_venta%rowtype;
  v_ped public.ventas_pedidos%rowtype; v_ven public.ventas%rowtype; v_aso public.facturacion_comprobantes%rowtype;
  v_pedido uuid; v_venta uuid; v_cliente uuid; v_vendedor uuid; v_suma_iva boolean; v_receptor jsonb; v_letra text; v_cuit text; v_fecha date;
  v_dato jsonb; v_fila record; v_cant numeric; v_importe numeric; v_pct numeric; v_lineas jsonb := '[]'; v_n integer := 0; v_resto numeric;
  v_restos jsonb := '{}'; v_detalle jsonb := '[]'; v_base_previa numeric; v_iva_previo numeric; v_iva numeric; v_pedidas jsonb;
  v_gravado numeric := 0; v_exento numeric := 0; v_no_gravado numeric := 0; v_impuesto numeric := 0; v_total numeric; v_cuenta numeric := 0;
  v_motivo text := btrim(coalesce(p_datos ->> 'motivo', '')); v_texto text; v_avisos jsonb := '[]'; v_punto_id uuid;
begin
  if jsonb_typeof(p_datos) is distinct from 'object' or v_clase is null or v_clase not in ('factura', 'nota_credito', 'nota_debito') then
    raise exception 'Revisá los datos del comprobante'; end if;
  if jsonb_array_length(private.facturacion_faltantes(p_empresa)) > 0 then
    raise exception 'Faltan datos fiscales de la empresa o un punto de venta: completalos antes de facturar'; end if;
  select * into v_conf from public.facturacion_config where empresa_id = p_empresa;
  select * into v_perfil from public.empresas_perfil where empresa_id = p_empresa;
  v_cuit := private.documento_normalizado('cuit', v_perfil.identificacion_fiscal);
  if exists (select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.entorno = v_conf.entorno
      and c.estado in ('enviado', 'autorizado') and c.emisor ->> 'cuit' <> v_cuit) then
    raise exception 'La empresa ya facturó con otro CUIT: no se pueden mezclar'; end if;

  -- De dónde sale: un pedido o una venta directa; en una nota, el comprobante que corrige.
  if v_clase = 'factura' then
    v_pedido := private.leer_uuid(p_datos, 'pedido_id', 'el pedido'); v_venta := private.leer_uuid(p_datos, 'venta_id', 'la venta');
    if num_nonnulls(v_pedido, v_venta) <> 1 then raise exception 'Elegí qué pedido o qué venta se factura'; end if;
  else
    select * into v_aso from public.facturacion_comprobantes c where c.empresa_id = p_empresa
      and c.id = private.leer_uuid(p_datos, 'comprobante_id', 'el comprobante') and private.facturacion_visible(p_empresa, c.vendedor_id, c.autor_id);
    if not found then raise exception 'Comprobante inexistente'; end if;
    if v_aso.estado <> 'autorizado' or v_aso.entorno <> v_conf.entorno or v_aso.clase = 'nota_credito'
      or (v_clase = 'nota_debito' and v_aso.clase <> 'factura') then raise exception 'Ese comprobante no admite una nota'; end if;
    if length(v_motivo) not between 5 and 300 then raise exception 'Escribí el motivo de la nota'; end if;
    v_pedido := v_aso.pedido_id; v_venta := v_aso.venta_id;
    -- El IVA 0 va en la misma columna que en el comprobante que corrige, aunque la opción haya cambiado.
    v_conf.iva_cero := case when v_aso.exento > 0 then 'exento' when v_aso.no_gravado > 0 then 'no_gravado'
      when v_aso.impuestos_detalle @> '[{"porcentaje": 0}]' then 'gravado' else v_conf.iva_cero end;
  end if;
  if v_pedido is not null then
    select * into v_ped from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = v_pedido
      and private.ventas_pedido_visible(p_empresa, p.autor_id, p.vendedor_id);
    if not found then raise exception 'Pedido inexistente'; end if;
    if v_ped.estado in ('por_autorizar', 'rechazado') then raise exception 'Ese pedido no está autorizado: todavía no se factura'; end if;
    v_cliente := v_ped.cliente_id; v_vendedor := coalesce(v_ped.vendedor_id, v_ped.autor_id); v_suma_iva := v_ped.suma_iva;
  else
    select * into v_ven from public.ventas v where v.empresa_id = p_empresa and v.id = v_venta
      and private.ventas_pedido_visible(p_empresa, v.autor_id, null);
    if not found then raise exception 'Venta inexistente'; end if;
    if v_ven.clase = 'cargo' then raise exception 'Eso ya salió de un comprobante: no se factura de nuevo'; end if;
    if v_ven.pedido_id is not null then raise exception 'Esa venta es la entrega de un pedido: facturá el pedido'; end if;
    v_cliente := v_ven.cliente_id; v_vendedor := v_ven.autor_id; v_suma_iva := v_ven.total_impuesto > 0;
  end if;

  if v_clase = 'factura' then
    v_receptor := private.facturacion_receptor(p_empresa, v_cliente, v_conf.condicion_iva, v_venta, p_datos -> 'receptor');
    v_letra := v_receptor ->> 'letra'; v_receptor := v_receptor - 'letra';
  else v_receptor := v_aso.receptor; v_letra := v_aso.letra; end if;
  if v_letra = 'C' and coalesce(v_ped.suma_iva and v_ped.total_impuesto > 0, v_ven.total_impuesto > 0) then
    raise exception 'Esta venta le suma IVA al cliente y la empresa no factura IVA: hay que rehacerla'; end if;

  v_punto_id := private.leer_uuid(p_datos, 'punto_venta_id', 'el punto de venta');
  select * into v_punto from public.facturacion_puntos_venta p where p.empresa_id = p_empresa and p.activo
    and (p.id = v_punto_id or (v_punto_id is null))
    order by coalesce(p.id = v_aso.punto_venta_id, false) desc, p.predeterminado desc, p.numero limit 1;
  if not found then raise exception 'Elegí un punto de venta activo'; end if;
  begin
    v_fecha := coalesce(nullif(p_datos ->> 'fecha', '')::date, v_hoy);
  exception when others then raise exception 'Revisá la fecha del comprobante';
  end;
  if v_fecha > v_hoy or v_fecha < v_hoy - 5 then raise exception 'La fecha puede ser de hoy o de hasta 5 días atrás'; end if;
  if v_fecha < v_aso.fecha then raise exception 'La nota no puede ser anterior al comprobante que corrige'; end if;

  if v_clase = 'nota_debito' or (v_clase = 'nota_credito' and p_datos ? 'conceptos') then
    -- Por importe: conceptos escritos a mano.
    v_modo := 'importe';
    if jsonb_typeof(p_datos -> 'conceptos') is distinct from 'array' or jsonb_array_length(p_datos -> 'conceptos') not between 1 and 20 then
      raise exception 'Agregá entre 1 y 20 conceptos'; end if;
    for v_dato in select value from jsonb_array_elements(p_datos -> 'conceptos') loop
      v_n := v_n + 1;
      if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá los conceptos'; end if;
      v_texto := btrim(coalesce(v_dato ->> 'descripcion', ''));
      v_importe := private.leer_numero(v_dato, 'importe', 'el importe del concepto ' || v_n);
      v_pct := case when v_letra = 'C' then 0 else private.leer_numero(v_dato, 'impuesto_porcentaje', 'el IVA del concepto ' || v_n) end;
      if length(v_texto) not between 3 and 200 then raise exception 'Escribí la descripción del concepto %', v_n; end if;
      if v_importe is null or v_importe <= 0 or v_importe >= 1000000000000000 or v_importe <> round(v_importe, 2) then
        raise exception 'Revisá el importe del concepto %', v_n; end if;
      if v_pct is null then raise exception 'Elegí el IVA del concepto %', v_n; end if;
      v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('linea', v_n, 'descripcion', v_texto, 'importe', v_importe, 'impuesto_porcentaje', v_pct));
    end loop;
  else
    if v_clase = 'nota_credito' and v_aso.modo <> 'cantidades' then raise exception 'Esa nota de débito se corrige por importe'; end if;
    -- Sin renglones: todo lo que falte.
    v_pedidas := p_datos -> 'lineas';
    if v_pedidas is not null then
      if jsonb_typeof(v_pedidas) <> 'array' or jsonb_array_length(v_pedidas) not between 1 and 200 then raise exception 'Revisá los productos'; end if;
      if exists (select 1 from jsonb_array_elements(v_pedidas) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'linea', '') !~ '^[0-9]{1,3}$') then
        raise exception 'Revisá los productos'; end if;
      if (select count(*) <> count(distinct (x ->> 'linea')::integer) from jsonb_array_elements(v_pedidas) x) then
        raise exception 'Hay un producto repetido'; end if;
    end if;
    if v_clase = 'nota_credito' then
      -- Nunca se acredita más que lo facturado, contando también las notas por importe.
      select jsonb_object_agg(d.pct, d.resta) into v_restos from (
        select trim_scale(x.impuesto_porcentaje)::text as pct, sum(case when x.comprobante_id = v_aso.id then x.importe else -x.importe end) as resta
        from public.facturacion_comprobantes c join public.facturacion_comprobantes_lineas x on x.empresa_id = c.empresa_id and x.comprobante_id = c.id
        where c.empresa_id = p_empresa and (c.id = v_aso.id or (c.asociado_id = v_aso.id and c.clase = 'nota_credito'
          and c.estado in ('pendiente', 'enviado', 'autorizado'))) group by 1) d;
    end if;
    for v_fila in
      select s.linea, s.item_id, s.item_codigo, s.item_nombre, s.unidad_simbolo, s.precio, s.porcentaje, s.facturable - s.comprometido as queda,
        s.comprometido, s.importe_comprometido as importe_previo
      from private.facturacion_saldos(p_empresa, array[v_pedido], array[v_venta]) s where v_clase = 'factura'
      union all
      select x.origen_linea, x.item_id, x.item_codigo, x.descripcion, x.unidad_simbolo, x.precio_unitario, x.impuesto_porcentaje,
        x.cantidad - n.cantidad, null, x.importe - n.importe
      from public.facturacion_comprobantes_lineas x cross join lateral (select coalesce(sum(y.cantidad), 0) as cantidad, coalesce(sum(y.importe), 0) as importe
        from public.facturacion_comprobantes c join public.facturacion_comprobantes_lineas y on y.empresa_id = c.empresa_id and y.comprobante_id = c.id
        where c.empresa_id = p_empresa and c.asociado_id = v_aso.id and c.clase = 'nota_credito' and c.modo = 'cantidades'
          and c.estado in ('pendiente', 'enviado', 'autorizado') and y.origen_linea = x.origen_linea) n
      where v_clase = 'nota_credito' and x.empresa_id = p_empresa and x.comprobante_id = v_aso.id
      order by 1
    loop
      if v_pedidas is null then v_cant := v_fila.queda;
      else
        select x into v_dato from jsonb_array_elements(v_pedidas) x where (x ->> 'linea')::integer = v_fila.linea;
        if not found then continue; end if;
        v_cant := private.leer_numero(v_dato, 'cantidad', 'la cantidad de ' || v_fila.item_nombre);
        if v_cant is null or v_cant <= 0 or v_cant <> round(v_cant, 6) then raise exception 'Revisá la cantidad de %', v_fila.item_nombre; end if;
        if v_cant > v_fila.queda then
          raise exception 'De % quedan % por %', v_fila.item_nombre, trim_scale(greatest(v_fila.queda, 0)),
            case when v_clase = 'factura' then 'facturar' else 'acreditar' end; end if;
      end if;
      if v_cant <= 0 then continue; end if;
      v_n := v_n + 1;
      v_pct := case when v_letra = 'C' then 0 else v_fila.porcentaje end;
      if v_clase = 'factura' then
        -- Sobre lo acumulado: facturando por partes, la suma da los mismos centavos que la venta.
        v_importe := greatest(0, round((v_fila.comprometido + v_cant) * v_fila.precio, 2) - v_fila.importe_previo);
      else
        v_resto := coalesce((v_restos ->> trim_scale(v_pct)::text)::numeric, 0);
        v_importe := least(case when v_cant = v_fila.queda then v_fila.importe_previo else least(v_fila.importe_previo, round(v_cant * v_fila.precio, 2)) end, v_resto);
        v_restos := v_restos || jsonb_build_object(trim_scale(v_pct)::text, v_resto - v_importe);
      end if;
      v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('linea', v_n, 'origen_linea', v_fila.linea, 'item_id', v_fila.item_id,
        'item_codigo', v_fila.item_codigo, 'descripcion', v_fila.item_nombre, 'unidad_simbolo', v_fila.unidad_simbolo, 'cantidad', v_cant,
        'precio_unitario', v_fila.precio, 'importe', v_importe, 'impuesto_porcentaje', v_pct));
    end loop;
    if v_n < coalesce(jsonb_array_length(v_pedidas), 1) then
      raise exception '%', case when v_pedidas is not null then 'Hay un producto que no corresponde a esta venta'
        when v_clase = 'factura' then 'No queda nada por facturar' else 'Ese comprobante ya está acreditado por completo' end; end if;
  end if;

  -- Totales por alícuota.
  for v_fila in select (x ->> 'impuesto_porcentaje')::numeric as pct, sum((x ->> 'importe')::numeric) as base from jsonb_array_elements(v_lineas) x group by 1 order by 1 loop
    if v_letra = 'C' then v_gravado := v_gravado + v_fila.base; continue; end if;
    if private.facturacion_alicuota(v_fila.pct) is null then
      raise exception 'ARCA no tiene una alícuota de IVA de % %%: corregila en el producto', trim_scale(v_fila.pct); end if;
    if v_clase = 'nota_credito' then
      -- Lo que resta de esa alícuota en el comprobante, para no devolver un centavo de más ni de menos.
      select coalesce(sum(case when c.id = v_aso.id then d.base else -d.base end), 0), coalesce(sum(case when c.id = v_aso.id then d.impuesto else -d.impuesto end), 0)
        into v_base_previa, v_iva_previo from public.facturacion_comprobantes c
        cross join lateral jsonb_to_recordset(c.impuestos_detalle) d(porcentaje numeric, base numeric, impuesto numeric)
        where c.empresa_id = p_empresa and d.porcentaje = v_fila.pct and (c.id = v_aso.id or (c.asociado_id = v_aso.id and c.clase = 'nota_credito'
          and c.estado in ('pendiente', 'enviado', 'autorizado')));
      if v_fila.base > v_base_previa then
        raise exception 'La nota supera lo que queda de ese comprobante con IVA % %% ($ %)', trim_scale(v_fila.pct), v_base_previa; end if;
      v_iva := case when v_fila.base = v_base_previa then v_iva_previo else least(v_iva_previo, round(v_fila.base * v_fila.pct / 100, 2)) end;
    else
      v_iva := round(v_fila.base * v_fila.pct / 100, 2);
      if v_clase = 'factura' then
        select coalesce(sum(case when c.clase = 'factura' then d.base else -d.base end), 0), coalesce(sum(case when c.clase = 'factura' then d.impuesto else -d.impuesto end), 0)
          into v_base_previa, v_iva_previo from public.facturacion_comprobantes c
          cross join lateral jsonb_to_recordset(c.impuestos_detalle) d(porcentaje numeric, base numeric, impuesto numeric)
          where c.empresa_id = p_empresa and (c.pedido_id = v_pedido or c.venta_id = v_venta) and c.modo = 'cantidades' and c.entorno = v_conf.entorno
            and d.porcentaje = v_fila.pct and (c.estado = 'autorizado' or (c.clase = 'factura' and c.estado in ('pendiente', 'enviado')));
        v_iva_previo := round((v_base_previa + v_fila.base) * v_fila.pct / 100, 2) - v_iva_previo;
        -- ARCA tolera un centavo por alícuota: si el acumulado se aparta más, vale el cálculo directo.
        if v_iva_previo >= 0 and abs(v_iva_previo - v_fila.base * v_fila.pct / 100) <= 0.01 then v_iva := v_iva_previo; end if;
      end if;
    end if;
    if v_fila.pct = 0 and v_conf.iva_cero = 'exento' then v_exento := v_exento + v_fila.base;
    elsif v_fila.pct = 0 and v_conf.iva_cero = 'no_gravado' then v_no_gravado := v_no_gravado + v_fila.base;
    else v_gravado := v_gravado + v_fila.base; end if;
    v_impuesto := v_impuesto + v_iva;
    v_detalle := v_detalle || jsonb_build_array(jsonb_build_object('porcentaje', trim_scale(v_fila.pct), 'codigo', private.facturacion_alicuota(v_fila.pct),
      'base', v_fila.base, 'impuesto', v_iva));
  end loop;
  v_total := v_gravado + v_exento + v_no_gravado + v_impuesto;
  if v_total <= 0 then raise exception 'El comprobante no puede quedar en cero'; end if;
  if v_total >= 10000000000000 then raise exception 'El total supera el máximo permitido'; end if;
  if v_clase = 'nota_credito' and v_letra = 'C' and v_total > v_aso.total - (select coalesce(sum(c.total), 0) from public.facturacion_comprobantes c
      where c.empresa_id = p_empresa and c.asociado_id = v_aso.id and c.clase = 'nota_credito' and c.estado in ('pendiente', 'enviado', 'autorizado')) then
    raise exception 'La nota supera lo que queda de ese comprobante'; end if;
  if (v_receptor ->> 'documento_codigo')::integer = 99 and v_total >= private.facturacion_parametro('identificar_consumidor_final', v_fecha) then
    raise exception 'Por el importe hay que identificar al cliente: cargá su DNI, CUIT o CUIL'; end if;

  -- Qué le cambia al cliente en su cuenta.
  if v_clase = 'factura' then v_cuenta := case when v_suma_iva then 0 else v_impuesto end;
  elsif v_clase = 'nota_debito' then v_cuenta := v_total;
  elsif v_modo = 'importe' then
    v_cuenta := -v_total;
    if v_aso.clase = 'factura' then perform private.facturacion_repartir_credito(p_empresa, v_pedido, v_venta, v_lineas, v_suma_iva); end if;
  elsif v_aso.suma_a_cuenta > 0 then v_cuenta := -v_impuesto; end if;

  if v_clase = 'factura' and v_cuenta > 0 then v_avisos := v_avisos || jsonb_build_array('suma_iva'); end if;
  if v_clase = 'factura' and v_letra = 'A' and v_total >= private.facturacion_parametro('mipyme_minimo', v_fecha) then
    v_avisos := v_avisos || jsonb_build_array('posible_mipyme'); end if;
  return jsonb_build_object('entorno', v_conf.entorno, 'clase', v_clase, 'letra', v_letra, 'nombre', private.facturacion_nombre(v_clase, v_letra),
    'codigo_arca', case v_letra when 'A' then 0 when 'B' then 5 else 10 end + case v_clase when 'factura' then 1 when 'nota_debito' then 2 else 3 end,
    'punto_venta_id', v_punto.id, 'punto_venta', v_punto.numero, 'fecha', v_fecha, 'cliente_id', v_cliente, 'pedido_id', v_pedido, 'venta_id', v_venta,
    'vendedor_id', v_vendedor, 'asociado_id', v_aso.id, 'modo', v_modo, 'motivo', v_motivo,
    'emisor', jsonb_build_object('razon_social', v_perfil.razon_social, 'cuit', v_cuit, 'condicion_iva', v_conf.condicion_iva,
      'domicilio', v_perfil.direccion, 'ingresos_brutos', v_conf.ingresos_brutos, 'inicio_actividades', v_conf.inicio_actividades),
    'receptor', v_receptor, 'neto_gravado', v_gravado, 'exento', v_exento, 'no_gravado', v_no_gravado, 'total_impuesto', v_impuesto,
    'total', v_total, 'impuestos_detalle', v_detalle, 'suma_a_cuenta', v_cuenta, 'avisos', v_avisos, 'lineas', v_lineas);
end;
$function$;

CREATE OR REPLACE FUNCTION public.facturacion_iniciar_envio(p_empresa uuid, p_comprobante uuid, p_numero bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.facturacion_comprobantes%rowtype; v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_fecha date; v_ultimo record;
  v_ya boolean := false; v_suma_iva boolean; v_lineas jsonb;
begin
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if not exists (select 1 from public.empresas where id = p_empresa and activo) or not private.module_enabled(p_empresa, 'facturacion') then
    raise exception 'La empresa no tiene Facturación activa'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, v.cliente_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arca:' || p_empresa::text || ':' || v.punto_venta || ':' || v.codigo_arca, 0));
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante for update;
  if v.estado = 'enviado' then v_ya := true;
  elsif v.estado <> 'pendiente' then raise exception 'Ese comprobante ya está %', v.estado;
  else
    if v.entorno <> private.facturacion_entorno(p_empresa) then raise exception 'Ese comprobante es de otro entorno: descartalo y hacelo de nuevo'; end if;
    if exists (select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.entorno = v.entorno and c.punto_venta = v.punto_venta
        and c.codigo_arca = v.codigo_arca and c.estado = 'enviado') then
      raise exception 'Hay otro comprobante esperando respuesta de ARCA en ese punto de venta'; end if;
    -- Entre que se preparó y ahora pudo haber una devolución o una cancelación.
    if v.clase = 'factura' and exists (select 1 from private.facturacion_saldos(p_empresa, array[v.pedido_id], array[v.venta_id]) s
        join public.facturacion_comprobantes_lineas x on x.empresa_id = p_empresa and x.comprobante_id = v.id and x.origen_linea = s.linea
        where s.comprometido > s.facturable) then
      raise exception 'La venta cambió desde que se preparó: descartá el comprobante y hacelo de nuevo'; end if;
    if v.clase = 'nota_credito' and v.modo = 'importe' and exists (select 1 from public.facturacion_comprobantes a
        where a.empresa_id = p_empresa and a.id = v.asociado_id and a.clase = 'factura') then
      select coalesce((select p.suma_iva from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = v.pedido_id),
        (select s.total_impuesto > 0 from public.ventas s where s.empresa_id = p_empresa and s.id = v.venta_id)) into v_suma_iva;
      select jsonb_agg(jsonb_build_object('importe', x.importe, 'impuesto_porcentaje', x.impuesto_porcentaje)) into v_lineas
        from public.facturacion_comprobantes_lineas x where x.empresa_id = p_empresa and x.comprobante_id = v.id;
      perform private.facturacion_repartir_credito(p_empresa, v.pedido_id, v.venta_id, v_lineas, v_suma_iva);
    end if;
    select max(c.numero) as numero, max(c.fecha) as fecha into v_ultimo from public.facturacion_comprobantes c where c.empresa_id = p_empresa
      and c.entorno = v.entorno and c.punto_venta = v.punto_venta and c.codigo_arca = v.codigo_arca and c.estado = 'autorizado';
    if p_numero is null or p_numero not between 1 and 99999999 or p_numero <= v_ultimo.numero then raise exception 'El número no sigue al último autorizado'; end if;
    -- ARCA acepta hasta 5 días atrás y nunca antes que el último del mismo tipo.
    v_fecha := case when coalesce((v.respuesta ->> 'usar_fecha_de_hoy')::boolean, false) then greatest(v_hoy, v_ultimo.fecha)
      when v.fecha between v_hoy - 5 and v_hoy and v.fecha >= coalesce(v_ultimo.fecha, v.fecha) then v.fecha else greatest(v_hoy, v_ultimo.fecha) end;
    update public.facturacion_comprobantes set estado = 'enviado', numero = p_numero, fecha = v_fecha, enviado_en = clock_timestamp()
      where empresa_id = p_empresa and id = p_comprobante returning * into v;
  end if;
  return jsonb_build_object('ya_enviado', v_ya, 'entorno', v.entorno, 'cuit', v.emisor ->> 'cuit', 'punto_venta', v.punto_venta, 'codigo_arca', v.codigo_arca,
    'numero', v.numero, 'fecha', v.fecha, 'receptor', v.receptor, 'neto_gravado', v.neto_gravado, 'exento', v.exento, 'no_gravado', v.no_gravado,
    'total_impuesto', v.total_impuesto, 'total', v.total, 'impuestos_detalle', v.impuestos_detalle,
    'asociado', (select jsonb_build_object('codigo_arca', a.codigo_arca, 'punto_venta', a.punto_venta, 'numero', a.numero, 'fecha', a.fecha, 'cuit', a.emisor ->> 'cuit')
      from public.facturacion_comprobantes a where a.empresa_id = p_empresa and a.id = v.asociado_id));
end;
$function$;

CREATE OR REPLACE FUNCTION private.ventas_deshacer_recibo(p_empresa uuid, p_recibo uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_recibos%rowtype;
begin
  select * into v from public.ventas_recibos where empresa_id = p_empresa and id = p_recibo;
  perform private.ventas_tomar_cuenta(p_empresa, v.cliente_id);
  select * into v from public.ventas_recibos where empresa_id = p_empresa and id = p_recibo for update;
  if v.anulado_en is not null then raise exception 'Este cobro ya fue anulado'; end if;
  -- Si entró en una caja o banco, anularlo cambia ese saldo.
  -- Sin el módulo Finanzas nadie tiene ese permiso: alcanza con poder anular cobros, y el saldo de la cuenta se corrige igual.
  if private.module_enabled(p_empresa, 'finanzas') and not private.has_permission(p_empresa, 'finanzas', 'editar') and exists (select 1 from public.finanzas_cobros_cuentas f
      join public.ventas_cobros c on c.empresa_id = f.empresa_id and c.id = f.cobro_id where c.empresa_id = p_empresa and c.recibo_id = p_recibo) then
    raise exception 'Este cobro ya entró en una cuenta: lo anula alguien con permiso de Finanzas' using errcode = '42501'; end if;
  if exists (select 1 from public.ventas_aplicaciones where empresa_id = p_empresa and recibo_id = p_recibo and origen = 'reintegro') then
    raise exception 'Parte de este recibo ya se le devolvió al cliente: no puede anularse'; end if;
  insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id)
    select p_empresa, p_recibo, a.venta_id, -sum(a.importe), 'anulacion', auth.uid() from public.ventas_aplicaciones a
    where a.empresa_id = p_empresa and a.recibo_id = p_recibo group by a.venta_id having sum(a.importe) > 0;
  insert into public.ventas_cobros_reversiones(empresa_id, venta_id, cobro_id, motivo, autor_id)
    select p_empresa, c.venta_id, c.id, btrim(p_motivo), auth.uid() from public.ventas_cobros c where c.empresa_id = p_empresa and c.recibo_id = p_recibo;
  update public.finanzas_cheques set estado = 'anulado' where empresa_id = p_empresa
    and cobro_id in (select c.id from public.ventas_cobros c where c.empresa_id = p_empresa and c.recibo_id = p_recibo);
  update public.ventas_recibos set anulado_en = clock_timestamp(), anulado_por = auth.uid(),
    anulado_por_nombre = private.nombre_de_usuario(p_empresa, auth.uid()), motivo_anulacion = btrim(p_motivo)
    where empresa_id = p_empresa and id = p_recibo;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_anular_pago_liquidacion(p_empresa uuid, p_liquidacion uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_comisiones_liquidaciones%rowtype; v_pago public.ventas_comisiones_pagos%rowtype; v_movimiento uuid;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar') then
    raise exception 'Sin permiso para anular pagos de comisiones' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_motivo, ''))) not between 5 and 300 then raise exception 'Indicá un motivo de al menos cinco caracteres'; end if;
  select * into v from public.ventas_comisiones_liquidaciones where empresa_id = p_empresa and id = p_liquidacion;
  if not found then raise exception 'Liquidación inexistente'; end if;
  perform private.ventas_tomar_comisiones(p_empresa, v.persona_id);
  select * into v_pago from public.ventas_comisiones_pagos where empresa_id = p_empresa and liquidacion_id = p_liquidacion and anulado_en is null for update;
  if not found then raise exception 'Esta liquidación no tiene un pago para anular'; end if;
  if v_pago.cuenta_id is not null and not private.module_enabled(p_empresa, 'finanzas') then
    -- Finanzas se apagó después de pagar: el dinero vuelve igual a la cuenta de la que salió.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('treasury:' || p_empresa::text, 0));
    insert into public.finanzas_movimientos(empresa_id, cuenta_id, solicitud_id, tipo, importe, nota, fecha, autor_id)
      values (p_empresa, v_pago.cuenta_id, gen_random_uuid(), 'ingreso', v_pago.importe,
        left('Pago anulado · comisiones de ' || v.persona_nombre || ' · liquidación Nº ' || v.numero, 240),
        (now() at time zone 'America/Argentina/Buenos_Aires')::date, auth.uid()) returning id into v_movimiento;
  elsif v_pago.cuenta_id is not null then
    if not private.has_permission(p_empresa, 'finanzas', 'editar') then
      raise exception 'Este pago salió de una cuenta: lo anula alguien con permiso de Finanzas' using errcode = '42501'; end if;
    v_movimiento := public.post_treasury_entry(p_empresa, v_pago.cuenta_id, 'ingreso', v_pago.importe, null,
      left('Pago anulado · comisiones de ' || v.persona_nombre || ' · liquidación Nº ' || v.numero, 240),
      (now() at time zone 'America/Argentina/Buenos_Aires')::date, gen_random_uuid(), null);
  end if;
  update public.ventas_comisiones_pagos set anulado_en = clock_timestamp(), anulado_por = auth.uid(),
    anulado_por_nombre = private.nombre_de_usuario(p_empresa, auth.uid()), motivo_anulacion = btrim(p_motivo), movimiento_anulacion_id = v_movimiento
    where empresa_id = p_empresa and id = v_pago.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_liquidar_comisiones(p_empresa uuid, p_hasta date, p_personas jsonb, p_solicitud uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; v_ultima date; v_dia integer; v_id uuid; v_numero bigint; v_importe numeric; v_pagar date; v_ids uuid[] := '{}'; v_previa record; v_repetidas integer := 0;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar') then
    raise exception 'Sin permiso para liquidar comisiones' using errcode = '42501'; end if;
  if p_solicitud is null or p_hasta is null or p_hasta > v_hoy or jsonb_typeof(p_personas) is distinct from 'array'
    or jsonb_array_length(p_personas) not between 1 and 200 then raise exception 'Elegí hasta qué día se liquida y a quiénes (hasta 200 por vez)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if exists (select 1 from jsonb_array_elements(p_personas) x where jsonb_typeof(x.value) <> 'object')
    or (select count(*) <> count(distinct x.value ->> 'persona_id') from jsonb_array_elements(p_personas) x) then
    raise exception 'Hay una persona repetida o sin datos'; end if;
  select f.comisiones_dia_pago into v_dia from public.ventas_precios_config f where f.empresa_id = p_empresa;
  if v_dia is not null then v_pagar := (date_trunc('month', p_hasta) + interval '1 month')::date + v_dia - 1; end if;
  -- Primero todas las personas, siempre en el mismo orden, y recién después los números: dos liquidaciones a la vez no se traban.
  for v in select private.leer_uuid(x.value, 'persona_id', 'la persona') as persona_id from jsonb_array_elements(p_personas) x order by 1 loop
    if v.persona_id is not null then perform private.ventas_tomar_comisiones(p_empresa, v.persona_id); end if;
  end loop;
  for v in select private.leer_uuid(x.value, 'persona_id', 'la persona') as persona_id, private.leer_numero(x.value, 'importe', 'el importe') as importe
    from jsonb_array_elements(p_personas) x order by 1 loop
    if v.persona_id is null or v.importe is null then raise exception 'Hay una persona repetida o sin datos'; end if;
    perform private.ventas_tomar_comisiones(p_empresa, v.persona_id);
    select q.* into v_previa from public.ventas_comisiones_liquidaciones q
      where q.empresa_id = p_empresa and q.solicitud_id = p_solicitud and q.persona_id = v.persona_id;
    if found then
      if v_previa.autor_id <> auth.uid() or v_previa.hasta <> p_hasta or v_previa.importe <> v.importe then
        raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
      v_ids := v_ids || v_previa.id; v_repetidas := v_repetidas + 1;
      continue;
    end if;
    select max(q.hasta) into v_ultima from public.ventas_comisiones_liquidaciones q
      where q.empresa_id = p_empresa and q.persona_id = v.persona_id and q.anulada_en is null;
    if v_ultima > p_hasta then raise exception 'A % ya se le liquidó hasta el %: elegí una fecha posterior',
      private.nombre_de_usuario(p_empresa, v.persona_id), to_char(v_ultima, 'DD/MM/YYYY'); end if;
    v_id := gen_random_uuid();
    insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'liquidacion_comision') on conflict do nothing;
    update public.empresas_numeradores set proximo_numero = proximo_numero + 1
      where empresa_id = p_empresa and documento = 'liquidacion_comision' returning proximo_numero - 1 into v_numero;
    -- Todo sale de una única lectura: el total es siempre la suma de su detalle.
    v_importe := null;
    with saldos as materialized (
      select s.* from private.ventas_comisiones_saldos(p_empresa, p_hasta, v.persona_id) s where s.por_liquidar <> 0
    ), cabecera as (
      insert into public.ventas_comisiones_liquidaciones(id, empresa_id, numero, solicitud_id, persona_id, persona_nombre, desde, hasta, pagar_desde, importe, autor_id, autor_nombre)
      select v_id, p_empresa, v_numero, p_solicitud, v.persona_id, private.nombre_de_usuario(p_empresa, v.persona_id),
        case when v_ultima < p_hasta then v_ultima + 1 end, p_hasta, v_pagar, sum(s.por_liquidar), auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid())
      from saldos s having sum(s.por_liquidar) > 0 returning id, importe
    ), detalle as (
      insert into public.ventas_comisiones_liquidaciones_lineas(empresa_id, liquidacion_id, venta_id, papel, venta_neto, base, porcentaje, importe)
      select p_empresa, c.id, s.venta_id, s.papel, s.neto, s.base, s.porcentaje, s.por_liquidar from saldos s cross join cabecera c
    )
    select c.importe into v_importe from cabecera c;
    if v_importe is null then raise exception 'No hay comisiones para liquidar a % hasta esa fecha', private.nombre_de_usuario(p_empresa, v.persona_id); end if;
    if v_importe <> v.importe then raise exception 'La comisión de % cambió desde que la revisaste: ahora es $ %. Volvé a revisarla',
      private.nombre_de_usuario(p_empresa, v.persona_id), v_importe; end if;
    v_ids := v_ids || v_id;
  end loop;
  -- Un reintento trae exactamente a las mismas personas que la primera vez.
  if v_repetidas > 0 and v_repetidas <> (select count(*) from public.ventas_comisiones_liquidaciones q where q.empresa_id = p_empresa and q.solicitud_id = p_solicitud)
    then raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
  return (select jsonb_agg(jsonb_build_object('liquidacion_id', q.id, 'numero', q.numero, 'persona_id', q.persona_id, 'importe', q.importe) order by q.numero)
    from public.ventas_comisiones_liquidaciones q where q.empresa_id = p_empresa and q.id = any (v_ids));
end;
$function$;

CREATE OR REPLACE FUNCTION private.prepare_production_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_factor numeric; v_options jsonb;
begin
  -- El turno de stock va antes que el número, como en «Fabricar lo que falta»: así dos operaciones a la vez no se traban.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||new.empresa_id::text,0));
  insert into public.empresas_numeradores(empresa_id,documento,proximo_numero) values(new.empresa_id,'orden_fabricacion',2)
    on conflict(empresa_id,documento) do update set proximo_numero=public.empresas_numeradores.proximo_numero+1
    returning proximo_numero-1 into new.numero;
  select case when usa_rendimiento then factor_rendimiento else 1 end into v_factor
    from public.stock_items where empresa_id=new.empresa_id and id=new.producto_id;
  new.factor_rendimiento:=coalesce(v_factor,1);
  -- Copia de la unidad de carga: cambiar la fórmula después no altera esta orden.
  select u.simbolo into new.unidad_carga from public.produccion_formulas f
    join public.stock_unidades u on u.empresa_id=f.empresa_id and u.id=f.unidad_carga_id
    where f.empresa_id=new.empresa_id and f.producto_id=new.producto_id;
  new.cantidad_esperada:=round(new.cantidad_planificada*new.factor_rendimiento,6);
  if new.cantidad_esperada<=0 or new.cantidad_esperada>=1000000000000 then raise exception 'Salida esperada fuera de rango'; end if;
  select jsonb_build_object('code',documento_codigo,'revision',revision,'labels',observaciones_etiquetas,
      'controles',coalesce((select jsonb_agg(c.value-'activo' order by c.ord)
        from jsonb_array_elements(controles) with ordinality c(value,ord)
        where (c.value->>'activo')::boolean),'[]'::jsonb))
    into new.documento_copia from public.produccion_documentos_config where empresa_id=new.empresa_id;
  new.documento_copia:=coalesce(new.documento_copia,'{}');
  v_options:=nullif(pg_catalog.current_setting('dromux.work_options',true),'')::jsonb;
  new.opciones_trabajo_solicitadas:=coalesce(v_options,'{}');
  new.opciones_trabajo:=private.snapshot_work_options(new.empresa_id,coalesce(v_options,'{}'));
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.activate_item_lots(p_company uuid, p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_item public.stock_items%rowtype;
  v_balance record;
  v_lot_id uuid;
begin
  if v_actor is null
     or not private.has_permission(p_company, 'items', 'editar')
     or not private.has_permission(p_company, 'stock', 'crear') then
    raise exception 'Sin permiso para activar lotes' using errcode = '42501';
  end if;

  perform 1 from public.empresas c
  where c.id = p_company and c.activo for share;
  if not found then
    raise exception 'La empresa no está activa' using errcode = '42501';
  end if;

  -- Mismo orden que una venta: primero el turno de stock, después el ítem.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_company::text || ':' || p_item::text, 0)
  );

  select * into v_item from public.stock_items i
  where i.empresa_id = p_company and i.id = p_item and i.activo for update;
  if not found then raise exception 'Ítem inexistente o inactivo'; end if;
  if v_item.usa_lotes then return; end if;

  if exists (
    select 1 from public.stock_lotes l
    where l.empresa_id = p_company and l.item_id = p_item
  ) then
    raise exception 'El ítem ya tiene lotes registrados';
  end if;

  for v_balance in
    select b.deposito_id, b.cantidad, w.codigo as warehouse_code
    from public.stock_saldos b
    join public.stock_depositos w
      on w.empresa_id = b.empresa_id and w.id = b.deposito_id
    where b.empresa_id = p_company and b.item_id = p_item
      and b.cantidad > 0
    order by b.deposito_id
  loop
    insert into public.stock_lotes(empresa_id, item_id, codigo)
    values (
      p_company, p_item,
      'Inicial ' || left(v_balance.warehouse_code, 24)
        || ' ' || v_balance.deposito_id::text
    ) returning id into v_lot_id;

    insert into public.stock_lotes_saldos(
      empresa_id, item_id, deposito_id, lote_id, cantidad
    ) values (p_company, p_item, v_balance.deposito_id, v_lot_id,
      v_balance.cantidad);

    insert into public.stock_lotes_aperturas(
      empresa_id, item_id, deposito_id, lote_id, cantidad, autor_id
    ) values (p_company, p_item, v_balance.deposito_id, v_lot_id,
      v_balance.cantidad, v_actor);
  end loop;

  update public.stock_items i set usa_lotes = true
  where i.empresa_id = p_company and i.id = p_item;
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
      -- Lo bonificado con una nota de crédito por importe no está en los renglones.
      sum(lv.revenue)-((select coalesce(sum(j.credito_total),0) from public.ventas_ajustes j where j.empresa_id=p_company and j.venta_id=lv.venta_id)
        -(select coalesce(sum(x.credito_importe),0) from public.ventas_ajustes_lineas x where x.empresa_id=p_company and x.venta_id=lv.venta_id)) as revenue,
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
    -- Lo bonificado con una nota de crédito por importe no está en los renglones.
    select lv.venta_id, sum(lv.revenue)-((select coalesce(sum(j.credito_total),0) from public.ventas_ajustes j where j.empresa_id=p_company and j.venta_id=lv.venta_id)
        -(select coalesce(sum(x.credito_importe),0) from public.ventas_ajustes_lineas x where x.empresa_id=p_company and x.venta_id=lv.venta_id)) revenue,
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
        where s.empresa_id=p_company and s.clase='mercaderia' and (v_autor is null or s.autor_id=v_autor) and s.creado_en>=now()-interval '30 days'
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
      'receivables',(select coalesce(sum(s.pendiente),0) from private.ventas_saldos(p_company) s
        where v_autor is null or s.autor_id=v_autor)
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
          -- Lo bonificado con una nota de crédito por importe no está en los renglones.
          -(select coalesce(sum((select coalesce(sum(j.credito_total),0) from public.ventas_ajustes j where j.empresa_id=p_company and j.venta_id=s.id)
        -(select coalesce(sum(x.credito_importe),0) from public.ventas_ajustes_lineas x where x.empresa_id=p_company and x.venta_id=s.id)),0) from public.ventas s
            where s.empresa_id=p_company and s.clase='mercaderia' and (v_autor is null or s.autor_id=v_autor) and s.creado_en>=now()-interval '30 days'
              and exists(select 1 from public.ventas_lineas l where l.empresa_id=s.empresa_id and l.venta_id=s.id and l.costo_unitario_estimado is not null))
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

CREATE OR REPLACE FUNCTION private.facturacion_receptor(p_empresa uuid, p_cliente uuid, p_emisor text, p_venta uuid, p_dato jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_clientes%rowtype; v_letra text; v_tipo text; v_numero text; v_doc smallint; v_contacto jsonb;
begin
  select * into v from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente;
  if v.mostrador then
    -- Sin ficha: vale lo escrito en la venta o, si se identificó después, lo que se indica al facturar. Siempre es consumidor final.
    if jsonb_typeof(p_dato) is distinct from 'object' then
      select jsonb_build_object('nombre', s.cliente_nombre, 'documento_tipo', s.cliente_documento_tipo, 'documento', s.cliente_identificacion_fiscal)
        into p_dato from public.ventas s where s.empresa_id = p_empresa and s.id = p_venta;
    end if;
    v_contacto := private.ventas_contacto(p_dato);
    v.nombre := v_contacto ->> 'nombre'; v.documento_tipo := v_contacto ->> 'documento_tipo'; v.identificacion_fiscal := v_contacto ->> 'documento';
  elsif jsonb_typeof(p_dato) = 'object' then
    raise exception 'Los datos de % se corrigen en su ficha', v.nombre;
  end if;
  if v.condicion_iva is null then
    raise exception 'Completá la condición de IVA de % en su ficha: ARCA la exige', v.nombre; end if;
  v_letra := case when p_emisor <> 'responsable_inscripto' then 'C'
    when v.condicion_iva in ('responsable_inscripto', 'monotributista') then 'A' else 'B' end;
  v_numero := btrim(v.identificacion_fiscal);
  v_tipo := coalesce(v.documento_tipo, case when regexp_replace(v_numero, '[^0-9]', '', 'g') ~ '^[0-9]{11}$' then 'cuit'
    when regexp_replace(v_numero, '[^0-9]', '', 'g') ~ '^[0-9]{7,8}$' then 'dni' end);
  if v_numero = '' then
    v_doc := 99; v_numero := '0';
  elsif v_tipo is null or v_tipo = 'otro' then
    raise exception 'El documento de % no sirve para facturar: cargá su CUIT, CUIL o DNI', v.nombre;
  else
    begin
      v_numero := private.documento_normalizado(v_tipo, v_numero);
    exception when raise_exception then raise exception 'Revisá el documento de %. %', coalesce(nullif(v.nombre, ''), 'quien compra'), sqlerrm;
    end;
    v_doc := case v_tipo when 'cuit' then 80 when 'cuil' then 86 else 96 end;
  end if;
  if v.condicion_iva <> 'consumidor_final' and v_doc <> 80 then
    raise exception 'Para facturarle a % hace falta su CUIT', v.nombre; end if;
  return jsonb_build_object('nombre', v.nombre, 'condicion_iva', v.condicion_iva, 'documento_codigo', v_doc, 'documento', v_numero,
    'domicilio', v.direccion, 'letra', v_letra, 'condicion_codigo', case v.condicion_iva when 'responsable_inscripto' then 1 when 'exento' then 4
      when 'consumidor_final' then 5 when 'monotributista' then 6 else 15 end);
end;
$function$;

-- ---------- 5. Ventas sin vendedor ----------
create function public.ventas_sin_vendedor(p_empresa uuid, p_busqueda text default '', p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 200);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 200);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver') or not private.ventas_comisiones_de_todos(p_empresa) then
    raise exception 'Sin permiso para ver las comisiones de todos' using errcode = '42501'; end if;
  if length(v_texto) > 100 then raise exception 'Búsqueda demasiado larga'; end if;
  return (
    with filas as (
      select v.id, v.numero, v.cliente_nombre, v.total, (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date as fecha
      from public.ventas_comisiones c join public.ventas v on v.empresa_id = c.empresa_id and v.id = c.venta_id
      where c.empresa_id = p_empresa and c.vendedor_id is null
        and (v_texto = '' or position(v_texto in lower(v.cliente_nombre)) > 0 or v.numero::text = v_texto)
    )
    select jsonb_build_object('total_filas', (select count(*) from filas),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('venta_id', x.id, 'numero', x.numero, 'fecha', x.fecha, 'cliente', x.cliente_nombre,
          'neto', x.total) order by x.numero desc), '[]'::jsonb)
        from (select f.* from filas f order by f.numero desc limit v_tamano offset v_salto) x)));
end;
$function$;

revoke all on function private.venta_visible(uuid, uuid), public.ventas_datos_de_remitos(uuid, uuid[]),
  public.ventas_sin_vendedor(uuid, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function private.venta_visible(uuid, uuid), public.ventas_datos_de_remitos(uuid, uuid[]),
  public.ventas_sin_vendedor(uuid, text, integer, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
