-- Deshacer 024. Quita recibos, cuenta corriente e IVA en el total a cobrar; cada cobro vuelve a ser de una sola venta.
-- Se niega si ya hay algo que la base anterior no puede guardar: se perdería.
begin;

do $$
begin
  if exists (select 1 from public.ventas_cobros where venta_id is null or medio_pago = 'pago_a_tercero')
    or exists (select 1 from public.ventas_aplicaciones where origen in ('sena', 'a_favor'))
    or exists (select 1 from public.ventas_reintegros where cuenta_id is null or venta_id is null)
    or exists (select 1 from public.finanzas_cheques where banco <> '')
    or exists (select 1 from public.ventas where total_impuesto > 0) then
    raise exception 'Hay cobros o ventas con datos nuevos: no se puede deshacer sin perderlos'; end if;
end $$;

drop trigger finanzas_cheque_cobrado on public.finanzas_cobros_cuentas;
drop policy ventas_cobros_read on public.ventas_cobros;
drop policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones;
drop function public.ventas_registrar_recibo(uuid, jsonb, uuid);
drop function public.ventas_anular_recibo(uuid, uuid, text);
drop function public.ventas_aplicar_a_favor(uuid, uuid, jsonb, uuid);
drop function public.ventas_devolver_dinero(uuid, uuid, jsonb, uuid);
drop function public.ventas_pagina_deudores(uuid, text, text, text, uuid, integer, integer);
drop function public.ventas_cuenta_cliente(uuid, uuid, date, date, integer);
drop function public.ventas_detalle_recibo(uuid, uuid);
drop function public.ventas_pagina_pedidos(uuid, text, text, integer, integer);
drop function private.ventas_configuracion(uuid);
drop table public.finanzas_cheques;
drop table public.ventas_aplicaciones;
alter table public.ventas_cobros drop constraint ventas_cobros_recibo_fkey;
drop table public.ventas_recibos;
drop function private.ventas_tomar_cuenta(uuid, uuid);
drop function private.ventas_pendiente(uuid, uuid);
drop function private.ventas_saldos(uuid, uuid);
drop function private.ventas_recibos_disponibles(uuid, uuid);
drop function private.ventas_aplicacion_controlada();
drop function private.ventas_recibo_protegido();
drop function private.finanzas_cheque_cobrado();
drop function private.ventas_cuenta_completa(uuid, uuid);
drop function private.ventas_guardar_recibo(uuid, uuid, uuid, date, text, jsonb, jsonb, uuid, jsonb);
drop function private.ventas_usar_disponible(uuid, uuid, uuid, numeric, text, uuid, uuid);
drop function private.ventas_liberar_sobrante(uuid, uuid);
drop function private.ventas_deshacer_recibo(uuid, uuid, text);
drop function private.ventas_movimientos_cuenta(uuid, uuid);
drop function private.ventas_guardar_reintegro(uuid, uuid, uuid, uuid, text, numeric, text, uuid);

alter table public.ventas_cobros_reversiones alter column venta_id set not null;
alter table public.ventas_cobros
  drop column recibo_id, drop column proveedor_id, alter column venta_id set not null,
  drop constraint ventas_cobros_medio_pago_check,
  add constraint ventas_cobros_medio_pago_check check (medio_pago in ('efectivo', 'transferencia', 'tarjeta', 'cheque', 'otro'));
alter table public.ventas_reintegros
  drop column cliente_id, drop column medio_pago, drop constraint ventas_reintegros_empresa_id_key,
  drop constraint ventas_reintegros_cuenta_check, alter column venta_id set not null, alter column cuenta_id set not null,
  alter column movimiento_finanzas_id set not null;
drop index public.ventas_ajustes_venta_idx;
alter table public.ventas_ajustes drop column credito_a_cobrar, drop column credito_impuesto, drop column impuestos_detalle;
drop index public.ventas_cliente_idx;
alter table public.ventas drop column total_a_cobrar, drop column total_impuesto, drop column impuestos_detalle, drop column vence_en;
alter table public.ventas_pedidos drop constraint ventas_pedidos_a_cobrar_check, drop column suma_iva, drop column total_a_cobrar;
alter table public.ventas_precios_config drop column iva_sin_marca;
delete from public.empresas_numeradores where documento = 'recibo';

-- ---------- Funciones como estaban en 023 ----------
CREATE OR REPLACE FUNCTION private.ventas_configuracion(p_empresa uuid)
 RETURNS TABLE(descuento_maximo numeric, permite_fuera_de_lista boolean, reserva_stock boolean, plazo_dias integer, anticipo_porcentaje numeric, marca_requiere_autorizacion boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(c.descuento_maximo_porcentaje, 0), coalesce(c.permite_fuera_de_lista, true),
    coalesce(c.reserva_stock, true), coalesce(c.plazo_dias_habitual, 0),
    coalesce(c.anticipo_habitual_porcentaje, 0), coalesce(c.marca_requiere_autorizacion, false)
  from (select 1) x left join public.ventas_precios_config c on c.empresa_id = p_empresa
$function$;

CREATE OR REPLACE FUNCTION public.ventas_opciones(p_empresa uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record;
begin
  if auth.uid() is null or not (private.has_permission(p_empresa, 'ventas_pedidos', 'ver')
    or private.has_permission(p_empresa, 'ventas_clientes', 'ver')) then
    raise exception 'Sin acceso a ventas' using errcode = '42501'; end if;
  select * into v from private.ventas_configuracion(p_empresa);
  return jsonb_build_object('permite_fuera_de_lista', v.permite_fuera_de_lista, 'reserva_stock', v.reserva_stock,
    'plazo_dias', v.plazo_dias, 'anticipo_porcentaje', v.anticipo_porcentaje,
    'marca_requiere_autorizacion', v.marca_requiere_autorizacion, 'descuento_maximo', v.descuento_maximo,
    'usa_marca', private.module_enabled(p_empresa, 'facturacion'), 'usa_stock', private.module_enabled(p_empresa, 'stock'),
    'puede_autorizar', private.puede_autorizar_ventas(p_empresa));
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_guardar_opciones(p_empresa uuid, p_opciones jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; v_plazo numeric; v_anticipo numeric; v_clave text; v_item uuid; v_reserva boolean;
begin
  if auth.uid() is null or private.get_user_role(p_empresa) is distinct from 'administrador'
    or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Solo un administrador cambia las opciones de Ventas' using errcode = '42501'; end if;
  if jsonb_typeof(p_opciones) is distinct from 'object' then raise exception 'Revisá las opciones'; end if;
  foreach v_clave in array array['permite_fuera_de_lista', 'reserva_stock', 'marca_requiere_autorizacion'] loop
    if p_opciones ? v_clave and jsonb_typeof(p_opciones -> v_clave) <> 'boolean' then raise exception 'Revisá las opciones'; end if;
  end loop;
  -- Apagar o prender la reserva espera su turno: nadie aparta mercadería en el medio.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
  select * into v from private.ventas_configuracion(p_empresa);
  v_plazo := coalesce(private.leer_numero(p_opciones, 'plazo_dias', 'el plazo'), v.plazo_dias);
  v_anticipo := coalesce(private.leer_numero(p_opciones, 'anticipo_porcentaje', 'el anticipo'), v.anticipo_porcentaje);
  if v_plazo not between 0 and 730 or v_plazo <> trunc(v_plazo) then raise exception 'El plazo va de 0 a 730 días'; end if;
  if v_anticipo not between 0 and 100 then raise exception 'El anticipo va de 0 a 100 %%'; end if;
  v_reserva := coalesce((p_opciones ->> 'reserva_stock')::boolean, v.reserva_stock);
  insert into public.ventas_precios_config(empresa_id) values (p_empresa) on conflict (empresa_id) do nothing;
  update public.ventas_precios_config set reserva_stock = v_reserva, plazo_dias_habitual = v_plazo,
    anticipo_habitual_porcentaje = v_anticipo,
    permite_fuera_de_lista = coalesce((p_opciones ->> 'permite_fuera_de_lista')::boolean, v.permite_fuera_de_lista),
    marca_requiere_autorizacion = coalesce((p_opciones ->> 'marca_requiere_autorizacion')::boolean, v.marca_requiere_autorizacion),
    actualizado_en = clock_timestamp(), actualizado_por = auth.uid()
    where empresa_id = p_empresa;
  if v_reserva <> v.reserva_stock then
    for v_item in select distinct l.item_id from public.ventas_pedidos_lineas l
      where l.empresa_id = p_empresa and l.cantidad_pendiente > 0 order by 1 loop
      perform private.rebalance_production_reservations_item(p_empresa, v_item);
    end loop;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.ventas_calcular_pedido(p_empresa uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_autor uuid := private.autor_de_ventas_visible(p_empresa);
  v_conf record; v_cliente public.ventas_clientes%rowtype; v_cot public.ventas_presupuestos%rowtype;
  v_cot_linea public.ventas_presupuestos_lineas%rowtype; v_respeta boolean := false; v_otro bigint;
  v_cot_id uuid := private.leer_uuid(p_datos, 'presupuesto_id', 'la cotización');
  v_lista uuid := private.leer_uuid(p_datos, 'lista_id', 'la lista de precios');
  v_vendedor uuid := private.leer_uuid(p_datos, 'vendedor_id', 'el vendedor');
  v_lista_ajena boolean := false; v_marca text := nullif(p_datos ->> 'marca', '');
  v_plazo numeric; v_plazo_cliente integer; v_anticipo numeric; v_anticipo_cliente numeric; v_entrega date;
  v_dato jsonb; v_n integer := 0; v_item public.stock_items%rowtype; v_item_id uuid; v_vistos uuid[] := '{}'; v_precio record;
  v_cant numeric; v_desc numeric; v_motivo text; v_base numeric; v_unit numeric; v_total numeric; v_imp numeric;
  v_lista_linea uuid; v_fuera boolean; v_habitual numeric; v_pide boolean; v_esperado numeric; v_simbolo text;
  v_lineas jsonb := '[]'::jsonb; v_neto numeric := 0; v_impuesto numeric; v_detalle jsonb; v_motivos jsonb := '[]'::jsonb;
  v_con_descuento integer := 0; v_descuento_mayor numeric := 0; v_con_lista integer := 0; v_deuda record;
begin
  if jsonb_typeof(p_datos) is distinct from 'object' or jsonb_typeof(p_datos -> 'lineas') is distinct from 'array'
    or jsonb_array_length(p_datos -> 'lineas') not between 1 and 200 then
    raise exception 'Revisá los productos del pedido (entre 1 y 200)'; end if;
  if length(btrim(coalesce(p_datos ->> 'nota', ''))) > 1000 then raise exception 'Las observaciones son demasiado largas'; end if;
  if length(btrim(coalesce(p_datos ->> 'direccion_entrega', ''))) > 300 then raise exception 'La dirección de entrega es demasiado larga'; end if;
  select * into v_cliente from public.ventas_clientes c
    where c.empresa_id = p_empresa and c.id = private.leer_uuid(p_datos, 'cliente_id', 'el cliente') and c.activo
      and private.ventas_de_persona_visible(p_empresa, c.vendedor_id);
  if not found then raise exception 'Elegí un cliente activo'; end if;
  select * into v_conf from private.ventas_configuracion(p_empresa);

  -- Vendedor: quien ve solo lo suyo carga a su nombre; los demás pueden elegir.
  if v_autor is not null then
    if v_vendedor is not null and v_vendedor <> auth.uid() then
      raise exception 'Solo podés cargar pedidos a tu nombre' using errcode = '42501'; end if;
    v_vendedor := auth.uid();
  elsif v_vendedor is not null then
    if not exists (select 1 from public.empresas_usuarios where empresa_id = p_empresa and usuario_id = v_vendedor and activo) then
      raise exception 'El vendedor no es un usuario activo de la empresa'; end if;
  else
    select m.usuario_id into v_vendedor from public.empresas_usuarios m
      where m.empresa_id = p_empresa and m.activo and m.usuario_id in (v_cliente.vendedor_id, auth.uid())
      order by m.usuario_id = v_cliente.vendedor_id desc nulls last limit 1;
  end if;

  if v_cot_id is not null then
    select * into v_cot from public.ventas_presupuestos where empresa_id = p_empresa and id = v_cot_id
      and (v_autor is null or creado_por = v_autor);
    if not found then raise exception 'Cotización inexistente'; end if;
    if v_cot.estado in ('rechazado', 'cancelado') then raise exception 'Esa cotización está cerrada: hacé una nueva'; end if;
    if v_cot.cliente_id is not null and v_cot.cliente_id <> v_cliente.id then raise exception 'La cotización es de otro cliente'; end if;
    select p.numero into v_otro from public.ventas_pedidos p where p.empresa_id = p_empresa and p.presupuesto_id = v_cot_id
      and p.estado in ('por_autorizar', 'confirmado', 'entregado', 'cerrado');
    if found then raise exception 'Esa cotización ya tiene el pedido Nº %', v_otro; end if;
    -- Aceptada, conserva el precio para su primer pedido. Si ese se canceló o rechazó, vuelve a contar el vencimiento.
    v_respeta := v_cot.vigente_hasta >= v_hoy or (v_cot.estado = 'aceptado' and not exists (select 1 from public.ventas_pedidos p
      where p.empresa_id = p_empresa and p.presupuesto_id = v_cot_id));
    if coalesce(p_datos ->> 'actualizar_precios', '') = 'true' then
      v_respeta := false;
    elsif not v_respeta then
      raise exception 'La cotización está vencida: actualizá los precios para seguir';
    end if;
  end if;

  if v_lista is not null then
    if not private.lista_vigente(p_empresa, v_lista) then
      if exists (select 1 from public.ventas_listas_precios where empresa_id = p_empresa and id = v_lista and moneda <> 'ARS') then
        raise exception 'Las listas en dólares todavía no se pueden usar para vender'; end if;
      raise exception 'Esa lista de precios no existe o no está vigente';
    end if;
    v_lista_ajena := not exists (select 1 from private.ventas_listas_permitidas(p_empresa, v_cliente.id) l where l.lista_id = v_lista);
  end if;

  for v_dato in select t.value from jsonb_array_elements(p_datos -> 'lineas') with ordinality t(value, n) order by t.n loop
    v_n := v_n + 1;
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá el renglón %', v_n; end if;
    v_item_id := private.leer_uuid(v_dato, 'item_id', 'el producto del renglón ' || v_n);
    select * into v_item from public.stock_items where empresa_id = p_empresa and id = v_item_id and activo
      and tipo_item = 'producto_terminado';
    if not found then raise exception 'El renglón % tiene un producto inactivo o que no es terminado', v_n; end if;
    if v_item.id = any (v_vistos) then raise exception 'Cada producto puede figurar una sola vez: % está repetido', v_item.nombre; end if;
    v_vistos := v_vistos || v_item.id;
    v_cant := private.leer_numero(v_dato, 'cantidad', 'la cantidad de ' || v_item.nombre);
    if v_cant is null or v_cant <= 0 or v_cant >= 1000000000000 or v_cant <> round(v_cant, 6) then
      raise exception 'Revisá la cantidad de %', v_item.nombre; end if;
    v_pide := false; v_habitual := null; v_cot_linea := null;
    if v_respeta then
      select * into v_cot_linea from public.ventas_presupuestos_lineas
        where empresa_id = p_empresa and presupuesto_id = v_cot_id and item_id = v_item.id;
    end if;
    if v_cot_linea.item_id is not null then
      -- Lo cotizado se respeta tal cual: su descuento y su lista ya se autorizaron al cotizar.
      if v_cant > v_cot_linea.cantidad then
        raise exception 'La cantidad de % supera la cotizada: hacé otra cotización o actualizá los precios', v_item.nombre; end if;
      v_base := v_cot_linea.precio_unitario_lista; v_desc := v_cot_linea.descuento_porcentaje;
      v_motivo := v_cot_linea.descuento_motivo; v_unit := v_cot_linea.precio_unitario;
      v_lista_linea := v_cot_linea.lista_precio_id; v_imp := v_cot_linea.impuesto_porcentaje; v_fuera := false;
    else
      select * into v_precio from private.sale_resolve_price(p_empresa, v_cliente.id, v_item.id, v_lista);
      if v_precio.source = 'fuera_de_lista' then
        raise exception '% no está en la lista elegida y la empresa no permite agregarlo', v_item.nombre; end if;
      if v_precio.price is null or v_precio.price <= 0 then raise exception 'Definí el precio de venta de %', v_item.nombre; end if;
      v_base := v_precio.price; v_lista_linea := v_precio.list_id; v_imp := v_precio.tax_percent; v_fuera := v_precio.outside_list;
      v_desc := coalesce(private.leer_numero(v_dato, 'descuento_porcentaje', 'el descuento de ' || v_item.nombre), 0);
      v_motivo := nullif(btrim(v_dato ->> 'descuento_motivo'), '');
      if v_desc = 0 then v_motivo := null; end if;
      if v_desc < 0 or v_desc >= 100 or v_desc <> round(v_desc, 2) then raise exception 'Revisá el descuento de %', v_item.nombre; end if;
      if length(v_motivo) > 200 then raise exception 'El motivo del descuento de % es demasiado largo', v_item.nombre; end if;
      if v_desc > v_conf.descuento_maximo then
        if length(regexp_replace(coalesce(v_motivo, ''), '[^[:alnum:]]', '', 'g')) < 3 then
          raise exception 'Indicá el motivo del descuento de %', v_item.nombre; end if;
        v_pide := true; v_con_descuento := v_con_descuento + 1; v_descuento_mayor := greatest(v_descuento_mayor, v_desc);
      end if;
      v_unit := round(v_base * (1 - v_desc / 100), 2);
      if v_unit <= 0 then raise exception 'El descuento de % deja el precio en cero', v_item.nombre; end if;
    end if;
    -- También si se cotizó sin cliente, o si la lista elegida no tiene el producto y toma el precio general.
    if v_lista_ajena or v_fuera or (v_cot_linea.item_id is not null and v_cot.cliente_id is null) then
      v_habitual := private.precio_habitual(p_empresa, v_cliente.id, v_item.id);
      if v_habitual is null or v_base < v_habitual then
        v_pide := true; v_con_lista := v_con_lista + 1;
      else v_habitual := null; end if;
    end if;
    v_esperado := private.leer_numero(v_dato, 'precio_esperado', 'el precio de ' || v_item.nombre);
    if v_esperado is not null and v_esperado <> v_unit then
      raise exception 'El precio de % cambió: actualizá la pantalla y revisá el pedido', v_item.nombre; end if;
    v_total := round(v_cant * v_unit, 2);
    v_neto := v_neto + v_total;
    if v_neto >= 1000000000000000 then raise exception 'El total supera el máximo permitido'; end if;
    select simbolo into v_simbolo from public.stock_unidades where empresa_id = p_empresa and id = v_item.unidad_id;
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('linea', v_n, 'item_id', v_item.id, 'item_codigo', v_item.codigo,
      'item_nombre', v_item.nombre, 'unidad_simbolo', v_simbolo, 'cantidad', v_cant, 'lista_precio_id', v_lista_linea,
      'fuera_de_lista', v_fuera, 'precio_unitario_lista', v_base, 'descuento_porcentaje', v_desc, 'descuento_motivo', v_motivo,
      'precio_unitario', v_unit, 'total_linea', v_total, 'impuesto_porcentaje', v_imp, 'precio_habitual', v_habitual,
      'requiere_autorizacion', v_pide, 'con_precio_esperado', v_esperado is not null));
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('porcentaje', g.porcentaje, 'base', g.base, 'impuesto', g.impuesto) order by g.porcentaje), '[]'::jsonb),
      coalesce(sum(g.impuesto), 0) into v_detalle, v_impuesto
    from (select (e ->> 'impuesto_porcentaje')::numeric as porcentaje, sum((e ->> 'total_linea')::numeric) as base,
        round(sum((e ->> 'total_linea')::numeric) * max((e ->> 'impuesto_porcentaje')::numeric) / 100, 2) as impuesto
      from jsonb_array_elements(v_lineas) e group by 1) g;

  -- Condiciones de pago: las del cliente o, si no tiene, las habituales de la empresa.
  v_plazo_cliente := coalesce(v_cliente.plazo_dias, v_conf.plazo_dias);
  v_anticipo_cliente := coalesce(v_cliente.anticipo_porcentaje, v_conf.anticipo_porcentaje);
  v_plazo := coalesce(private.leer_numero(p_datos, 'plazo_dias', 'el plazo'), v_plazo_cliente);
  v_anticipo := coalesce(private.leer_numero(p_datos, 'anticipo_porcentaje', 'el anticipo'), v_anticipo_cliente);
  if v_plazo not between 0 and 730 or v_plazo <> trunc(v_plazo) then raise exception 'El plazo va de 0 a 730 días'; end if;
  if v_anticipo not between 0 and 100 or v_anticipo <> round(v_anticipo, 2) then raise exception 'El anticipo va de 0 a 100 %%'; end if;
  begin
    v_entrega := nullif(p_datos ->> 'fecha_entrega', '')::date;
  exception when others then raise exception 'Revisá la fecha de entrega';
  end;
  if v_entrega < v_hoy or v_entrega > v_hoy + 1825 then raise exception 'La fecha de entrega no puede ser anterior a hoy'; end if;

  if private.module_enabled(p_empresa, 'facturacion') then
    if v_marca is null or v_marca not in ('con_factura', 'presupuesto') then
      raise exception 'Elegí si el pedido va con factura o como Presupuesto'; end if;
  else v_marca := null; end if;

  if v_con_descuento > 0 then
    v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'descuento', 'renglones', v_con_descuento, 'mayor', v_descuento_mayor)); end if;
  if v_con_lista > 0 then
    v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'lista', 'renglones', v_con_lista)); end if;
  if v_plazo > v_plazo_cliente or v_anticipo < v_anticipo_cliente then
    v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'condicion_pago',
      'plazo_habitual', v_plazo_cliente, 'anticipo_habitual', v_anticipo_cliente)); end if;
  if v_marca = 'presupuesto' and v_conf.marca_requiere_autorizacion then
    v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'marca')); end if;
  if v_cliente.limite_credito is not null then
    select * into v_deuda from private.ventas_deuda(p_empresa, v_cliente.id);
    -- Sin importes: quien no puede ver la situación del cliente solo sabe que supera el límite.
    if v_deuda.deuda + v_deuda.en_pedidos + v_neto > v_cliente.limite_credito then
      v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'limite')); end if;
  end if;

  return jsonb_build_object('cliente_id', v_cliente.id, 'cliente_nombre', v_cliente.nombre,
    'cliente_identificacion_fiscal', v_cliente.identificacion_fiscal, 'cliente_condicion_iva', v_cliente.condicion_iva,
    'direccion_entrega', btrim(coalesce(p_datos ->> 'direccion_entrega', v_cliente.direccion)),
    'vendedor_id', v_vendedor, 'presupuesto_id', v_cot_id, 'lista_precio_id', v_lista, 'marca', v_marca,
    'plazo_dias', v_plazo, 'anticipo_porcentaje', v_anticipo, 'fecha_entrega', v_entrega,
    'nota', btrim(coalesce(p_datos ->> 'nota', '')), 'motivos', v_motivos,
    'total_neto', v_neto, 'total_impuesto', v_impuesto, 'total', v_neto + v_impuesto, 'impuestos_detalle', v_detalle,
    'lineas', v_lineas);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_crear_pedido(p_empresa uuid, p_datos jsonb, p_solicitud uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_previo public.ventas_pedidos%rowtype; v jsonb; v_id uuid := gen_random_uuid(); v_numero bigint; v_estado text;
  v_pide boolean; v_cot uuid; v_cot_estado text; v_vendedor uuid; v_nombre text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'crear')
    or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin permiso para cargar pedidos' using errcode = '42501'; end if;
  if p_solicitud is null or jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Revisá los datos del pedido'; end if;
  -- Un doble clic o un reintento devuelve el mismo pedido.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pedido:' || p_empresa::text || ':' || p_solicitud::text, 0));
  select * into v_previo from public.ventas_pedidos where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.solicitud_datos <> p_datos then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_previo.id;
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  -- De a un pedido por cotización y por cliente: el límite se mira con lo anterior ya guardado.
  v_cot := private.leer_uuid(p_datos, 'presupuesto_id', 'la cotización');
  select estado into v_cot_estado from public.ventas_presupuestos where empresa_id = p_empresa and id = v_cot for update;
  perform 1 from public.ventas_clientes where empresa_id = p_empresa
    and id = private.leer_uuid(p_datos, 'cliente_id', 'el cliente') for no key update;
  v := private.ventas_calcular_pedido(p_empresa, p_datos);
  if exists (select 1 from jsonb_array_elements(v -> 'lineas') x where not (x ->> 'con_precio_esperado')::boolean) then
    raise exception 'Falta confirmar el precio de los productos: actualizá la pantalla'; end if;
  v_pide := jsonb_array_length(v -> 'motivos') > 0;
  v_estado := case when v_pide and not private.puede_autorizar_ventas(p_empresa) then 'por_autorizar' else 'confirmado' end;
  v_vendedor := (v ->> 'vendedor_id')::uuid;
  v_nombre := private.nombre_de_usuario(p_empresa, auth.uid());

  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'pedido') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'pedido' returning proximo_numero - 1 into v_numero;
  insert into public.ventas_pedidos(id, empresa_id, numero, solicitud_id, solicitud_datos, estado, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, cliente_condicion_iva, direccion_entrega, vendedor_id, vendedor_nombre, presupuesto_id,
    lista_precio_id, marca, plazo_dias, anticipo_porcentaje, fecha_entrega, nota, motivos_autorizacion, total_neto,
    total_impuesto, total, impuestos_detalle, autor_id, autor_nombre)
  values (v_id, p_empresa, v_numero, p_solicitud, p_datos, v_estado, (v ->> 'cliente_id')::uuid, v ->> 'cliente_nombre',
    v ->> 'cliente_identificacion_fiscal', v ->> 'cliente_condicion_iva', v ->> 'direccion_entrega', v_vendedor,
    case when v_vendedor is null then '' else private.nombre_de_usuario(p_empresa, v_vendedor) end, v_cot,
    (v ->> 'lista_precio_id')::uuid, v ->> 'marca', (v ->> 'plazo_dias')::numeric, (v ->> 'anticipo_porcentaje')::numeric,
    (v ->> 'fecha_entrega')::date, v ->> 'nota', v -> 'motivos', (v ->> 'total_neto')::numeric,
    (v ->> 'total_impuesto')::numeric, (v ->> 'total')::numeric, v -> 'impuestos_detalle', auth.uid(), v_nombre);
  insert into public.ventas_pedidos_lineas(empresa_id, pedido_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo,
    cantidad, lista_precio_id, fuera_de_lista, precio_unitario_lista, descuento_porcentaje, descuento_motivo, precio_unitario,
    total_linea, impuesto_porcentaje, precio_habitual, requiere_autorizacion)
  select p_empresa, v_id, x.linea, x.item_id, x.item_codigo, x.item_nombre, x.unidad_simbolo, x.cantidad, x.lista_precio_id,
    x.fuera_de_lista, x.precio_unitario_lista, x.descuento_porcentaje, x.descuento_motivo, x.precio_unitario, x.total_linea,
    x.impuesto_porcentaje, x.precio_habitual, x.requiere_autorizacion
  from jsonb_to_recordset(v -> 'lineas') as x(linea smallint, item_id uuid, item_codigo text, item_nombre text, unidad_simbolo text,
    cantidad numeric, lista_precio_id uuid, fuera_de_lista boolean, precio_unitario_lista numeric, descuento_porcentaje numeric,
    descuento_motivo text, precio_unitario numeric, total_linea numeric, impuesto_porcentaje numeric, precio_habitual numeric,
    requiere_autorizacion boolean);
  insert into public.ventas_pedidos_estados(empresa_id, pedido_id, estado_nuevo, autorizo, cambiado_por, cambiado_por_nombre)
  values (p_empresa, v_id, v_estado, v_pide and v_estado = 'confirmado', auth.uid(), v_nombre);
  if v_cot_estado = 'abierto' then
    update public.ventas_presupuestos set estado = 'aceptado', estado_cambiado_en = clock_timestamp(), estado_cambiado_por = auth.uid()
      where empresa_id = p_empresa and id = v_cot;
    insert into public.ventas_presupuestos_estados(empresa_id, presupuesto_id, estado_anterior, estado_nuevo, cambiado_por)
      values (p_empresa, v_cot, 'abierto', 'aceptado', auth.uid());
  end if;
  if v_estado = 'confirmado' then perform private.ventas_apartar_pedido(p_empresa, v_id); end if;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_autorizar_pedido(p_empresa uuid, p_pedido uuid, p_aprobar boolean, p_motivo text DEFAULT ''::text, p_confirma_limite boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype; v_nuevo text := case when p_aprobar then 'confirmado' else 'rechazado' end;
  v_motivo text := btrim(coalesce(p_motivo, '')); v_limite numeric; v_deuda record;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver')
    or not private.puede_autorizar_ventas(p_empresa) then
    raise exception 'Sin permiso para autorizar pedidos' using errcode = '42501'; end if;
  if p_aprobar is null or length(v_motivo) > 300 then raise exception 'Revisá la respuesta'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  -- De a un pedido por cliente, igual que al crear: el límite se mira con todo lo anterior ya guardado.
  select c.limite_credito into v_limite from public.ventas_clientes c where c.empresa_id = p_empresa
    and c.id = (select p.cliente_id from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = p_pedido) for no key update;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id) for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v.estado = v_nuevo then return; end if;
  if v.estado <> 'por_autorizar' then raise exception 'Ese pedido ya no espera autorización'; end if;
  if not p_aprobar and length(v_motivo) < 3 then raise exception 'Escribí por qué no se autoriza'; end if;
  -- Mientras esperaba pudo entrar otro pedido: si ahora supera el límite y nadie lo había avisado, se confirma aparte.
  if p_aprobar and v_limite is not null and not v.motivos_autorizacion @> '[{"tipo": "limite"}]' then
    select * into v_deuda from private.ventas_deuda(p_empresa, v.cliente_id);
    if v_deuda.deuda + v_deuda.en_pedidos + v.total_neto > v_limite then
      if p_confirma_limite is not true then
        raise exception 'Con este pedido el cliente ahora supera su límite: confirmá que lo autorizás igual'; end if;
      v_motivo := left('Autorizado sobre el límite. ' || v_motivo, 300);
    end if;
  end if;
  update public.ventas_pedidos set estado = v_nuevo where empresa_id = p_empresa and id = p_pedido;
  insert into public.ventas_pedidos_estados(empresa_id, pedido_id, estado_anterior, estado_nuevo, autorizo, motivo, cambiado_por, cambiado_por_nombre)
  values (p_empresa, p_pedido, v.estado, v_nuevo, p_aprobar, v_motivo, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid()));
  if p_aprobar then perform private.ventas_apartar_pedido(p_empresa, p_pedido); end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_pagina_pedidos(p_empresa uuid, p_busqueda text DEFAULT ''::text, p_filtro text DEFAULT 'abiertos'::text, p_pagina integer DEFAULT 0, p_tamano integer DEFAULT 25)
 RETURNS TABLE(id uuid, numero bigint, cliente_nombre text, vendedor_nombre text, estado text, marca text, fecha_entrega date, total_neto numeric, total numeric, renglones bigint, renglones_con_falta bigint, en_fabricacion boolean, motivos_autorizacion jsonb, creado_en timestamp with time zone, total_filas bigint, con_entregas boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_todos boolean := private.has_permission(p_empresa, 'ventas_de_todos', 'ver'); v_reserva boolean := private.ventas_reserva_activa(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('todos', 'abiertos', 'con_faltante', 'por_autorizar', 'confirmado', 'entregado', 'cerrado', 'rechazado', 'cancelado')
    or length(v_texto) > 100 then raise exception 'Filtro inválido'; end if;
  return query
  select p.id, p.numero, p.cliente_nombre, p.vendedor_nombre, p.estado, p.marca, p.fecha_entrega, p.total_neto, p.total,
    (select count(*) from public.ventas_pedidos_lineas l where l.empresa_id = p.empresa_id and l.pedido_id = p.id),
    case when v_reserva then (select count(*) from public.ventas_pedidos_lineas l
      join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id and not i.stock_infinito
      where l.empresa_id = p.empresa_id and l.pedido_id = p.id and l.cantidad_reservada < l.cantidad_pendiente) end,
    exists (select 1 from public.ventas_pedidos_fabricaciones f
      join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id and o.estado in ('pendiente', 'en_proceso')
      where f.empresa_id = p.empresa_id and f.pedido_id = p.id),
    p.motivos_autorizacion, p.creado_en, count(*) over (),
    exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p.empresa_id and l.pedido_id = p.id and l.cantidad_entregada > 0)
  from public.ventas_pedidos p
  where p.empresa_id = p_empresa
    and (v_todos or p.autor_id = auth.uid() or p.vendedor_id = auth.uid())
    and (v_texto = '' or p.numero::text = v_texto or position(v_texto in lower(p.cliente_nombre)) > 0
      or position(v_texto in lower(p.cliente_identificacion_fiscal)) > 0)
    and case p_filtro when 'todos' then true when 'abiertos' then p.estado in ('por_autorizar', 'confirmado')
      when 'con_faltante' then p.estado = 'confirmado' and exists (select 1 from public.ventas_pedidos_lineas l
        join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id and not i.stock_infinito
        where l.empresa_id = p.empresa_id and l.pedido_id = p.id and l.cantidad_reservada < l.cantidad_pendiente)
      else p.estado = p_filtro end
  order by case when p_filtro = 'todos' then 0 when p.estado = 'por_autorizar' then 0 else 1 end,
    case when p_filtro <> 'todos' then p.fecha_entrega end asc nulls last, p.creado_en desc, p.id
  limit v_tamano offset least(greatest(coalesce(p_pagina, 0), 0), 100000) * v_tamano;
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
    where empresa_id=p_company and id=p_customer and activo
      and private.ventas_de_persona_visible(p_company,vendedor_id) for share;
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
    if v_res.source='fuera_de_lista' then
      raise exception '% no está en la lista del cliente y la empresa no permite agregarlo',v_item.nombre;
    end if;
    if v_res.outside_list and v_res.price<private.precio_habitual(p_company,p_customer,v_item_id)
      and not private.puede_autorizar_ventas(p_company) then
      raise exception '% no está en la lista principal del cliente y así queda más barato: necesita autorización',v_item.nombre;
    end if;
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
      if not private.puede_autorizar_ventas(p_company) then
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

CREATE OR REPLACE FUNCTION public.ventas_entregar_pedido(p_empresa uuid, p_pedido uuid, p_datos jsonb, p_solicitud uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype; v_previa public.ventas%rowtype; v_envio jsonb; v_dato jsonb; v_lineas jsonb := '[]'::jsonb;
  v_fila record; v_cant numeric; v_destinatario text; v_direccion text; v_nota text; v_total numeric; v_n integer := 0;
  v_venta uuid := gen_random_uuid(); v_remito uuid := gen_random_uuid(); v_num_venta bigint; v_num_remito bigint;
  v_stock boolean := private.module_enabled(p_empresa, 'stock'); v_operacion uuid; v_costo numeric; v_item public.stock_items%rowtype;
  v_deposito public.stock_depositos%rowtype; v_lote text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_entregas', 'crear')
    or not private.has_permission(p_empresa, 'ventas_entregas', 'ver') then
    raise exception 'Sin permiso para entregar pedidos' using errcode = '42501'; end if;
  if p_solicitud is null or p_pedido is null or jsonb_typeof(p_datos) is distinct from 'object'
    or jsonb_typeof(p_datos -> 'lineas') is distinct from 'array' or jsonb_array_length(p_datos -> 'lineas') not between 1 and 500 then
    raise exception 'Revisá los productos que se entregan (entre 1 y 500 renglones)'; end if;
  -- Un doble clic o un reintento devuelve la misma entrega.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sale:' || p_empresa::text || ':' || p_solicitud::text, 0));
  v_envio := jsonb_build_object('pedido', p_pedido, 'datos', p_datos);
  select * into v_previa from public.ventas where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previa.entregado_por is distinct from auth.uid() or v_previa.solicitud_datos <> v_envio then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return (select jsonb_build_object('venta_id', v_previa.id, 'numero', v_previa.numero, 'remito_id', r.id, 'remito_numero', r.numero)
      from public.stock_remitos r where r.empresa_id = p_empresa and r.solicitud_id = p_solicitud);
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  -- De a una entrega por pedido: la segunda espera y ve lo que ya salió.
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id) for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v.estado = 'por_autorizar' then raise exception 'Ese pedido todavía espera autorización'; end if;
  if v.estado <> 'confirmado' then raise exception 'Ese pedido no tiene nada pendiente de entregar'; end if;

  v_destinatario := left(coalesce(nullif(btrim(p_datos ->> 'destinatario'), ''), v.cliente_nombre), 120);
  v_direccion := btrim(coalesce(p_datos ->> 'direccion_entrega', v.direccion_entrega));
  v_nota := btrim(coalesce(p_datos ->> 'nota', ''));
  if length(v_destinatario) < 3 then raise exception 'Escribí a quién se entrega'; end if;
  if length(v_direccion) > 300 then raise exception 'La dirección de entrega es demasiado larga'; end if;
  if length(v_nota) > 250 then raise exception 'Las observaciones son demasiado largas'; end if;
  v_nota := 'Pedido Nº ' || v.numero || case when v_nota = '' then '' else ' · ' || v_nota end;

  for v_dato in select value from jsonb_array_elements(p_datos -> 'lineas') loop
    if jsonb_typeof(v_dato) <> 'object' or coalesce(v_dato ->> 'linea', '') !~ '^[0-9]{1,3}$' then raise exception 'Revisá los productos que se entregan'; end if;
    v_cant := private.leer_numero(v_dato, 'cantidad', 'las cantidades entregadas');
    if v_cant is null or v_cant <= 0 or v_cant >= 1000000000000 or v_cant <> round(v_cant, 6) then
      raise exception 'Revisá las cantidades entregadas'; end if;
    v_n := v_n + 1;
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('n', v_n, 'linea', (v_dato ->> 'linea')::smallint, 'cantidad', v_cant,
      'deposito_id', case when v_stock then private.leer_uuid(v_dato, 'deposito_id', 'el depósito') end,
      'lote', case when v_stock then nullif(btrim(v_dato ->> 'lote'), '') end));
  end loop;
  if exists (select 1 from jsonb_array_elements(v_lineas) x group by x -> 'linea', x -> 'deposito_id', lower(x ->> 'lote') having count(*) > 1) then
    raise exception 'Hay un producto repetido con el mismo depósito y lote'; end if;
  for v_fila in
    select x.linea, sum(x.cantidad) as cantidad, l.item_nombre, l.cantidad_pendiente
    from jsonb_to_recordset(v_lineas) as x(linea smallint, cantidad numeric)
    left join public.ventas_pedidos_lineas l on l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.linea = x.linea
    group by x.linea, l.item_nombre, l.cantidad_pendiente order by x.linea
  loop
    if v_fila.item_nombre is null then raise exception 'Hay un producto que no es de este pedido'; end if;
    if v_fila.cantidad > v_fila.cantidad_pendiente then
      raise exception 'De % quedan % por entregar', v_fila.item_nombre, trim_scale(v_fila.cantidad_pendiente); end if;
  end loop;

  -- El número de remito se toma antes que el turno de stock, igual que en los demás remitos.
  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'remito') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'remito' returning proximo_numero - 1 into v_num_remito;
  if v_stock then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
  end if;
  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'venta') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'venta' returning proximo_numero - 1 into v_num_venta;

  -- El importe se calcula sobre lo acumulado: entregando por partes, la suma da los mismos centavos que el pedido.
  select jsonb_agg(d.dato order by d.linea, d.n), sum(d.importe) into v_lineas, v_total from (
    select x.linea, x.n, i.importe, jsonb_build_object('linea', x.linea, 'cantidad', x.cantidad, 'deposito_id', x.deposito_id, 'lote', x.lote,
      'importe', i.importe) as dato
    from (select y.*, sum(y.cantidad) over (partition by y.linea order by y.n) as acumulado
      from jsonb_to_recordset(v_lineas) as y(n integer, linea smallint, cantidad numeric, deposito_id uuid, lote text)) x
    join public.ventas_pedidos_lineas l on l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.linea = x.linea
    cross join lateral (select round((l.cantidad - l.cantidad_pendiente + x.acumulado) * l.precio_unitario, 2)
      - round((l.cantidad - l.cantidad_pendiente + x.acumulado - x.cantidad) * l.precio_unitario, 2) as importe) i) d;

  insert into public.ventas(id, empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, nota, total, autor_id, pedido_id, entregado_por)
  values (v_venta, p_empresa, v_num_venta, p_solicitud, v_envio, v.cliente_id, v.cliente_nombre, v.cliente_identificacion_fiscal,
    'Entrega · ' || v_nota, v_total, coalesce(v.vendedor_id, v.autor_id), p_pedido, auth.uid());
  insert into public.stock_remitos(id, empresa_id, numero, solicitud_id, solicitud_datos, tipo, venta_id, destinatario, nota,
    direccion_entrega, autor_id)
  values (v_remito, p_empresa, v_num_remito, p_solicitud, v_envio, 'venta', v_venta, v_destinatario, v_nota, v_direccion, auth.uid());

  -- Habilita solo los descuentos de esta entrega (private.can_post_stock).
  perform pg_catalog.set_config('dromux.venta', v_venta::text, true);
  v_n := 0;
  for v_fila in
    select x.cantidad, x.deposito_id, x.lote, x.importe, l.item_id, l.item_codigo, l.item_nombre, l.unidad_simbolo, l.precio_unitario,
      l.lista_precio_id, l.precio_unitario_lista, l.descuento_porcentaje, l.descuento_motivo, l.impuesto_porcentaje
    from jsonb_array_elements(v_lineas) with ordinality e(dato, orden)
    cross join lateral jsonb_to_record(e.dato) as x(linea smallint, cantidad numeric, deposito_id uuid, lote text, importe numeric)
    join public.ventas_pedidos_lineas l on l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.linea = x.linea
    order by e.orden
  loop
    v_n := v_n + 1;
    v_operacion := null; v_lote := null; v_deposito := null;
    select * into v_item from public.stock_items where empresa_id = p_empresa and id = v_fila.item_id for share;
    if v_stock then
      select * into v_deposito from public.stock_depositos where empresa_id = p_empresa and id = v_fila.deposito_id and activo for share;
      if not found then raise exception 'Elegí de qué depósito sale %', v_fila.item_nombre; end if;
      if not v_item.activo then raise exception '% está inactivo: activalo para poder entregarlo', v_fila.item_nombre; end if;
      if v_item.usa_lotes then
        select t.codigo into v_lote from public.stock_lotes t where t.empresa_id = p_empresa and t.item_id = v_fila.item_id
          and lower(t.codigo) = lower(v_fila.lote);
        if not found then raise exception 'Elegí el lote de %', v_fila.item_nombre; end if;
      end if;
      -- Descuenta el stock y, en el mismo paso, lo pendiente y lo apartado del pedido.
      v_operacion := public.post_stock_operation(p_empresa, v_fila.item_id, v_deposito.id, null, 'egreso', v_fila.cantidad,
        'Entrega del pedido Nº ' || v.numero || ' · remito Nº ' || v_num_remito, gen_random_uuid(), v_lote, null);
    end if;
    if not v_stock or v_item.stock_infinito then
      perform private.ventas_descontar_entrega(p_empresa, p_pedido, v_fila.item_id, v_fila.cantidad);
    end if;
    select round(r.costo_estimado / r.cantidad, 2) into v_costo from public.produccion_fabricaciones r
      where r.empresa_id = p_empresa and r.producto_id = v_fila.item_id order by r.creado_en desc limit 1;
    insert into public.ventas_lineas(empresa_id, venta_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo, deposito_id,
      deposito_codigo, lote_codigo, cantidad, precio_unitario, total_linea, costo_unitario_estimado, operacion_stock_id,
      lista_precio_id, precio_unitario_lista, descuento_porcentaje, descuento_motivo, impuesto_porcentaje)
    values (p_empresa, v_venta, v_n, v_fila.item_id, v_fila.item_codigo, v_fila.item_nombre, v_fila.unidad_simbolo, v_deposito.id,
      coalesce(v_deposito.codigo, ''), v_lote, v_fila.cantidad, v_fila.precio_unitario, v_fila.importe,
      coalesce(v_costo, v_item.costo_unitario_referencia), v_operacion, v_fila.lista_precio_id, v_fila.precio_unitario_lista,
      v_fila.descuento_porcentaje, v_fila.descuento_motivo, v_fila.impuesto_porcentaje);
    insert into public.stock_remitos_lineas(empresa_id, remito_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo, deposito_id,
      deposito_nombre, lote_codigo, cantidad, operacion_stock_id, venta_id, venta_linea)
    values (p_empresa, v_remito, v_n, v_fila.item_id, v_fila.item_codigo, v_fila.item_nombre, v_fila.unidad_simbolo, v_deposito.id,
      coalesce(v_deposito.nombre, ''), v_lote, v_fila.cantidad, v_operacion, v_venta, v_n);
  end loop;
  perform pg_catalog.set_config('dromux.venta', '', true);
  if not exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.cantidad_pendiente > 0) then
    perform private.ventas_anotar_estado(p_empresa, p_pedido, v.estado, 'entregado', 'Última entrega: remito Nº ' || v_num_remito);
  end if;
  return jsonb_build_object('venta_id', v_venta, 'numero', v_num_venta, 'remito_id', v_remito, 'remito_numero', v_num_remito);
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
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','gestionar') then
    raise exception 'Sin permiso para anular ventas ni recibir devoluciones' using errcode='42501'; end if;
  if p_kind not in ('anulacion','devolucion') or p_kind is null or p_sale is null
    or p_request_id is null or length(btrim(coalesce(p_reason,''))) not between 5 and 300
    or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'Indicá el motivo y los productos a devolver'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('receivable:'||p_company::text||':'||p_sale::text,0));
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
        where empresa_id=p_company and pedido_id=v_sale.pedido_id and item_id=v_row.item_id;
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
  update public.ventas_ajustes set credito_total=v_credit
    where empresa_id=p_company and id=v_adjustment;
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

CREATE OR REPLACE FUNCTION public.assign_sale_payment_account(p_company uuid, p_payment uuid, p_account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','editar') then
    raise exception 'Sin permiso para asignar cobros' using errcode='42501'; end if;
  perform 1 from public.ventas_cobros where empresa_id=p_company and id=p_payment;
  if not found then raise exception 'Cobro inexistente'; end if;
  perform 1 from public.finanzas_cuentas where empresa_id=p_company and id=p_account and activo;
  if not found then raise exception 'Elegí una cuenta activa'; end if;
  insert into public.finanzas_cobros_cuentas(empresa_id,cobro_id,cuenta_id,autor_id)
  values(p_company,p_payment,p_account,auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.treasury_activity(p_company uuid)
 RETURNS TABLE(id uuid, account_id uuid, kind text, amount numeric, note text, occurred_on date, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','ver') then
    raise exception 'Sin permiso para consultar tesorería' using errcode='42501'; end if;
  return query select x.id,x.cuenta_id,x.tipo,x.importe,x.nota,x.fecha,x.creado_en
  from (
    select t.id,t.cuenta_id,t.tipo,t.importe,t.nota,t.fecha,t.creado_en
      from public.finanzas_movimientos t where t.empresa_id=p_company
    union all
    select sp.id,psa.cuenta_id,
      case when r.cobro_id is null then 'customer_payment' else 'annulled_payment' end,
      case when r.cobro_id is null then sp.importe else 0::numeric end,
      'Venta Nº '||s.numero::text||' · '||s.cliente_nombre,
      sp.fecha_pago,sp.creado_en
    from public.finanzas_cobros_cuentas psa
    join public.ventas_cobros sp on sp.empresa_id=psa.empresa_id and sp.id=psa.cobro_id
    join public.ventas s on s.empresa_id=sp.empresa_id and s.id=sp.venta_id
    left join public.ventas_cobros_reversiones r on r.empresa_id=sp.empresa_id
      and r.cobro_id=sp.id
    where psa.empresa_id=p_company
  ) x order by x.creado_en desc limit 100;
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

CREATE OR REPLACE FUNCTION private.ventas_entregas_de_pedido(p_empresa uuid, p_pedido uuid, p_con_importes boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('venta_id', v.id, 'numero', v.numero, 'creado_en', v.creado_en,
      'entregado_por', private.nombre_de_usuario(p_empresa, v.entregado_por),
      'anulada', exists (select 1 from public.ventas_ajustes a where a.empresa_id = v.empresa_id and a.venta_id = v.id and a.tipo = 'anulacion'),
      'remito_id', d.id, 'remito_numero', d.numero, 'remito_estado', d.estado, 'destinatario', d.destinatario,
      'direccion_entrega', d.direccion_entrega, 'recibido_por', d.recibido_por, 'recibido_en', d.recibido_en,
      'lineas', (select jsonb_agg(jsonb_build_object('linea', l.linea, 'item_id', l.item_id, 'item_codigo', l.item_codigo,
          'item_nombre', l.item_nombre, 'unidad_simbolo', l.unidad_simbolo, 'cantidad', l.cantidad,
          'deposito_codigo', l.deposito_codigo, 'lote_codigo', l.lote_codigo,
          'devuelto', (select coalesce(sum(x.cantidad), 0) from public.ventas_ajustes_lineas x
            where x.empresa_id = l.empresa_id and x.venta_id = l.venta_id and x.venta_linea = l.linea)) order by l.linea)
        from public.ventas_lineas l where l.empresa_id = v.empresa_id and l.venta_id = v.id))
      || case when p_con_importes then jsonb_build_object('total', v.total,
        'devuelto_total', (select coalesce(sum(a.credito_total), 0) from public.ventas_ajustes a
          where a.empresa_id = v.empresa_id and a.venta_id = v.id)) else '{}'::jsonb end
    order by v.numero desc), '[]'::jsonb)
  from public.ventas v
  left join lateral (select r.* from public.stock_remitos r where r.empresa_id = v.empresa_id and r.venta_id = v.id
    order by r.numero desc limit 1) d on true
  where v.empresa_id = p_empresa and v.pedido_id = p_pedido
$function$;

CREATE OR REPLACE FUNCTION private.ventas_deuda(p_empresa uuid, p_cliente uuid)
 RETURNS TABLE(deuda numeric, en_pedidos numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    (select coalesce(sum(s.total
        - coalesce((select sum(a.credito_total) from public.ventas_ajustes a where a.empresa_id = s.empresa_id and a.venta_id = s.id), 0)
        - coalesce((select sum(c.importe) from public.ventas_cobros c where c.empresa_id = s.empresa_id and c.venta_id = s.id
            and not exists (select 1 from public.ventas_cobros_reversiones r where r.empresa_id = c.empresa_id and r.cobro_id = c.id)), 0)
        + coalesce((select sum(g.importe) from public.ventas_reintegros g where g.empresa_id = s.empresa_id and g.venta_id = s.id), 0)), 0)
      from public.ventas s where s.empresa_id = p_empresa and s.cliente_id = p_cliente),
    (select coalesce(sum(round(l.cantidad_pendiente * l.precio_unitario, 2)), 0)
      from public.ventas_pedidos p join public.ventas_pedidos_lineas l on l.empresa_id = p.empresa_id and l.pedido_id = p.id
      where p.empresa_id = p_empresa and p.cliente_id = p_cliente and p.estado = 'confirmado')
$function$;

CREATE OR REPLACE FUNCTION private.guard_sale_payment_net()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_net numeric; v_paid numeric;
begin
  select greatest(0,s.total-coalesce(sum(a.credito_total),0)) into v_net
  from public.ventas s left join public.ventas_ajustes a
    on a.empresa_id=s.empresa_id and a.venta_id=s.id
  where s.empresa_id=new.empresa_id and s.id=new.venta_id
  group by s.total;
  select coalesce(sum(p.importe),0) into v_paid from public.ventas_cobros p
    where p.empresa_id=new.empresa_id and p.venta_id=new.venta_id
      and not exists(select 1 from public.ventas_cobros_reversiones r
        where r.empresa_id=p.empresa_id and r.cobro_id=p.id);
  if v_net is null or v_paid+new.importe>v_net then
    raise exception 'El cobro supera el saldo neto después de las devoluciones'; end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_reversal_after_refund()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_net numeric; v_paid numeric; v_refunded numeric; v_payment public.ventas_cobros%rowtype;
begin
  select * into v_payment from public.ventas_cobros
    where empresa_id=new.empresa_id and id=new.cobro_id;
  select greatest(0,s.total-coalesce(sum(a.credito_total),0)) into v_net
    from public.ventas s left join public.ventas_ajustes a
      on a.empresa_id=s.empresa_id and a.venta_id=s.id
    where s.empresa_id=new.empresa_id and s.id=v_payment.venta_id
    group by s.total;
  select coalesce(sum(p.importe),0) into v_paid from public.ventas_cobros p
    where p.empresa_id=new.empresa_id and p.venta_id=v_payment.venta_id
      and p.id<>new.cobro_id and not exists(
        select 1 from public.ventas_cobros_reversiones r
        where r.empresa_id=p.empresa_id and r.cobro_id=p.id);
  select coalesce(sum(f.importe),0) into v_refunded from public.ventas_reintegros f
    where f.empresa_id=new.empresa_id and f.venta_id=v_payment.venta_id;
  if v_refunded>greatest(0,v_paid-v_net) then
    raise exception 'El cobro ya tiene un reintegro: no puede anularse sin regularizarlo'; end if;
  return new;
end;
$function$;

create trigger guard_sale_payment_net before insert on public.ventas_cobros for each row execute function private.guard_sale_payment_net();
create trigger guard_reversal_after_refund before insert on public.ventas_cobros_reversiones for each row execute function private.guard_reversal_after_refund();

create policy ventas_cobros_read on public.ventas_cobros for select to authenticated using ((( SELECT private.has_permission(ventas_cobros.empresa_id, 'finanzas'::text, 'ver'::text) AS has_permission) OR (( SELECT private.has_permission(ventas_cobros.empresa_id, 'ventas_cobranzas'::text, 'ver'::text) AS has_permission) AND (EXISTS ( SELECT 1
   FROM ventas v
  WHERE ((v.empresa_id = ventas_cobros.empresa_id) AND (v.id = ventas_cobros.venta_id)))))));
create policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones for select to authenticated using ((( SELECT private.has_permission(ventas_cobros_reversiones.empresa_id, 'finanzas'::text, 'ver'::text) AS has_permission) OR (( SELECT private.has_permission(ventas_cobros_reversiones.empresa_id, 'ventas_cobranzas'::text, 'ver'::text) AS has_permission) AND (EXISTS ( SELECT 1
   FROM ventas v
  WHERE ((v.empresa_id = ventas_cobros_reversiones.empresa_id) AND (v.id = ventas_cobros_reversiones.venta_id)))))));

do $$
declare v_funcion regprocedure;
begin
  for v_funcion in select p.oid from pg_proc p where (p.pronamespace = 'public'::regnamespace and p.proname = 'ventas_pagina_pedidos')
    or (p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_configuracion', 'guard_sale_payment_net', 'guard_reversal_after_refund')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
  end loop;
end $$;
grant execute on function public.ventas_pagina_pedidos(uuid, text, text, integer, integer) to authenticated;

commit;
