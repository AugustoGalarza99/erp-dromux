-- Deshacer 025. Quita Facturación: datos fiscales, puntos de venta, comprobantes y la marca de la venta directa.
-- Se niega si ya hay comprobantes o ventas con marca: se perderían. Los datos fiscales y puntos de venta cargados sí se pierden.
begin;

do $$
begin
  if exists (select 1 from public.facturacion_comprobantes) or exists (select 1 from public.ventas where marca is not null or clase <> 'mercaderia') then
    raise exception 'Hay comprobantes o ventas con marca: no se puede deshacer sin perderlos'; end if;
end $$;

drop function private.ventas_liberar_sobrante(uuid,uuid, uuid);
drop function public.post_sale(uuid,uuid,text,jsonb,uuid, text);
drop function public.post_sale_with_payment(uuid,uuid,text,jsonb,uuid,uuid,text,numeric,text,uuid, text);
alter table public.ventas_ajustes drop constraint ventas_ajustes_comprobante_fkey;
alter table public.ventas_ajustes drop column comprobante_id;
drop table public.facturacion_comprobantes_lineas;
drop table public.facturacion_comprobantes;
drop table public.facturacion_puntos_venta;
drop table public.facturacion_config;
drop table private.facturacion_parametros;
drop function private.facturacion_parametro(text, date);
drop function private.facturacion_entorno(uuid);
drop function private.facturacion_suma_iva(uuid);
drop function private.facturacion_numero(integer, bigint);
drop function private.facturacion_nombre(text, text);
drop function private.facturacion_alicuota(numeric);
drop function private.facturacion_receptor(uuid, uuid, text);
drop function private.facturacion_faltantes(uuid);
drop function private.facturacion_saldos(uuid, uuid[], uuid[]);
drop function private.facturacion_situaciones(uuid, uuid[], uuid[]);
drop function private.facturacion_visible(uuid, uuid, uuid);
drop function private.facturacion_calcular(uuid, jsonb);
drop function private.facturacion_repartir_credito(uuid, uuid, uuid, jsonb, boolean);
drop function private.facturacion_aplicar_en_cuenta(uuid, uuid);
drop function private.facturacion_comprobante_protegido();
drop function public.facturacion_opciones(uuid);
drop function public.facturacion_guardar_opciones(uuid, jsonb);
drop function public.facturacion_guardar_punto_venta(uuid, uuid, jsonb);
drop function public.facturacion_eliminar_punto_venta(uuid, uuid);
drop function public.facturacion_revisar(uuid, jsonb);
drop function public.facturacion_crear(uuid, jsonb, uuid);
drop function public.facturacion_descartar(uuid, uuid);
drop function private.facturacion_pasar_a_cuenta(uuid, uuid);
drop function public.facturacion_reintentar_cuenta(uuid, uuid);
drop function public.facturacion_iniciar_envio(uuid, uuid, bigint);
drop function public.facturacion_registrar_respuesta(uuid, uuid, jsonb);
drop function public.facturacion_marcas(uuid, uuid[], uuid[]);
drop function public.facturacion_pagina_por_facturar(uuid, text, text, integer, integer);
drop function public.facturacion_pagina_comprobantes(uuid, text, text, date, date, integer, integer);
drop function public.facturacion_detalle(uuid, uuid);

CREATE OR REPLACE FUNCTION private.ventas_saldos(p_empresa uuid, p_cliente uuid DEFAULT NULL::uuid)
 RETURNS TABLE(venta_id uuid, numero bigint, cliente_id uuid, cliente_nombre text, autor_id uuid, pedido_id uuid, marca text, creado_en timestamp with time zone, vence_en date, a_cobrar numeric, aplicado numeric, pendiente numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select v.id, v.numero, v.cliente_id, v.cliente_nombre, v.autor_id, v.pedido_id, p.marca, v.creado_en,
    coalesce(v.vence_en, (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date),
    v.total_a_cobrar - j.credito, a.aplicado, v.total_a_cobrar - j.credito - a.aplicado
  from public.ventas v
  left join public.ventas_pedidos p on p.empresa_id = v.empresa_id and p.id = v.pedido_id
  cross join lateral (select coalesce(sum(x.credito_a_cobrar), 0) as credito from public.ventas_ajustes x
    where x.empresa_id = v.empresa_id and x.venta_id = v.id) j
  cross join lateral (select coalesce(sum(x.importe), 0) as aplicado from public.ventas_aplicaciones x
    where x.empresa_id = v.empresa_id and x.venta_id = v.id) a
  where v.empresa_id = p_empresa and (p_cliente is null or v.cliente_id = p_cliente)
$function$;

CREATE OR REPLACE FUNCTION private.ventas_movimientos_cuenta(p_empresa uuid, p_cliente uuid)
 RETURNS TABLE(fecha date, orden timestamp with time zone, tipo text, documento_id uuid, numero bigint, detalle text, marca text, vence_en date, debe numeric, haber numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (s.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, s.creado_en, 'venta', s.venta_id, s.numero, '', s.marca, s.vence_en, v.total_a_cobrar, 0
    from private.ventas_saldos(p_empresa, p_cliente) s join public.ventas v on v.empresa_id = p_empresa and v.id = s.venta_id
  union all
  select (j.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, j.creado_en, j.tipo, v.id, v.numero, j.motivo, p.marca, null, 0, j.credito_a_cobrar
    from public.ventas_ajustes j join public.ventas v on v.empresa_id = j.empresa_id and v.id = j.venta_id
    left join public.ventas_pedidos p on p.empresa_id = v.empresa_id and p.id = v.pedido_id
    where v.empresa_id = p_empresa and v.cliente_id = p_cliente
  union all
  select r.fecha, r.creado_en, 'recibo', r.id, r.numero, r.nota, null, null, 0, r.importe
    from public.ventas_recibos r where r.empresa_id = p_empresa and r.cliente_id = p_cliente
  union all
  select (r.anulado_en at time zone 'America/Argentina/Buenos_Aires')::date, r.anulado_en, 'recibo_anulado', r.id, r.numero, r.motivo_anulacion, null, null, r.importe, 0
    from public.ventas_recibos r where r.empresa_id = p_empresa and r.cliente_id = p_cliente and r.anulado_en is not null
  union all
  select (g.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, g.creado_en, 'dinero_devuelto', g.id, null, g.motivo, null, null, g.importe, 0
    from public.ventas_reintegros g where g.empresa_id = p_empresa and g.cliente_id = p_cliente
$function$;

CREATE OR REPLACE FUNCTION private.ventas_liberar_sobrante(p_empresa uuid, p_venta uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; v_sobra numeric := -private.ventas_pendiente(p_empresa, p_venta); v_toma numeric;
begin
  for v in select a.recibo_id, sum(a.importe) as aplicado from public.ventas_aplicaciones a
    join public.ventas_recibos r on r.empresa_id = a.empresa_id and r.id = a.recibo_id
    where a.empresa_id = p_empresa and a.venta_id = p_venta group by a.recibo_id, r.numero having sum(a.importe) > 0 order by r.numero desc loop
    exit when v_sobra <= 0;
    v_toma := least(v_sobra, v.aplicado);
    insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id)
      values (p_empresa, v.recibo_id, p_venta, -v_toma, 'devolucion', auth.uid());
    v_sobra := v_sobra - v_toma;
  end loop;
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
  v_con_descuento integer := 0; v_descuento_mayor numeric := 0; v_con_lista integer := 0; v_deuda record; v_suma_iva boolean; v_a_cobrar numeric;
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

  -- Con marca manda la marca. Sin marca: si se cotizó con el IVA a la vista, se cobra lo que decía la cotización.
  v_suma_iva := case v_marca when 'con_factura' then true when 'presupuesto' then false
    else coalesce(v_cot.mostrar_impuesto or v_cot.impuesto_incluido, false) or v_conf.iva_sin_marca end;
  v_a_cobrar := v_neto + case when v_suma_iva then v_impuesto else 0 end;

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
    if v_deuda.deuda + v_deuda.en_pedidos + v_a_cobrar > v_cliente.limite_credito then
      v_motivos := v_motivos || jsonb_build_array(jsonb_build_object('tipo', 'limite')); end if;
  end if;

  return jsonb_build_object('cliente_id', v_cliente.id, 'cliente_nombre', v_cliente.nombre,
    'cliente_identificacion_fiscal', v_cliente.identificacion_fiscal, 'cliente_condicion_iva', v_cliente.condicion_iva,
    'direccion_entrega', btrim(coalesce(p_datos ->> 'direccion_entrega', v_cliente.direccion)),
    'vendedor_id', v_vendedor, 'presupuesto_id', v_cot_id, 'lista_precio_id', v_lista, 'marca', v_marca,
    'plazo_dias', v_plazo, 'anticipo_porcentaje', v_anticipo, 'fecha_entrega', v_entrega,
    'nota', btrim(coalesce(p_datos ->> 'nota', '')), 'motivos', v_motivos,
    'total_neto', v_neto, 'total_impuesto', v_impuesto, 'total', v_neto + v_impuesto, 'suma_iva', v_suma_iva, 'total_a_cobrar', v_a_cobrar, 'impuestos_detalle', v_detalle,
    'lineas', v_lineas);
end;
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
    'marca_requiere_autorizacion', v.marca_requiere_autorizacion, 'iva_sin_marca', v.iva_sin_marca, 'descuento_maximo', v.descuento_maximo,
    'usa_marca', private.module_enabled(p_empresa, 'facturacion'), 'usa_stock', private.module_enabled(p_empresa, 'stock'),
    'puede_autorizar', private.puede_autorizar_ventas(p_empresa));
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
  v_conf record;
  v_impuestos jsonb := '[]'::jsonb;
  v_impuesto numeric := 0;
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
  -- El turno de la cuenta va antes que el de stock, igual que en entregas y devoluciones.
  perform private.ventas_tomar_cuenta(p_company,p_customer);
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
  select * into v_conf from private.ventas_configuracion(p_company);
  -- Una venta directa todavía no lleva marca: suma IVA solo si la empresa lo eligió.
  if v_conf.iva_sin_marca then
    select coalesce(jsonb_agg(jsonb_build_object('porcentaje',g.porcentaje,'base',g.base,'impuesto',g.impuesto) order by g.porcentaje),'[]'::jsonb),
        coalesce(sum(g.impuesto),0) into v_impuestos,v_impuesto
      from (select (e->>'tax_percent')::numeric porcentaje,sum((e->>'line_total')::numeric) base,
          round(sum((e->>'line_total')::numeric)*(e->>'tax_percent')::numeric/100,2) impuesto
        from jsonb_array_elements(v_posted) e where (e->>'tax_percent')::numeric>0 group by (e->>'tax_percent')::numeric) g;
  end if;
  insert into public.empresas_numeradores(empresa_id,documento) values(p_company,'venta') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero=proximo_numero+1
    where empresa_id=p_company and documento='venta' returning proximo_numero-1 into v_number;
  insert into public.ventas(id,empresa_id,numero,solicitud_id,solicitud_datos,
    cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,total_impuesto,impuestos_detalle,vence_en)
  values(v_sale,p_company,v_number,p_request_id,v_payload,p_customer,
    v_customer.nombre,v_customer.identificacion_fiscal,btrim(p_note),v_total,auth.uid(),v_impuesto,v_impuestos,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date+coalesce(v_customer.plazo_dias,v_conf.plazo_dias));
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
  select total_a_cobrar into v_total from public.ventas where empresa_id=p_company and id=v_sale;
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
  -- El IVA vuelve en la misma proporción; cuando no queda nada de una alícuota, vuelve todo lo que restaba.
  select coalesce(jsonb_agg(jsonb_build_object('porcentaje',g.porcentaje,'base',g.base,'impuesto',g.impuesto) order by g.porcentaje),'[]'::jsonb),
      coalesce(sum(g.impuesto),0) into v_impuestos,v_impuesto
    from (select t.porcentaje,c.ahora base,case when t.base=c.todo then t.impuesto-c.previo
        else least(t.impuesto-c.previo,round(c.ahora*t.porcentaje/100,2)) end impuesto
      from jsonb_to_recordset(v_sale.impuestos_detalle) t(porcentaje numeric,base numeric,impuesto numeric)
      cross join lateral (select coalesce(sum(al.credito_importe) filter(where al.ajuste_id=v_adjustment),0) ahora,
          coalesce(sum(al.credito_importe),0) todo,
          (select coalesce(sum(d.impuesto),0) from public.ventas_ajustes a
            cross join lateral jsonb_to_recordset(a.impuestos_detalle) d(porcentaje numeric,impuesto numeric)
            where a.empresa_id=p_company and a.venta_id=p_sale and d.porcentaje=t.porcentaje) previo
        from public.ventas_ajustes_lineas al join public.ventas_lineas l on l.empresa_id=al.empresa_id
          and l.venta_id=al.venta_id and l.linea=al.venta_linea
        where al.empresa_id=p_company and al.venta_id=p_sale and l.impuesto_porcentaje=t.porcentaje) c
      where c.ahora>0) g;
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
      (select coalesce(sum(s.pendiente),0) from private.ventas_saldos(p_company) s where v_autor is null or s.autor_id=v_autor));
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

alter table public.ventas drop constraint ventas_marca_check;
alter table public.ventas drop constraint ventas_clase_check;
alter table public.ventas drop column marca;
alter table public.ventas drop column clase;

delete from public.ajustes_roles_permisos where recurso = 'facturacion' and accion = 'gestionar';
update public.ajustes_permisos_catalogo set acciones = array['ver','crear','editar']::text[],
  ayuda = 'Preparado para el módulo Facturación, que todavía no está disponible.' where recurso = 'facturacion';

revoke all on function private.ventas_liberar_sobrante(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function public.post_sale(uuid,uuid,text,jsonb,uuid) from public, anon, authenticated, service_role;
revoke all on function public.post_sale_with_payment(uuid,uuid,text,jsonb,uuid,uuid,text,numeric,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.post_sale(uuid,uuid,text,jsonb,uuid) to authenticated;
grant execute on function public.post_sale_with_payment(uuid,uuid,text,jsonb,uuid,uuid,text,numeric,text,uuid) to authenticated;

commit;
