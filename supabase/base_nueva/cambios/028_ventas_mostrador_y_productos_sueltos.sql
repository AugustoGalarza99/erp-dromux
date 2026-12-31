-- 028 · Ventas: vender sin cliente cargado y vender productos sin cargar.
-- Sin cliente: la venta se registra a nombre de quien diga (o «Consumidor final») y se cobra en el momento, en un solo paso.
--   Por dentro usa un único cliente oculto por empresa, para no abrir una excepción en saldos, recibos, facturas y comisiones.
--   Nadie lo ve en la lista de clientes ni puede editarlo, y el dinero de una persona nunca paga la compra de otra.
-- Producto sin cargar: un renglón con nombre, cantidad y precio escritos. No mueve stock ni tiene costo, y requiere un permiso propio.
-- Las ventas, cotizaciones y pedidos que ya existen no cambian, y la versión publicada sigue funcionando igual.
begin;

-- ---------- Permiso nuevo ----------
insert into public.ajustes_permisos_catalogo(recurso, modulo, padre, etiqueta, ayuda, orden, acciones, es_grupo, solo_admin, exigido) values
  ('ventas_productos_sueltos', 'ventas', 'ventas', 'Vender productos sin cargar', 'Escribir un producto que no está cargado y ponerle el precio, al cotizar o vender.', 309, array['ver']::text[], false, false, true);
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
  select r.empresa_id, r.id, 'ventas_productos_sueltos', 'ver' from public.ajustes_roles r where r.codigo = 'administrador' on conflict do nothing;
-- «Ventas» completo queda solo en quien tiene todas sus pantallas (mismo criterio que 021 y 022).
delete from public.ajustes_roles_permisos g where g.recurso = 'ventas' and g.accion = 'ver' and not exists (
  select 1 from public.ajustes_roles_permisos p where p.rol_id = g.rol_id and p.recurso = 'ventas_productos_sueltos' and p.accion = 'ver');

-- ---------- Datos nuevos ----------
alter table public.ventas_clientes add column mostrador boolean not null default false;
create unique index ventas_clientes_mostrador_idx on public.ventas_clientes (empresa_id) where mostrador;
alter table public.ventas
  add column mostrador boolean not null default false,
  add column cliente_documento_tipo text constraint ventas_cliente_documento_tipo_check check (cliente_documento_tipo in ('cuit', 'cuil', 'dni'));

alter table public.ventas_lineas alter column item_id drop not null,
  -- Renglón del pedido que se entregó: un producto sin cargar no se puede ubicar por su código.
  add column pedido_linea smallint,
  add constraint ventas_lineas_suelto_check check (item_id is not null or (item_codigo = '' and deposito_id is null and lote_codigo is null
    and operacion_stock_id is null and costo_unitario_estimado is null and lista_precio_id is null));
alter table public.ventas_presupuestos_lineas alter column item_id drop not null,
  add constraint ventas_presupuestos_lineas_suelto_check check (item_id is not null or (item_codigo = '' and lista_precio_id is null));
alter table public.ventas_pedidos_lineas alter column item_id drop not null,
  add constraint ventas_pedidos_lineas_suelto_check check (item_id is not null or (item_codigo = '' and lista_precio_id is null and cantidad_reservada = 0));
-- En un remito, solo puede faltar el producto si es la entrega de una venta.
alter table public.stock_remitos_lineas alter column item_id drop not null,
  add constraint stock_remitos_lineas_suelto_check check (item_id is not null or (item_codigo = '' and venta_id is not null and operacion_stock_id is null));

-- ---------- El cliente oculto del mostrador ----------
drop policy ventas_clientes_read on public.ventas_clientes;
create policy ventas_clientes_read on public.ventas_clientes
  as permissive for select to authenticated
  using (not mostrador and (select private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes', 'ver'))
    and (vendedor_id is null or vendedor_id = (select auth.uid())
      or (select private.has_permission(ventas_clientes.empresa_id, 'ventas_de_todos', 'ver'))));

create function private.ventas_mostrador_protegido()
returns trigger language plpgsql set search_path to ''
as $function$
begin
  raise exception 'El cliente interno del mostrador no se modifica: cargá una ficha nueva';
end;
$function$;
create trigger ventas_clientes_mostrador before update on public.ventas_clientes
  for each row when (old.mostrador or new.mostrador) execute function private.ventas_mostrador_protegido();

-- Se crea la primera vez que hace falta. Plazo 0: lo que quede sin cobrar vence el mismo día.
create function private.ventas_cliente_mostrador(p_empresa uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid;
begin
  select c.id into v_id from public.ventas_clientes c where c.empresa_id = p_empresa and c.mostrador;
  if v_id is null then
    insert into public.ventas_clientes(empresa_id, nombre, condicion_iva, plazo_dias, mostrador)
      values (p_empresa, 'Consumidor final', 'consumidor_final', 0, true) on conflict (empresa_id) where mostrador do nothing;
    select c.id into v_id from public.ventas_clientes c where c.empresa_id = p_empresa and c.mostrador;
  end if;
  return v_id;
end;
$function$;

-- Nombre y documento de quien compra sin ficha. Los dos son optativos.
create function private.ventas_contacto(p_dato jsonb)
returns jsonb language plpgsql immutable set search_path to ''
as $function$
declare v_nombre text := btrim(coalesce(p_dato ->> 'nombre', '')); v_documento text := btrim(coalesce(p_dato ->> 'documento', ''));
  v_tipo text := nullif(p_dato ->> 'documento_tipo', '');
begin
  if v_nombre = '' then v_nombre := 'Consumidor final'; end if;
  if length(v_nombre) not between 2 and 160 then raise exception 'El nombre va de 2 a 160 letras'; end if;
  if v_documento = '' then return jsonb_build_object('nombre', v_nombre, 'documento_tipo', null, 'documento', ''); end if;
  v_tipo := coalesce(v_tipo, case when length(regexp_replace(v_documento, '[^0-9]', '', 'g')) = 11 then 'cuit' else 'dni' end);
  if v_tipo not in ('cuit', 'cuil', 'dni') then raise exception 'El documento tiene que ser CUIT, CUIL o DNI'; end if;
  return jsonb_build_object('nombre', v_nombre, 'documento_tipo', v_tipo, 'documento', private.documento_normalizado(v_tipo, v_documento));
end;
$function$;

-- ---------- Producto sin cargar ----------
-- Un solo lugar decide quién puede escribirlo y qué datos valen; lo usan la venta, la cotización y el pedido.
create function private.ventas_producto_suelto(p_empresa uuid, p_dato jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_nombre text := btrim(coalesce(p_dato ->> 'descripcion', '')); v_unidad text := btrim(coalesce(p_dato ->> 'unidad', ''));
  v_precio numeric; v_iva numeric;
begin
  if not private.has_permission(p_empresa, 'ventas_productos_sueltos', 'ver') then
    raise exception 'Sin permiso para vender productos sin cargar' using errcode = '42501'; end if;
  if jsonb_typeof(p_dato) is distinct from 'object' or length(v_nombre) not between 3 and 160 then
    raise exception 'Escribí el nombre del producto sin cargar (de 3 a 160 letras)'; end if;
  if length(v_unidad) > 20 then raise exception 'La unidad de % es demasiado larga', v_nombre; end if;
  v_precio := private.leer_numero(p_dato, 'precio', 'el precio de ' || v_nombre);
  if v_precio is null or v_precio <= 0 or v_precio >= 1000000000000 or v_precio <> round(v_precio, 2) then
    raise exception 'Revisá el precio de %', v_nombre; end if;
  v_iva := coalesce(private.leer_numero(p_dato, 'impuesto_porcentaje', 'el IVA de ' || v_nombre),
    (select c.impuesto_porcentaje_predeterminado from public.ventas_precios_config c where c.empresa_id = p_empresa), 21);
  if v_iva not between 0 and 100 or v_iva <> round(v_iva, 2)
    or (private.module_enabled(p_empresa, 'facturacion') and private.facturacion_alicuota(v_iva) is null) then
    raise exception 'Revisá el IVA de %', v_nombre; end if;
  return jsonb_build_object('descripcion', v_nombre, 'unidad', coalesce(nullif(v_unidad, ''), 'un'), 'precio', v_precio, 'impuesto_porcentaje', v_iva);
end;
$function$;

-- ---------- Venta ----------
-- El mismo registro de siempre (precios, permisos, stock y reintentos); ahora también sin cliente y con productos sin cargar.
create function private.ventas_vender(p_company uuid, p_customer uuid, p_contacto jsonb, p_note text, p_lines jsonb, p_request_id uuid, p_mark text, p_cobro text)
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
  v_suelto jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','crear') then
    raise exception 'Sin permiso para registrar ventas' using errcode='42501';
  end if;
  if p_request_id is null or (p_customer is null and p_contacto is null) or p_note is null
    or length(btrim(p_note)) not between 3 and 500
    or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Revisá cliente, observaciones y productos';
  end if;
  -- Serializa reintentos simultáneos con la misma clave de solicitud.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sale:'||p_company::text||':'||p_request_id::text,0));
  v_payload := jsonb_build_object('customer',p_customer,'note',btrim(p_note),'lines',p_lines)
    || case when p_mark is null then '{}'::jsonb else jsonb_build_object('mark',p_mark) end
    || case when p_contacto is null then '{}'::jsonb else jsonb_build_object('contacto',p_contacto) end
    || case when p_cobro is null then '{}'::jsonb else jsonb_build_object('cobro',p_cobro) end;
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
  -- Con Facturación activa cada venta dice si lleva factura. «Facturado» no se elige: lo da la autorización de ARCA.
  if private.module_enabled(p_company,'facturacion') then
    if p_mark is null or p_mark not in ('con_factura','presupuesto') then
      raise exception 'Elegí si la venta lleva factura o es Presupuesto'; end if;
  elsif p_mark is not null then
    raise exception 'La empresa no usa Facturación: la venta no lleva marca'; end if;
  -- El turno de la cuenta va antes que el de stock, igual que en entregas y devoluciones.
  if p_customer is null then
    -- Sin ficha: el cliente interno del mostrador, con el nombre y el documento que se escribieron para esta venta.
    v_customer.id := private.ventas_cliente_mostrador(p_company);
    select * into v_customer from public.ventas_clientes where empresa_id=p_company and id=v_customer.id;
    v_customer.nombre := p_contacto->>'nombre';
    v_customer.identificacion_fiscal := p_contacto->>'documento';
  else
    select * into v_customer from public.ventas_clientes
      where empresa_id=p_company and id=p_customer and activo and not mostrador
        and private.ventas_de_persona_visible(p_company,vendedor_id);
    if not found then raise exception 'Elegí un cliente activo'; end if;
  end if;
  perform private.ventas_tomar_cuenta(p_company,v_customer.id);
  perform 1 from public.ventas_clientes where empresa_id=p_company and id=v_customer.id and activo for share;
  if not found then raise exception 'Elegí un cliente activo'; end if;
  v_sale := gen_random_uuid();
  if v_usa_stock then
    -- El mismo turno que toma cada movimiento de stock, antes de tocar los productos.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  end if;
  -- Orden estable de ítems para reducir conflictos entre ventas concurrentes.
  for v_line in select value from jsonb_array_elements(p_lines) with ordinality as t(value,orden)
      order by value->>'item_id',orden loop
    v_line_no := v_line_no+1;
    v_item_id := (v_line->>'item_id')::uuid;
    v_warehouse := case when v_usa_stock then (v_line->>'warehouse_id')::uuid end;
    v_quantity := (v_line->>'quantity')::numeric;
    v_lot := case when v_usa_stock then nullif(btrim(v_line->>'lot_code'),'') end;
    v_suelto := null;
    if v_line ? 'suelto' then
      if v_item_id is not null then raise exception 'Un renglón es de un producto cargado o de uno sin cargar, no de los dos'; end if;
      v_suelto := private.ventas_producto_suelto(p_company,v_line->'suelto');
      v_warehouse := null; v_lot := null;
    end if;
    if (v_suelto is null and (v_item_id is null or (v_usa_stock and v_warehouse is null))) or v_quantity is null
      or v_quantity <= 0 or v_quantity >= 1000000000000
      or v_quantity <> round(v_quantity,6)
      or length(coalesce(v_lot,'')) > 80 then
      raise exception 'La cantidad, el depósito o el lote son inválidos';
    end if;
    if v_suelto is not null then
      -- Producto sin cargar: precio escrito, sin lista, sin stock y sin costo conocido.
      v_unit_price := (v_suelto->>'precio')::numeric;
      v_line_total := round(v_quantity*v_unit_price,2);
      v_total := v_total+v_line_total;
      if v_total >= 10000000000000000 then raise exception 'El total supera el máximo permitido'; end if;
      v_posted := v_posted || jsonb_build_array(jsonb_build_object('item_code','','item_name',v_suelto->>'descripcion',
        'unit_symbol',v_suelto->>'unidad','warehouse_code','','quantity',v_quantity,'unit_price',v_unit_price,
        'line_total',v_line_total,'list_unit_price',v_unit_price,'discount_percent',0,
        'tax_percent',(v_suelto->>'impuesto_porcentaje')::numeric));
      continue;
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
  if p_mark='presupuesto' and v_conf.marca_requiere_autorizacion and not private.puede_autorizar_ventas(p_company) then
    raise exception 'Vender como Presupuesto necesita autorización'; end if;
  -- Con marca manda la marca; sin marca, suma IVA solo si la empresa lo eligió.
  if (case p_mark when 'con_factura' then private.facturacion_suma_iva(p_company) when 'presupuesto' then false else v_conf.iva_sin_marca end) then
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
    cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,total_impuesto,impuestos_detalle,marca,vence_en,
    mostrador,cliente_documento_tipo)
  values(v_sale,p_company,v_number,p_request_id,v_payload,v_customer.id,
    v_customer.nombre,v_customer.identificacion_fiscal,btrim(p_note),v_total,auth.uid(),v_impuesto,v_impuestos,p_mark,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date+coalesce(v_customer.plazo_dias,v_conf.plazo_dias),
    v_customer.mostrador,case when v_customer.mostrador then p_contacto->>'documento_tipo' end);
  -- Habilita solo los descuentos de esta venta (private.can_post_stock).
  perform pg_catalog.set_config('dromux.venta',v_sale::text,true);
  v_line_no := 0;
  for v_post in select value from jsonb_array_elements(v_posted) loop
    v_line_no := v_line_no+1;
    v_operation := null;
    if v_usa_stock and v_post->>'item_id' is not null then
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

CREATE OR REPLACE FUNCTION public.post_sale(p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_mark text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_customer is null then raise exception 'Revisá cliente, observaciones y productos'; end if;
  return private.ventas_vender(p_company,p_customer,null,p_note,p_lines,p_request_id,p_mark,null);
end;
$function$;

-- Vender y cobrar en un solo paso: si algo falla, no queda ni la venta ni el cobro.
-- p_datos: cliente_id (optativo), contacto {nombre, documento_tipo, documento}, nota, marca, lineas (igual que post_sale), total_esperado
--   y medios (igual que ventas_registrar_recibo). El vuelto lo calcula la pantalla: acá llega lo que queda en la caja.
create function public.ventas_vender_mostrador(p_empresa uuid, p_datos jsonb, p_solicitud uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_cliente uuid; v_medios jsonb; v_cobrado numeric := 0; v_dato jsonb; v_importe numeric; v_venta uuid; v public.ventas%rowtype;
  v_recibo jsonb := '{}'::jsonb; v_nota text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'crear') then
    raise exception 'Sin permiso para registrar ventas' using errcode = '42501'; end if;
  if p_solicitud is null or jsonb_typeof(p_datos) is distinct from 'object' or jsonb_typeof(p_datos -> 'lineas') is distinct from 'array'
    or jsonb_typeof(coalesce(p_datos -> 'medios', '[]')) <> 'array' or jsonb_array_length(coalesce(p_datos -> 'medios', '[]')) > 20 then
    raise exception 'Revisá los productos y los medios de pago (hasta 20)'; end if;
  v_cliente := private.leer_uuid(p_datos, 'cliente_id', 'el cliente');
  v_medios := coalesce(p_datos -> 'medios', '[]');
  if (v_cliente is null or jsonb_array_length(v_medios) > 0) and not (private.has_permission(p_empresa, 'ventas_cobranzas', 'crear')
    and private.has_permission(p_empresa, 'ventas_cobranzas', 'ver')) then
    raise exception 'Necesitás permiso para cobrar: sin cliente cargado, la venta se cobra en el momento' using errcode = '42501'; end if;
  for v_dato in select value from jsonb_array_elements(v_medios) loop
    v_importe := private.leer_numero(v_dato, 'importe', 'el importe del cobro');
    if v_importe is null or v_importe <= 0 then raise exception 'Revisá el importe del cobro'; end if;
    v_cobrado := v_cobrado + v_importe;
  end loop;
  v_nota := btrim(coalesce(p_datos ->> 'nota', ''));
  if v_nota = '' then v_nota := 'Venta de mostrador'; end if;
  -- La huella de todo lo enviado viaja con la venta: el mismo pedido repetido devuelve lo mismo; con otros datos, se rechaza.
  v_venta := private.ventas_vender(p_empresa, v_cliente, case when v_cliente is null then private.ventas_contacto(p_datos -> 'contacto') end,
    v_nota, p_datos -> 'lineas', p_solicitud, nullif(p_datos ->> 'marca', ''), md5(p_datos::text));
  select * into v from public.ventas where empresa_id = p_empresa and id = v_venta;
  if private.leer_numero(p_datos, 'total_esperado', 'el total') is distinct from v.total_a_cobrar then
    raise exception 'El total de la venta es $ %: actualizá la pantalla y revisala', v.total_a_cobrar; end if;
  if v_cliente is null and v_cobrado <> v.total_a_cobrar then
    raise exception 'Sin cliente cargado hay que cobrar el total: $ %', v.total_a_cobrar; end if;
  if v_cobrado > v.total_a_cobrar then raise exception 'El cobro supera el total de la venta ($ %)', v.total_a_cobrar; end if;
  if v_cobrado > 0 then
    v_recibo := public.ventas_registrar_recibo(p_empresa, jsonb_build_object('cliente_id', v.cliente_id, 'nota', 'Cobro al registrar la venta',
      'medios', v_medios, 'aplicaciones', jsonb_build_array(jsonb_build_object('venta_id', v_venta, 'importe', v_cobrado)), 'a_favor', 0),
      md5(p_solicitud::text || ':cobro')::uuid);
  end if;
  return jsonb_build_object('venta_id', v_venta, 'numero', v.numero, 'total', v.total_a_cobrar,
    'recibo_id', v_recibo -> 'recibo_id', 'recibo_numero', v_recibo -> 'numero');
end;
$function$;

-- ---------- Cotización ----------
CREATE OR REPLACE FUNCTION public.create_quote(p_company uuid, p_customer uuid, p_name text, p_tax_id text, p_email text, p_phone text, p_address text, p_valid_until date, p_note text, p_show_tax boolean, p_lines jsonb, p_request_id uuid, p_tax_included boolean DEFAULT false, p_list uuid DEFAULT NULL::uuid)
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
  v_label text; v_item_id uuid; v_foreign boolean := false; v_usual numeric; v_suelto jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','crear')
     or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Necesitás permiso para crear cotizaciones' using errcode = '42501';
  end if;
  if p_request_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Revisá los productos de la cotización (entre 1 y 200)';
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
    || case when coalesce(p_tax_included, false) then jsonb_build_object('tax_included', true) else '{}'::jsonb end
    || case when p_list is not null then jsonb_build_object('list', p_list) else '{}'::jsonb end;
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
    where empresa_id = p_company and id = p_customer and activo and not mostrador
      and private.ventas_de_persona_visible(p_company, vendedor_id) for share;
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

  if p_list is not null then
    if not private.lista_vigente(p_company, p_list) then raise exception 'Esa lista de precios no existe o no está vigente'; end if;
    v_foreign := not exists (select 1 from private.ventas_listas_permitidas(p_company, p_customer) l where l.lista_id = p_list);
  end if;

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
    if v_line ? 'suelto' then
      if v_line ->> 'item_id' is not null then raise exception 'La línea % es de un producto cargado o de uno sin cargar, no de los dos', v_n; end if;
      v_suelto := private.ventas_producto_suelto(p_company, v_line -> 'suelto');
      v_unit := (v_suelto ->> 'precio')::numeric; v_total := round(v_qty * v_unit, 2); v_net := v_net + v_total;
      if v_net >= 10000000000000000 then raise exception 'El total supera el máximo permitido'; end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('item_code', '', 'item_name', v_suelto ->> 'descripcion',
        'unit_symbol', v_suelto ->> 'unidad', 'quantity', v_qty, 'list_unit_price', v_unit, 'discount_percent', 0, 'unit_price', v_unit,
        'line_total', v_total, 'tax_percent', (v_suelto ->> 'impuesto_porcentaje')::numeric));
      continue;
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
    select * into v_res from private.sale_resolve_price(p_company, p_customer, v_item.id, p_list);
    if v_res.source = 'fuera_de_lista' then
      raise exception '% no está en la lista elegida y la empresa no permite agregarlo', v_item.nombre;
    end if;
    if v_res.price is null or v_res.price <= 0 then raise exception 'Definí el precio de venta de %', v_item.nombre; end if;

    if (v_foreign or v_res.outside_list) and not private.puede_autorizar_ventas(p_company) then
      v_usual := private.precio_habitual(p_company, p_customer, v_item.id);
      if v_usual is null or v_res.price < v_usual then
        raise exception 'Cotizar % a ese precio necesita autorización: es más barato que en las listas del cliente', v_item.nombre;
      end if;
    end if;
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
      if not private.puede_autorizar_ventas(p_company) then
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

-- ---------- Cobros y devoluciones de dinero ----------
CREATE OR REPLACE FUNCTION private.ventas_guardar_recibo(p_empresa uuid, p_cliente uuid, p_pedido uuid, p_fecha date, p_nota text, p_medios jsonb, p_aplicaciones jsonb, p_solicitud uuid, p_envio jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_recibo uuid := gen_random_uuid(); v_numero bigint; v_total numeric; v_dato jsonb; v_cobro uuid; v_venta uuid; v_medio text; v_mostrador boolean;
begin
  perform private.ventas_tomar_cuenta(p_empresa, p_cliente);
  select sum((m ->> 'importe')::numeric) into v_total from jsonb_array_elements(p_medios) m;
  if jsonb_array_length(p_medios) = 1 and jsonb_array_length(p_aplicaciones) = 1 and (p_aplicaciones -> 0 ->> 'importe')::numeric = v_total then
    v_venta := (p_aplicaciones -> 0 ->> 'venta_id')::uuid; end if;
  select c.mostrador into v_mostrador from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente;
  -- El mostrador junta a muchas personas: cada recibo paga una sola venta y no deja saldo que otra pueda usar.
  if v_mostrador and (p_pedido is not null or jsonb_array_length(p_aplicaciones) <> 1 or (p_aplicaciones -> 0 ->> 'importe')::numeric <> v_total) then
    raise exception 'Sin cliente cargado se cobra de a una venta y sin dejar saldo a favor'; end if;
  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'recibo') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'recibo' returning proximo_numero - 1 into v_numero;
  insert into public.ventas_recibos(id, empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, pedido_id, fecha, importe, nota, autor_id, autor_nombre)
  select v_recibo, p_empresa, v_numero, p_solicitud, p_envio, c.id, coalesce(s.cliente_nombre, c.nombre),
    coalesce(s.cliente_identificacion_fiscal, c.identificacion_fiscal), p_pedido, p_fecha, v_total,
    p_nota, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid())
  from public.ventas_clientes c
  left join public.ventas s on c.mostrador and s.empresa_id = c.empresa_id and s.id = (p_aplicaciones -> 0 ->> 'venta_id')::uuid
  where c.empresa_id = p_empresa and c.id = p_cliente;
  for v_dato in select value from jsonb_array_elements(p_medios) loop
    v_cobro := gen_random_uuid(); v_medio := v_dato ->> 'medio_pago';
    insert into public.ventas_cobros(id, empresa_id, recibo_id, venta_id, solicitud_id, importe, medio_pago, fecha_pago, referencia, nota, proveedor_id, autor_id)
    values (v_cobro, p_empresa, v_recibo, v_venta, coalesce((v_dato ->> 'solicitud_id')::uuid, gen_random_uuid()), (v_dato ->> 'importe')::numeric,
      v_medio, p_fecha, coalesce(v_dato ->> 'referencia', ''), p_nota, (v_dato ->> 'proveedor_id')::uuid, auth.uid());
    if v_medio = 'cheque' then
      begin
        insert into public.finanzas_cheques(empresa_id, cobro_id, electronico, banco, numero, librador, librador_identificacion, fecha_emision, fecha_cobro, importe)
        values (p_empresa, v_cobro, coalesce((v_dato -> 'cheque' ->> 'electronico')::boolean, false), coalesce(v_dato -> 'cheque' ->> 'banco', ''),
          coalesce(v_dato -> 'cheque' ->> 'numero', left(v_dato ->> 'referencia', 40), ''), coalesce(v_dato -> 'cheque' ->> 'librador', ''),
          coalesce(v_dato -> 'cheque' ->> 'librador_identificacion', ''), (v_dato -> 'cheque' ->> 'fecha_emision')::date,
          (v_dato -> 'cheque' ->> 'fecha_cobro')::date, (v_dato ->> 'importe')::numeric);
      exception when unique_violation then
        raise exception 'El cheque Nº % de % ya está cargado en otro recibo', v_dato -> 'cheque' ->> 'numero', v_dato -> 'cheque' ->> 'banco';
      end;
    end if;
    if v_dato ->> 'cuenta_id' is not null then
      insert into public.finanzas_cobros_cuentas(empresa_id, cobro_id, cuenta_id, autor_id)
        values (p_empresa, v_cobro, (v_dato ->> 'cuenta_id')::uuid, auth.uid());
    end if;
  end loop;
  insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id)
    select p_empresa, v_recibo, (x ->> 'venta_id')::uuid, (x ->> 'importe')::numeric, 'cobro', auth.uid() from jsonb_array_elements(p_aplicaciones) x;
  return v_recibo;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_aplicar_a_favor(p_empresa uuid, p_cliente uuid, p_aplicaciones jsonb, p_solicitud uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_dato jsonb; v_venta uuid; v_importe numeric; v_pendiente numeric; v_numero bigint;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'crear')
    or not private.ventas_cuenta_completa(p_empresa, p_cliente) then
    raise exception 'Sin permiso para usar el saldo a favor' using errcode = '42501'; end if;
  if exists (select 1 from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente and c.mostrador) then
    raise exception 'Sin cliente cargado no hay saldo a favor: devolvé el dinero de esa venta'; end if;
  if p_solicitud is null or jsonb_typeof(p_aplicaciones) is distinct from 'array' or jsonb_array_length(p_aplicaciones) not between 1 and 200 then
    raise exception 'Elegí qué ventas se pagan con el saldo a favor'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, p_cliente);
  if exists (select 1 from public.ventas_aplicaciones where empresa_id = p_empresa and solicitud_id = p_solicitud) then
    if exists (select 1 from public.ventas_aplicaciones where empresa_id = p_empresa and solicitud_id = p_solicitud and autor_id <> auth.uid())
      or (select jsonb_object_agg(a.venta_id, trim_scale(a.importe)) from (select venta_id, sum(importe) as importe from public.ventas_aplicaciones
          where empresa_id = p_empresa and solicitud_id = p_solicitud group by venta_id) a)
        is distinct from (select jsonb_object_agg(x ->> 'venta_id', trim_scale((x ->> 'importe')::numeric)) from jsonb_array_elements(p_aplicaciones) x) then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return;
  end if;
  for v_dato in select value from jsonb_array_elements(p_aplicaciones) loop
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá las ventas que se pagan'; end if;
    v_venta := private.leer_uuid(v_dato, 'venta_id', 'la venta');
    v_importe := private.leer_numero(v_dato, 'importe', 'el importe de cada venta');
    if v_importe is null or v_importe <= 0 or v_importe <> round(v_importe, 2) then raise exception 'Revisá el importe de cada venta'; end if;
    select v.numero into v_numero from public.ventas v where v.empresa_id = p_empresa and v.id = v_venta and v.cliente_id = p_cliente;
    if not found then raise exception 'Hay una venta que no es de este cliente'; end if;
    v_pendiente := private.ventas_pendiente(p_empresa, v_venta);
    if v_importe > v_pendiente then raise exception 'De la venta Nº % quedan $ % por cobrar', v_numero, v_pendiente; end if;
    if private.ventas_usar_disponible(p_empresa, p_cliente, v_venta, v_importe, 'a_favor', null, p_solicitud) < v_importe then
      raise exception 'El saldo a favor no alcanza'; end if;
  end loop;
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
  -- Pagado incluye lo que una devolución dejó a favor, hasta que se devuelve o se usa en otra venta.
  return query
  select s.a_cobrar,s.aplicado+l.liberado,l.devuelto,greatest(0,least(l.liberado-l.devuelto,l.libre))
  -- Solo esta venta: el mostrador puede tener miles y no hace falta recorrerlas.
  from (select v.id venta_id,v.cliente_id,v.autor_id,
      v.total_a_cobrar-coalesce((select sum(j.credito_a_cobrar) from public.ventas_ajustes j where j.empresa_id=v.empresa_id and j.venta_id=v.id),0) a_cobrar,
      coalesce((select sum(x.importe) from public.ventas_aplicaciones x where x.empresa_id=v.empresa_id and x.venta_id=v.id),0) aplicado,
      exists(select 1 from public.ventas_aplicaciones x where x.empresa_id=v.empresa_id and x.venta_id=v.id and x.origen='devolucion') con_devolucion
    from public.ventas v where v.empresa_id=p_company and v.id=p_sale) s
  cross join lateral (select
    coalesce((select -sum(a.importe) from public.ventas_aplicaciones a
      join public.ventas_recibos r on r.empresa_id=a.empresa_id and r.id=a.recibo_id and r.anulado_en is null
      where a.empresa_id=p_company and a.venta_id=p_sale and a.origen='devolucion'),0) liberado,
    coalesce((select sum(f.importe) from public.ventas_reintegros f where f.empresa_id=p_company and f.venta_id=p_sale),0) devuelto,
    case when not s.con_devolucion then 0 else coalesce((select sum(d.disponible) from private.ventas_recibos_disponibles(p_company,s.cliente_id) d where not d.reservado
      and exists(select 1 from public.ventas_aplicaciones a where a.empresa_id=p_company and a.recibo_id=d.recibo_id
        and a.venta_id=p_sale and a.origen='devolucion')),0) end libre) l
  where s.venta_id=p_sale and (v_autor is null or s.autor_id=v_autor);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_devolver_dinero(p_empresa uuid, p_cliente uuid, p_datos jsonb, p_solicitud uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_previo public.ventas_reintegros%rowtype; v_importe numeric := private.leer_numero(p_datos, 'importe', 'el importe');
  v_cuenta uuid := private.leer_uuid(p_datos, 'cuenta_id', 'la cuenta'); v_medio text := p_datos ->> 'medio_pago';
  v_motivo text := btrim(coalesce(p_datos ->> 'motivo', '')); v_finanzas boolean := private.module_enabled(p_empresa, 'finanzas');
  v_venta uuid := private.leer_uuid(p_datos, 'venta_id', 'la venta'); v_autor uuid := private.autor_de_ventas_visible(p_empresa); v_hay numeric;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'gestionar')
    or (v_venta is null and not private.ventas_cuenta_completa(p_empresa, p_cliente))
    or (v_finanzas and not (private.has_permission(p_empresa, 'finanzas', 'crear') and private.has_permission(p_empresa, 'finanzas', 'ver'))) then
    raise exception 'Sin permiso para registrar devoluciones de dinero' using errcode = '42501'; end if;
  if p_solicitud is null or v_importe is null or v_importe <= 0 or v_importe <> round(v_importe, 2)
    or length(v_motivo) not between 5 and 240 or v_medio is null or v_medio not in ('efectivo', 'transferencia', 'otro') then
    raise exception 'Indicá importe, medio y motivo de la devolución'; end if;
  if v_finanzas is distinct from (v_cuenta is not null) then
    raise exception 'Elegí de qué cuenta sale el dinero'; end if;
  if v_cuenta is not null and not exists (select 1 from public.finanzas_cuentas a where a.empresa_id = p_empresa and a.id = v_cuenta and a.activo
      and (v_medio <> 'efectivo' or a.tipo = 'caja')) then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if not exists (select 1 from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente) then raise exception 'Cliente inexistente'; end if;
  -- El dinero de una venta sin cliente cargado es de esa persona: siempre se devuelve por venta.
  if v_venta is null and exists (select 1 from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente and mostrador) then
    raise exception 'Elegí de qué venta es la devolución'; end if;
  if v_venta is not null and not exists (select 1 from public.ventas v where v.empresa_id = p_empresa and v.id = v_venta and v.cliente_id = p_cliente
    and (v_autor is null or v.autor_id = v_autor)) then raise exception 'Venta inexistente'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, p_cliente);
  select * into v_previo from public.ventas_reintegros where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.cliente_id <> p_cliente or v_previo.venta_id is distinct from v_venta or v_previo.importe <> v_importe
      or v_previo.cuenta_id is distinct from v_cuenta or v_previo.medio_pago is distinct from v_medio or v_previo.motivo <> v_motivo then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_previo.id;
  end if;
  if v_venta is not null then
    select b.credit_due into v_hay from public.sale_credit_balance(p_empresa, v_venta) b;
    if v_hay is null or v_importe > v_hay then raise exception 'La devolución supera lo que quedó a favor de esa venta'; end if;
  end if;
  return private.ventas_guardar_reintegro(p_empresa, p_cliente, v_venta, v_cuenta, v_medio, v_importe, v_motivo, p_solicitud);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_cuenta_cliente(p_empresa uuid, p_cliente uuid, p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date, p_pagina integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cliente public.ventas_clientes%rowtype; v_completa boolean; v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * 50; v_conf record; v jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'ver') then
    raise exception 'Sin permiso para consultar saldos' using errcode = '42501'; end if;
  select * into v_cliente from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente
    and private.ventas_de_persona_visible(p_empresa, c.vendedor_id);
  if not found then raise exception 'Cliente inexistente'; end if;
  v_completa := private.ventas_cuenta_completa(p_empresa, p_cliente);
  select * into v_conf from private.ventas_configuracion(p_empresa);
  with saldos as materialized (
    select s.*, s.vence_en < v_hoy as vencida from private.ventas_saldos(p_empresa, p_cliente) s where s.pendiente > 0 and (v_completa or s.autor_id = auth.uid()))
  select jsonb_build_object('completa', v_completa, 'pendiente', coalesce(sum(s.pendiente), 0), 'vencido', coalesce(sum(s.pendiente) filter (where s.vencida), 0),
      'ventas_pendientes', count(*), 'pendientes', coalesce((select jsonb_agg(jsonb_build_object('venta_id', x.venta_id, 'numero', x.numero, 'cliente_nombre', x.cliente_nombre, 'pedido_id', x.pedido_id,
        'marca', x.marca, 'creado_en', x.creado_en, 'vence_en', x.vence_en, 'vencida', x.vencida, 'a_cobrar', x.a_cobrar, 'pagado', x.aplicado,
        'pendiente', x.pendiente) order by x.vence_en, x.numero) from (select * from saldos order by vence_en, numero limit 200) x), '[]'))
    into v from saldos s;
  v := v || jsonb_build_object('cliente', jsonb_build_object('id', v_cliente.id, 'mostrador', v_cliente.mostrador, 'nombre', v_cliente.nombre, 'identificacion', v_cliente.identificacion_fiscal,
    'direccion', v_cliente.direccion, 'telefono', v_cliente.telefono, 'email', v_cliente.email, 'plazo_dias', coalesce(v_cliente.plazo_dias, v_conf.plazo_dias)));
  -- Con vista parcial no hay saldo: mostrarlo dejaría ver ventas y cobros de otros vendedores.
  if not v_completa then return v; end if;
  v := v || (select jsonb_build_object('a_favor', coalesce(sum(d.disponible), 0), 'senas', coalesce(sum(d.disponible) filter (where d.reservado), 0),
      'recibos_a_favor', coalesce(jsonb_agg(jsonb_build_object('recibo_id', d.recibo_id, 'numero', d.numero, 'fecha', d.fecha, 'pedido_id', d.pedido_id,
        'disponible', d.disponible, 'reservado', d.reservado) order by d.fecha, d.numero), '[]'))
    from private.ventas_recibos_disponibles(p_empresa, p_cliente) d);
  v := v || jsonb_build_object('saldo', (v ->> 'pendiente')::numeric - (v ->> 'a_favor')::numeric,
    'pedidos', (select coalesce(jsonb_agg(jsonb_build_object('pedido_id', p.id, 'numero', p.numero, 'estado', p.estado, 'marca', p.marca, 'total_a_cobrar', p.total_a_cobrar,
        'anticipo_porcentaje', p.anticipo_porcentaje, 'anticipo_importe', round(p.total_a_cobrar * p.anticipo_porcentaje / 100, 2),
        'sena_recibida', (select coalesce(sum(r.importe), 0) - coalesce(sum((select sum(a.importe) from public.ventas_aplicaciones a
            where a.empresa_id = r.empresa_id and a.recibo_id = r.id and a.origen = 'cobro')), 0) from public.ventas_recibos r
          where r.empresa_id = p.empresa_id and r.pedido_id = p.id and r.anulado_en is null)) order by p.numero), '[]')
      from (select * from public.ventas_pedidos q where q.empresa_id = p_empresa and q.cliente_id = p_cliente and q.estado in ('por_autorizar', 'confirmado')
        order by q.numero limit 100) p),
    -- Cómo viene pagando: ventas del último año ya cobradas por completo.
    'pagos', (select jsonb_build_object('ventas', count(*), 'en_termino', count(*) filter (where u.ultimo <= s.vence_en),
        'dias_atraso_promedio', coalesce(round(avg(greatest(0, u.ultimo - s.vence_en)), 0), 0))
      from private.ventas_saldos(p_empresa, p_cliente) s cross join lateral (select max(r.fecha) as ultimo from public.ventas_aplicaciones a
        join public.ventas_recibos r on r.empresa_id = a.empresa_id and r.id = a.recibo_id and r.anulado_en is null
        where a.empresa_id = p_empresa and a.venta_id = s.venta_id and a.importe > 0) u
      where s.pendiente = 0 and s.aplicado > 0 and s.creado_en > now() - interval '365 days'));
  if private.has_permission(p_empresa, 'ventas_autorizaciones', 'ver') then
    v := v || jsonb_build_object('limite', v_cliente.limite_credito); end if;
  return v || (
    with todos as materialized (
      select m.*, sum(m.debe - m.haber) over (order by m.fecha, m.orden, m.documento_id rows unbounded preceding) as saldo,
        row_number() over (order by m.fecha, m.orden, m.documento_id) as n from private.ventas_movimientos_cuenta(p_empresa, p_cliente) m
    ), rango as (select * from todos where (p_desde is null or fecha >= p_desde) and (p_hasta is null or fecha <= p_hasta))
    select jsonb_build_object('total_movimientos', (select count(*) from rango),
      'saldo_anterior', coalesce((select sum(debe - haber) from todos where fecha < p_desde), 0),
      'movimientos', (select coalesce(jsonb_agg(jsonb_build_object('fecha', x.fecha, 'tipo', x.tipo, 'documento_id', x.documento_id, 'numero', x.numero,
          'detalle', x.detalle, 'marca', x.marca, 'vence_en', x.vence_en, 'debe', x.debe, 'haber', x.haber, 'saldo', x.saldo) order by x.n desc), '[]')
        from (select * from rango order by n desc limit 50 offset v_salto) x)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_pagina_deudores(p_empresa uuid, p_busqueda text DEFAULT ''::text, p_filtro text DEFAULT 'todos'::text, p_marca text DEFAULT NULL::text, p_vendedor uuid DEFAULT NULL::uuid, p_pagina integer DEFAULT 0, p_tamano integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_todos boolean := private.has_permission(p_empresa, 'ventas_de_todos', 'ver'); v_yo uuid := auth.uid();
begin
  if v_yo is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'ver') then
    raise exception 'Sin permiso para ver cobros a clientes' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('todos', 'vencidos', 'por_vencer', 'a_favor') or length(v_texto) > 100
    or p_marca not in ('con_factura', 'presupuesto', 'sin_marca') then raise exception 'Filtro inválido'; end if;
  return (
    with ventas_visibles as materialized (
      select s.*, s.pendiente > 0 and s.vence_en < v_hoy as vencida from private.ventas_saldos(p_empresa) s
      join public.ventas_clientes c on c.empresa_id = p_empresa and c.id = s.cliente_id
      where s.pendiente > 0 and (v_todos or s.autor_id = v_yo or c.vendedor_id = v_yo)
        and (p_marca is null or coalesce(s.marca, 'sin_marca') = p_marca) and (p_vendedor is null or s.autor_id = p_vendedor)
    ), favor as (
      -- El saldo a favor es del cliente, no de una marca ni de un vendedor: con esos filtros no se muestra.
      select d.cliente_id, sum(d.disponible) as a_favor, sum(d.disponible) filter (where d.reservado) as senas
      from private.ventas_recibos_disponibles(p_empresa) d join public.ventas_clientes c on c.empresa_id = p_empresa and c.id = d.cliente_id
      where p_marca is null and p_vendedor is null and (v_todos or c.vendedor_id = v_yo) group by d.cliente_id
    ), deudas as (
      select cliente_id, sum(pendiente) as pendiente, coalesce(sum(pendiente) filter (where vencida), 0) as vencido, count(*) as ventas,
        min(vence_en) as vence_primero from ventas_visibles group by cliente_id
    ), filas as (
      select c.id, c.nombre, c.mostrador, c.identificacion_fiscal, c.telefono, c.vendedor_id, coalesce(d.pendiente, 0) as pendiente, coalesce(d.vencido, 0) as vencido,
        coalesce(d.ventas, 0) as ventas, d.vence_primero, coalesce(f.a_favor, 0) as a_favor, coalesce(f.senas, 0) as senas
      from public.ventas_clientes c left join deudas d on d.cliente_id = c.id left join favor f on f.cliente_id = c.id
      where c.empresa_id = p_empresa and (d.cliente_id is not null or f.cliente_id is not null)
        and (v_texto = '' or position(v_texto in lower(c.nombre)) > 0 or position(v_texto in lower(c.identificacion_fiscal)) > 0
          or exists (select 1 from ventas_visibles s where s.cliente_id = c.id and (s.numero::text = v_texto
            or (c.mostrador and position(v_texto in lower(s.cliente_nombre)) > 0))))
        and case p_filtro when 'vencidos' then coalesce(d.vencido, 0) > 0 when 'por_vencer' then coalesce(d.pendiente, 0) > coalesce(d.vencido, 0)
          when 'a_favor' then coalesce(f.a_favor, 0) > 0 else true end
    )
    select jsonb_build_object('total_filas', (select count(*) from filas),
      'resumen', (select jsonb_build_object('pendiente', coalesce(sum(pendiente), 0), 'vencido', coalesce(sum(vencido), 0),
        'a_favor', coalesce(sum(a_favor), 0), 'senas', coalesce(sum(senas), 0)) from filas),
      'por_marca', (select coalesce(jsonb_agg(jsonb_build_object('marca', m.marca, 'pendiente', m.pendiente) order by m.marca), '[]')
        from (select coalesce(s.marca, 'sin_marca') as marca, sum(s.pendiente) as pendiente from ventas_visibles s
          where s.cliente_id in (select id from filas) group by 1) m),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', x.id, 'nombre', x.nombre, 'mostrador', x.mostrador, 'identificacion', x.identificacion_fiscal,
          'telefono', x.telefono, 'vendedor_id', x.vendedor_id, 'saldo', x.pendiente - x.a_favor, 'pendiente', x.pendiente, 'vencido', x.vencido,
          'a_favor', x.a_favor, 'senas', x.senas, 'ventas', x.ventas, 'vence_primero', x.vence_primero,
          'dias_vencido', greatest(0, v_hoy - x.vence_primero)) order by x.n), '[]')
        from (select f.*, row_number() over (order by f.vencido > 0 desc, f.pendiente > 0 desc, f.vence_primero nulls last, f.nombre, f.id) as n
          from filas f order by n limit v_tamano offset v_salto) x)));
end;
$function$;

-- ---------- Pedidos, entregas y devoluciones con productos sin cargar ----------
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
  v_suelto jsonb; v_sueltas smallint[] := '{}';
begin
  if jsonb_typeof(p_datos) is distinct from 'object' or jsonb_typeof(p_datos -> 'lineas') is distinct from 'array'
    or jsonb_array_length(p_datos -> 'lineas') not between 1 and 200 then
    raise exception 'Revisá los productos del pedido (entre 1 y 200)'; end if;
  if length(btrim(coalesce(p_datos ->> 'nota', ''))) > 1000 then raise exception 'Las observaciones son demasiado largas'; end if;
  if length(btrim(coalesce(p_datos ->> 'direccion_entrega', ''))) > 300 then raise exception 'La dirección de entrega es demasiado larga'; end if;
  select * into v_cliente from public.ventas_clientes c
    where c.empresa_id = p_empresa and c.id = private.leer_uuid(p_datos, 'cliente_id', 'el cliente') and c.activo and not c.mostrador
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
    -- Producto sin cargar: escrito acá, o traído de su renglón de la cotización.
    if v_dato ? 'suelto' or v_dato ? 'presupuesto_linea' then
      if v_dato ->> 'item_id' is not null then raise exception 'El renglón % es de un producto cargado o de uno sin cargar, no de los dos', v_n; end if;
      v_cant := private.leer_numero(v_dato, 'cantidad', 'la cantidad del renglón ' || v_n);
      if v_cant is null or v_cant <= 0 or v_cant >= 1000000000000 or v_cant <> round(v_cant, 6) then
        raise exception 'Revisá la cantidad del renglón %', v_n; end if;
      v_cot_linea := null;
      if v_dato ? 'presupuesto_linea' then
        if coalesce(v_dato ->> 'presupuesto_linea', '') !~ '^[0-9]{1,3}$' then raise exception 'Revisá el renglón %', v_n; end if;
        select * into v_cot_linea from public.ventas_presupuestos_lineas where empresa_id = p_empresa and presupuesto_id = v_cot_id
          and linea = (v_dato ->> 'presupuesto_linea')::smallint and item_id is null;
        if not found then raise exception 'El renglón % no está en la cotización', v_n; end if;
        if v_cot_linea.linea = any (v_sueltas) then raise exception '% está repetido', v_cot_linea.item_nombre; end if;
        v_sueltas := v_sueltas || v_cot_linea.linea;
      end if;
      if v_cot_linea.linea is not null and v_respeta then
        -- Lo cotizado se respeta tal cual: quien lo cotizó ya tenía permiso para ponerle precio.
        if v_cant > v_cot_linea.cantidad then
          raise exception 'La cantidad de % supera la cotizada: hacé otra cotización o actualizá los precios', v_cot_linea.item_nombre; end if;
        v_suelto := jsonb_build_object('descripcion', v_cot_linea.item_nombre, 'unidad', v_cot_linea.unidad_simbolo,
          'precio', v_cot_linea.precio_unitario, 'impuesto_porcentaje', v_cot_linea.impuesto_porcentaje);
      elsif not v_dato ? 'suelto' then
        raise exception 'Escribí de nuevo el precio de %: el de la cotización ya no vale', v_cot_linea.item_nombre;
      else
        v_suelto := private.ventas_producto_suelto(p_empresa, v_dato -> 'suelto');
      end if;
      v_unit := (v_suelto ->> 'precio')::numeric;
      v_esperado := private.leer_numero(v_dato, 'precio_esperado', 'el precio de ' || (v_suelto ->> 'descripcion'));
      if v_esperado is not null and v_esperado <> v_unit then
        raise exception 'El precio de % cambió: actualizá la pantalla y revisá el pedido', v_suelto ->> 'descripcion'; end if;
      v_total := round(v_cant * v_unit, 2);
      v_neto := v_neto + v_total;
      if v_neto >= 1000000000000000 then raise exception 'El total supera el máximo permitido'; end if;
      v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('linea', v_n, 'item_id', null, 'item_codigo', '',
        'item_nombre', v_suelto ->> 'descripcion', 'unidad_simbolo', v_suelto ->> 'unidad', 'cantidad', v_cant, 'lista_precio_id', null,
        'fuera_de_lista', false, 'precio_unitario_lista', v_unit, 'descuento_porcentaje', 0, 'descuento_motivo', null,
        'precio_unitario', v_unit, 'total_linea', v_total, 'impuesto_porcentaje', (v_suelto ->> 'impuesto_porcentaje')::numeric,
        'precio_habitual', null, 'requiere_autorizacion', false, 'con_precio_esperado', true));
      continue;
    end if;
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
  v_suma_iva := case v_marca when 'con_factura' then private.facturacion_suma_iva(p_empresa) when 'presupuesto' then false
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

CREATE OR REPLACE FUNCTION public.ventas_revisar_pedido(p_empresa uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; v_stock boolean := private.module_enabled(p_empresa, 'stock');
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'crear')
    or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin permiso para cargar pedidos' using errcode = '42501'; end if;
  v := private.ventas_calcular_pedido(p_empresa, p_datos);
  return v || jsonb_build_object(
    'requiere_autorizacion', jsonb_array_length(v -> 'motivos') > 0,
    'puede_autorizar', private.puede_autorizar_ventas(p_empresa),
    'lineas', (select jsonb_agg((x.value - 'con_precio_esperado') || jsonb_build_object('falta', case
        when not v_stock or i.id is null or i.stock_infinito then 0
        else greatest(0, (x.value ->> 'cantidad')::numeric - greatest(0, private.stock_utilizable(p_empresa, i.id)
          - private.produccion_reservado(p_empresa, i.id) - private.ventas_reservado(p_empresa, i.id))) end) order by x.n)
      from jsonb_array_elements(v -> 'lineas') with ordinality x(value, n)
      left join public.stock_items i on i.empresa_id = p_empresa and i.id = (x.value ->> 'item_id')::uuid));
end;
$function$;

CREATE OR REPLACE FUNCTION private.ventas_faltantes(p_empresa uuid, p_pedido uuid)
 RETURNS TABLE(linea smallint, falta numeric, en_fabricacion numeric, tiene_formula boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.linea,
    case when l.cantidad_pendiente = 0 or l.item_id is null or i.stock_infinito or not private.module_enabled(p_empresa, 'stock') then 0::numeric
      when private.ventas_reserva_activa(p_empresa) then l.cantidad_pendiente - l.cantidad_reservada
      else greatest(0, l.cantidad_pendiente - greatest(0, private.stock_utilizable(p_empresa, l.item_id)
        - private.produccion_reservado(p_empresa, l.item_id))) end,
    coalesce((select sum(o.cantidad_esperada) from public.ventas_pedidos_fabricaciones f
      join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id and o.estado in ('pendiente', 'en_proceso')
      where f.empresa_id = l.empresa_id and f.pedido_id = l.pedido_id and f.linea = l.linea), 0),
    exists (select 1 from public.produccion_formulas r where r.empresa_id = l.empresa_id and r.producto_id = l.item_id and not r.archivado)
  from public.ventas_pedidos_lineas l
  left join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
  where l.empresa_id = p_empresa and l.pedido_id = p_pedido
$function$;

CREATE OR REPLACE FUNCTION public.ventas_fabricar_faltante(p_empresa uuid, p_pedido uuid, p_lineas jsonb, p_deposito uuid, p_fecha date, p_solicitud uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype; v_previas jsonb; v_ordenes jsonb := '[]'::jsonb; v_linea record; v_cant numeric; v_orden uuid;
  v_hechas integer := 0; v_item uuid;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver')
    or not private.has_permission(p_empresa, 'produccion_ordenes', 'crear') then
    raise exception 'Necesitás permiso para crear órdenes de fabricación' using errcode = '42501'; end if;
  if p_solicitud is null or p_deposito is null or (p_lineas is not null and (jsonb_typeof(p_lineas) <> 'array'
    or jsonb_array_length(p_lineas) not between 1 and 200)) then raise exception 'Revisá el depósito y los productos a fabricar'; end if;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id) for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  select jsonb_agg(jsonb_build_object('linea', f.linea, 'orden_id', f.orden_id, 'numero', o.numero) order by f.linea) into v_previas
    from public.ventas_pedidos_fabricaciones f join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id
    where f.empresa_id = p_empresa and f.pedido_id = p_pedido and f.solicitud_id = p_solicitud;
  if v_previas is not null then return v_previas; end if;
  if v.estado <> 'confirmado' then raise exception 'Solo se fabrica para pedidos confirmados'; end if;
  if p_lineas is not null and exists (select 1 from jsonb_array_elements(p_lineas) x
    where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'linea', '') !~ '^[0-9]{1,3}$'
      or not exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p_empresa and l.pedido_id = p_pedido
        and l.linea = (x ->> 'linea')::smallint)
    ) then raise exception 'Hay un producto que no es de este pedido'; end if;
  if (select count(*) <> count(distinct (x ->> 'linea')::smallint) from jsonb_array_elements(coalesce(p_lineas, '[]')) x) then
    raise exception 'Hay un producto repetido'; end if;
  -- Pudo vencer un lote apartado o haberse contratado Stock después: se vuelve a repartir antes de mirar qué falta.
  if private.ventas_reserva_activa(p_empresa) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
    for v_item in select l.item_id from public.ventas_pedidos_lineas l
      where l.empresa_id = p_empresa and l.pedido_id = p_pedido order by 1 loop
      perform private.rebalance_production_reservations_item(p_empresa, v_item);
    end loop;
  end if;
  for v_linea in
    select l.linea, l.item_id, l.item_nombre, greatest(0, f.falta - f.en_fabricacion) as falta, f.tiene_formula, x.dato,
      case when i.usa_rendimiento then i.factor_rendimiento else 1 end as rendimiento
    from private.ventas_faltantes(p_empresa, p_pedido) f
    join public.ventas_pedidos_lineas l on l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.linea = f.linea
    left join public.stock_items i on i.empresa_id = p_empresa and i.id = l.item_id
    left join lateral (select e.value as dato from jsonb_array_elements(coalesce(p_lineas, '[]')) e
      where (e.value ->> 'linea')::smallint = l.linea) x on true
    where case when p_lineas is null then f.tiene_formula and f.falta > f.en_fabricacion else x.dato is not null end
    order by l.linea
  loop
    if not v_linea.tiene_formula then raise exception '% no tiene fórmula: cargala o compralo hecho', v_linea.item_nombre; end if;
    -- Aunque se pida más (un lote completo), solo se manda a fabricar algo que falta.
    if v_linea.falta <= 0 then raise exception 'De % no falta nada o ya se está fabricando', v_linea.item_nombre; end if;
    v_cant := coalesce(private.leer_numero(v_linea.dato, 'cantidad', 'la cantidad de ' || v_linea.item_nombre), v_linea.falta);
    if v_cant <= 0 then raise exception 'Revisá la cantidad de %', v_linea.item_nombre; end if;
    -- La orden se carga antes del rendimiento: se pide lo necesario para obtener lo que falta.
    v_orden := public.produccion_crear_orden_con_etapas(p_empresa, v_linea.item_id,
      ceil(v_cant / v_linea.rendimiento * 1000000) / 1000000, p_deposito, coalesce(p_fecha, v.fecha_entrega),
      'Pedido Nº ' || v.numero, md5(p_solicitud::text || ':' || p_pedido::text || ':' || v_linea.linea)::uuid, null, '{}'::jsonb);
    insert into public.ventas_pedidos_fabricaciones(empresa_id, orden_id, pedido_id, linea, solicitud_id, creado_por)
      values (p_empresa, v_orden, p_pedido, v_linea.linea, p_solicitud, auth.uid());
    v_ordenes := v_ordenes || jsonb_build_array(jsonb_build_object('linea', v_linea.linea, 'orden_id', v_orden,
      'numero', (select o.numero from public.produccion_ordenes o where o.empresa_id = p_empresa and o.id = v_orden)));
    v_hechas := v_hechas + 1;
  end loop;
  if v_hechas = 0 then raise exception 'No falta fabricar nada de este pedido'; end if;
  return v_ordenes;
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
  v_taken numeric; v_assign numeric; v_ventas numeric; v_libre numeric;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  -- Un producto sin cargar no tiene stock que repartir.
  if p_item is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  delete from public.produccion_reservas_ubicaciones
    where empresa_id=p_company and componente_id=p_item;
  select i.stock_infinito,i.usa_lotes into v_infinite,v_tracks from public.stock_items i
    where i.empresa_id=p_company and i.id=p_item;
  v_infinite:=coalesce(v_infinite,false);
  -- Lo apartado para pedidos de clientes es firme: fabricación reparte el resto. Sin pedidos, no hay tope.
  v_ventas:=private.ventas_ajustar_reservas(p_company,p_item);
  if v_ventas>0 then
    v_libre:=greatest(0,private.stock_utilizable(p_company,p_item)-v_ventas);
  end if;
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
          v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken),v_libre);
        if v_assign>0 then
          insert into public.produccion_reservas_ubicaciones(
            empresa_id,orden_id,componente_id,deposito_id,lote_id,lote_codigo,cantidad)
          values(p_company,v_row.orden_id,p_item,v_slot.deposito_id,
            v_slot.lote_id,v_slot.lote_codigo,v_assign);
          v_directed:=true;
          v_libre:=v_libre-v_assign;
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
          v_assign:=least(v_remaining,greatest(0,v_slot.cantidad-v_taken),v_libre);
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
          v_libre:=v_libre-v_assign;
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
  -- Lo que queda libre completa pedidos. Lo que ingresa por una orden espera a que la orden se dé por
  -- terminada: primero va al pedido que la mandó a fabricar (private.ventas_asignar_fabricado).
  if coalesce(pg_catalog.current_setting('dromux.production_job',true),'')='' then
    perform private.ventas_completar_reservas(p_company,p_item);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_preparar_entrega(p_empresa uuid, p_pedido uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype; v_item uuid; v_stock boolean := private.module_enabled(p_empresa, 'stock');
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_entregas', 'ver') then
    raise exception 'Sin acceso a las entregas' using errcode = '42501'; end if;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id);
  if not found then raise exception 'Pedido inexistente'; end if;
  if v.estado = 'confirmado' and private.ventas_reserva_activa(p_empresa) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
    for v_item in
      select l.item_id from public.ventas_pedidos_lineas l
      cross join lateral (select private.stock_utilizable(p_empresa, l.item_id) as hay, private.ventas_reservado(p_empresa, l.item_id) as apartado) s
      where l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.cantidad_pendiente > 0
        and (s.apartado > s.hay or (l.cantidad_reservada < l.cantidad_pendiente and s.hay > s.apartado))
      order by 1
    loop
      perform private.rebalance_production_reservations_item(p_empresa, v_item);
    end loop;
  end if;
  return jsonb_build_object('id', v.id, 'numero', v.numero, 'estado', v.estado, 'cliente_nombre', v.cliente_nombre,
    'direccion_entrega', v.direccion_entrega, 'fecha_entrega', v.fecha_entrega, 'nota', v.nota, 'marca', v.marca, 'usa_stock', v_stock,
    'depositos', case when v_stock then (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'nombre', w.nombre) order by w.nombre, w.id), '[]')
      from public.stock_depositos w where w.empresa_id = p_empresa and w.activo) else '[]'::jsonb end,
    'lineas', (select jsonb_agg(jsonb_build_object('linea', l.linea, 'item_id', l.item_id, 'item_codigo', l.item_codigo,
        'item_nombre', l.item_nombre, 'unidad_simbolo', l.unidad_simbolo, 'cantidad', l.cantidad, 'pendiente', l.cantidad_pendiente,
        'apartada', l.cantidad_reservada, 'entregada', l.cantidad_entregada, 'usa_lotes', coalesce(i.usa_lotes, false),
        'sin_control_de_stock', coalesce(i.stock_infinito, true), 'suelto', l.item_id is null,
        'se_puede_entregar', case when not v_stock or l.item_id is null or i.stock_infinito or l.cantidad_pendiente = 0 then l.cantidad_pendiente
          else least(l.cantidad_pendiente, u.total, greatest(0, private.stock_utilizable(p_empresa, i.id) - private.produccion_reservado(p_empresa, i.id)
            - private.ventas_reservado(p_empresa, i.id) + l.cantidad_reservada)) end,
        'ubicaciones', u.lista) order by l.linea)
      from public.ventas_pedidos_lineas l
      left join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
      cross join lateral (
        select coalesce(sum(s.disponible), 0) as total, coalesce(jsonb_agg(jsonb_build_object('deposito_id', s.deposito_id,
          'deposito_nombre', s.deposito, 'lote_codigo', s.lote, 'vencimiento', s.vencimiento, 'disponible', s.disponible)
          order by s.vencimiento asc nulls last, s.deposito, s.deposito_id, s.lote), '[]'::jsonb) as lista
        from (
          select x.deposito_id, w.nombre as deposito, x.lote, x.vencimiento, x.cantidad - (
              select coalesce(sum(a.cantidad), 0) from public.produccion_reservas_ubicaciones a
              join public.produccion_ordenes j on j.empresa_id = a.empresa_id and j.id = a.orden_id and j.estado in ('pendiente', 'en_proceso')
              where a.empresa_id = p_empresa and a.componente_id = i.id and a.deposito_id = x.deposito_id
                and a.lote_id is not distinct from x.lote_id) as disponible
          from (
            select b.deposito_id, null::uuid as lote_id, null::text as lote, null::date as vencimiento, b.cantidad
              from public.stock_saldos b where b.empresa_id = p_empresa and b.item_id = i.id and not i.usa_lotes
            union all
            select b.deposito_id, b.lote_id, t.codigo, t.vencimiento, b.cantidad
              from public.stock_lotes_saldos b
              join public.stock_lotes t on t.empresa_id = b.empresa_id and t.item_id = b.item_id and t.id = b.lote_id
              where b.empresa_id = p_empresa and b.item_id = i.id and i.usa_lotes and (t.vencimiento is null or t.vencimiento >= v_hoy)
          ) x
          join public.stock_depositos w on w.empresa_id = p_empresa and w.id = x.deposito_id and w.activo
        ) s where s.disponible > 0 and v_stock and not i.stock_infinito and l.cantidad_pendiente > 0
      ) u
      where l.empresa_id = p_empresa and l.pedido_id = p_pedido),
    'entregas', private.ventas_entregas_de_pedido(p_empresa, p_pedido, false));
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_pagina_entregas(p_empresa uuid, p_busqueda text DEFAULT ''::text, p_filtro text DEFAULT 'todos'::text, p_pagina integer DEFAULT 0, p_tamano integer DEFAULT 25)
 RETURNS TABLE(id uuid, numero bigint, cliente_nombre text, direccion_entrega text, fecha_entrega date, marca text, renglones_pendientes bigint, renglones_listos bigint, con_entregas boolean, creado_en timestamp with time zone, total_filas bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_todos boolean := private.has_permission(p_empresa, 'ventas_de_todos', 'ver'); v_reserva boolean := private.ventas_reserva_activa(p_empresa);
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_entregas', 'ver') then
    raise exception 'Sin acceso a las entregas' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('todos', 'listos', 'en_parte', 'atrasados') or length(v_texto) > 100 then
    raise exception 'Filtro inválido'; end if;
  return query
  with abiertos as (
    select p.id, p.numero, p.cliente_nombre, p.direccion_entrega, p.fecha_entrega, p.marca, p.creado_en, r.pendientes, r.listos, r.entregas
    from public.ventas_pedidos p
    cross join lateral (
      select count(*) filter (where l.cantidad_pendiente > 0) as pendientes,
        count(*) filter (where l.cantidad_pendiente > 0 and (not v_reserva or l.item_id is null or i.stock_infinito or l.cantidad_reservada = l.cantidad_pendiente)) as listos,
        coalesce(bool_or(l.cantidad_entregada > 0), false) as entregas
      from public.ventas_pedidos_lineas l left join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
      where l.empresa_id = p.empresa_id and l.pedido_id = p.id) r
    where p.empresa_id = p_empresa and p.estado = 'confirmado'
      and (v_todos or p.autor_id = auth.uid() or p.vendedor_id = auth.uid())
      and (v_texto = '' or p.numero::text = v_texto or position(v_texto in lower(p.cliente_nombre)) > 0)
  )
  select a.id, a.numero, a.cliente_nombre, a.direccion_entrega, a.fecha_entrega, a.marca, a.pendientes,
    case when v_reserva then a.listos end, a.entregas, a.creado_en, count(*) over ()
  from abiertos a
  where case p_filtro when 'todos' then true when 'listos' then a.listos = a.pendientes
    when 'en_parte' then a.entregas else a.fecha_entrega < v_hoy end
  order by a.fecha_entrega asc nulls last, a.creado_en, a.id
  limit v_tamano offset least(greatest(coalesce(p_pagina, 0), 0), 100000) * v_tamano;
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
  v_impuestos jsonb := '[]'::jsonb; v_impuesto numeric := 0;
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
  perform private.ventas_tomar_cuenta(p_empresa, (select p.cliente_id from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = p_pedido));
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

  -- El IVA también se calcula sobre lo acumulado de cada alícuota: las partes suman el IVA del pedido.
  if v.suma_iva then
    select coalesce(jsonb_agg(jsonb_build_object('porcentaje', g.porcentaje, 'base', g.base, 'impuesto', g.impuesto) order by g.porcentaje)
        filter (where g.base > 0), '[]'::jsonb), coalesce(sum(g.impuesto) filter (where g.base > 0), 0) into v_impuestos, v_impuesto
      from (select l.impuesto_porcentaje as porcentaje, coalesce(sum(e.importe), 0) as base,
          round((sum(round((l.cantidad - l.cantidad_pendiente) * l.precio_unitario, 2)) + coalesce(sum(e.importe), 0)) * l.impuesto_porcentaje / 100, 2)
            - round(sum(round((l.cantidad - l.cantidad_pendiente) * l.precio_unitario, 2)) * l.impuesto_porcentaje / 100, 2) as impuesto
        from public.ventas_pedidos_lineas l
        left join (select (x ->> 'linea')::smallint as linea, sum((x ->> 'importe')::numeric) as importe
          from jsonb_array_elements(v_lineas) x group by 1) e on e.linea = l.linea
        where l.empresa_id = p_empresa and l.pedido_id = p_pedido group by l.impuesto_porcentaje) g;
  end if;

  insert into public.ventas(id, empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, nota, total, autor_id, pedido_id, entregado_por, total_impuesto, impuestos_detalle, vence_en)
  values (v_venta, p_empresa, v_num_venta, p_solicitud, v_envio, v.cliente_id, v.cliente_nombre, v.cliente_identificacion_fiscal,
    'Entrega · ' || v_nota, v_total, coalesce(v.vendedor_id, v.autor_id), p_pedido, auth.uid(), v_impuesto, v_impuestos,
    (now() at time zone 'America/Argentina/Buenos_Aires')::date + v.plazo_dias);
  insert into public.stock_remitos(id, empresa_id, numero, solicitud_id, solicitud_datos, tipo, venta_id, destinatario, nota,
    direccion_entrega, autor_id)
  values (v_remito, p_empresa, v_num_remito, p_solicitud, v_envio, 'venta', v_venta, v_destinatario, v_nota, v_direccion, auth.uid());

  -- Habilita solo los descuentos de esta entrega (private.can_post_stock).
  perform pg_catalog.set_config('dromux.venta', v_venta::text, true);
  v_n := 0;
  for v_fila in
    select x.linea, x.cantidad, x.deposito_id, x.lote, x.importe, l.item_id, l.item_codigo, l.item_nombre, l.unidad_simbolo, l.precio_unitario,
      l.lista_precio_id, l.precio_unitario_lista, l.descuento_porcentaje, l.descuento_motivo, l.impuesto_porcentaje
    from jsonb_array_elements(v_lineas) with ordinality e(dato, orden)
    cross join lateral jsonb_to_record(e.dato) as x(linea smallint, cantidad numeric, deposito_id uuid, lote text, importe numeric)
    join public.ventas_pedidos_lineas l on l.empresa_id = p_empresa and l.pedido_id = p_pedido and l.linea = x.linea
    order by e.orden
  loop
    v_n := v_n + 1;
    v_operacion := null; v_lote := null; v_deposito := null;
    select * into v_item from public.stock_items where empresa_id = p_empresa and id = v_fila.item_id for share;
    if v_stock and v_fila.item_id is not null then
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
    if v_fila.item_id is null then
      -- Producto sin cargar: no mueve stock, solo deja de estar pendiente. El pedido ya está tomado por esta entrega.
      update public.ventas_pedidos_lineas set cantidad_pendiente = cantidad_pendiente - v_fila.cantidad, cantidad_entregada = cantidad_entregada + v_fila.cantidad
        where empresa_id = p_empresa and pedido_id = p_pedido and linea = v_fila.linea;
    elsif not v_stock or v_item.stock_infinito then
      perform private.ventas_descontar_entrega(p_empresa, p_pedido, v_fila.item_id, v_fila.cantidad);
    end if;
    select round(r.costo_estimado / r.cantidad, 2) into v_costo from public.produccion_fabricaciones r
      where r.empresa_id = p_empresa and r.producto_id = v_fila.item_id order by r.creado_en desc limit 1;
    insert into public.ventas_lineas(empresa_id, venta_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo, deposito_id,
      deposito_codigo, lote_codigo, cantidad, precio_unitario, total_linea, costo_unitario_estimado, operacion_stock_id,
      lista_precio_id, precio_unitario_lista, descuento_porcentaje, descuento_motivo, impuesto_porcentaje, pedido_linea)
    values (p_empresa, v_venta, v_n, v_fila.item_id, v_fila.item_codigo, v_fila.item_nombre, v_fila.unidad_simbolo, v_deposito.id,
      coalesce(v_deposito.codigo, ''), v_lote, v_fila.cantidad, v_fila.precio_unitario, v_fila.importe,
      coalesce(v_costo, v_item.costo_unitario_referencia), v_operacion, v_fila.lista_precio_id, v_fila.precio_unitario_lista,
      v_fila.descuento_porcentaje, v_fila.descuento_motivo, v_fila.impuesto_porcentaje, v_fila.linea);
    insert into public.stock_remitos_lineas(empresa_id, remito_id, linea, item_id, item_codigo, item_nombre, unidad_simbolo, deposito_id,
      deposito_nombre, lote_codigo, cantidad, operacion_stock_id, venta_id, venta_linea)
    values (p_empresa, v_remito, v_n, v_fila.item_id, v_fila.item_codigo, v_fila.item_nombre, v_fila.unidad_simbolo, v_deposito.id,
      coalesce(v_deposito.nombre, ''), v_lote, v_fila.cantidad, v_operacion, v_venta, v_n);
  end loop;
  perform pg_catalog.set_config('dromux.venta', '', true);
  -- La seña del pedido paga primero esta entrega.
  if private.ventas_pendiente(p_empresa, v_venta) > 0 then
    perform private.ventas_usar_disponible(p_empresa, v.cliente_id, v_venta, private.ventas_pendiente(p_empresa, v_venta), 'sena', p_pedido);
  end if;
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

-- ---------- Factura de una venta sin cliente cargado ----------
drop function private.facturacion_receptor(uuid, uuid, text);
create function private.facturacion_receptor(p_empresa uuid, p_cliente uuid, p_emisor text, p_venta uuid, p_dato jsonb)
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
    v_numero := private.documento_normalizado(v_tipo, v_numero);
    v_doc := case v_tipo when 'cuit' then 80 when 'cuil' then 86 else 96 end;
  end if;
  if v.condicion_iva <> 'consumidor_final' and v_doc <> 80 then
    raise exception 'Para facturarle a % hace falta su CUIT', v.nombre; end if;
  return jsonb_build_object('nombre', v.nombre, 'condicion_iva', v.condicion_iva, 'documento_codigo', v_doc, 'documento', v_numero,
    'domicilio', v.direccion, 'letra', v_letra, 'condicion_codigo', case v.condicion_iva when 'responsable_inscripto' then 1 when 'exento' then 4
      when 'consumidor_final' then 5 when 'monotributista' then 6 else 15 end);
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

CREATE OR REPLACE FUNCTION private.facturacion_aplicar_en_cuenta(p_empresa uuid, p_comprobante uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.facturacion_comprobantes%rowtype; v_aso public.facturacion_comprobantes%rowtype; v_cargo uuid; v_numero bigint; v_plazo integer;
  v_parte record; v_lineas jsonb; v_suma_iva boolean; v_nombre text;
begin
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante;
  if v.suma_a_cuenta = 0 then return null; end if;
  v_nombre := private.facturacion_nombre(v.clase, v.letra) || ' ' || private.facturacion_numero(v.punto_venta, v.numero);
  if v.suma_a_cuenta > 0 then
    select coalesce((select p.plazo_dias from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = v.pedido_id), c.plazo_dias, f.plazo_dias)
      into v_plazo from public.ventas_clientes c cross join private.ventas_configuracion(p_empresa) f where c.empresa_id = p_empresa and c.id = v.cliente_id;
    insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'venta') on conflict do nothing;
    update public.empresas_numeradores set proximo_numero = proximo_numero + 1
      where empresa_id = p_empresa and documento = 'venta' returning proximo_numero - 1 into v_numero;
    -- La clave de la solicitud es el comprobante: no puede haber dos cargos por el mismo.
    insert into public.ventas(empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre, cliente_identificacion_fiscal, nota,
      total, total_impuesto, impuestos_detalle, autor_id, vence_en, marca, clase, mostrador)
    select p_empresa, v_numero, v.id, jsonb_build_object('comprobante', v.id), v.cliente_id, case when c.mostrador then v.receptor ->> 'nombre' else c.nombre end,
      case when not c.mostrador then c.identificacion_fiscal when v.receptor ->> 'documento_codigo' = '99' then '' else v.receptor ->> 'documento' end,
      case when v.clase = 'factura' then 'IVA de la ' || v_nombre else v_nombre || ' · ' || v.motivo end,
      v.suma_a_cuenta - v.total_impuesto, v.total_impuesto, v.impuestos_detalle, v.vendedor_id, v.fecha + v_plazo, 'con_factura', 'cargo', c.mostrador
    from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = v.cliente_id returning id into v_cargo;
    return v_cargo;
  end if;
  -- Nota de crédito.
  select * into v_aso from public.facturacion_comprobantes where empresa_id = p_empresa and id = v.asociado_id;
  v_nombre := left(v_nombre || ' · ' || v.motivo, 300);
  if v_aso.clase = 'nota_debito' or (v_aso.suma_a_cuenta > 0 and v.total_impuesto > 0) then
    if v_aso.cargo_id is null then raise exception 'El comprobante corregido todavía no pasó a la cuenta del cliente'; end if;
    insert into public.ventas_ajustes(empresa_id, venta_id, solicitud_id, tipo, motivo, credito_total, credito_impuesto, impuestos_detalle, autor_id, comprobante_id)
      values (p_empresa, v_aso.cargo_id, gen_random_uuid(), 'devolucion', v_nombre, case when v_aso.clase = 'nota_debito' then v.total - v.total_impuesto else 0 end,
        v.total_impuesto, v.impuestos_detalle, v.autor_id, v.id);
    perform private.ventas_liberar_sobrante(p_empresa, v_aso.cargo_id, v.autor_id);
  end if;
  if v.modo = 'importe' and v_aso.clase = 'factura' then
    select coalesce((select p.suma_iva from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = v.pedido_id),
      (select s.total_impuesto > 0 from public.ventas s where s.empresa_id = p_empresa and s.id = v.venta_id)) into v_suma_iva;
    select jsonb_agg(jsonb_build_object('importe', x.importe, 'impuesto_porcentaje', x.impuesto_porcentaje)) into v_lineas
      from public.facturacion_comprobantes_lineas x where x.empresa_id = p_empresa and x.comprobante_id = v.id;
    for v_parte in select * from private.facturacion_repartir_credito(p_empresa, v.pedido_id, v.venta_id, v_lineas, v_suma_iva) loop
      insert into public.ventas_ajustes(empresa_id, venta_id, solicitud_id, tipo, motivo, credito_total, credito_impuesto, impuestos_detalle, autor_id, comprobante_id)
        values (p_empresa, v_parte.venta_id, gen_random_uuid(), 'devolucion', v_nombre, v_parte.credito, v_parte.impuesto, v_parte.detalle, v.autor_id, v.id);
      perform private.ventas_liberar_sobrante(p_empresa, v_parte.venta_id, v.autor_id);
    end loop;
  end if;
  return null;
end;
$function$;

-- ---------- Acceso ----------
do $$
declare v_funcion regprocedure;
begin
  for v_funcion in select p.oid from pg_proc p where (p.pronamespace = 'public'::regnamespace and p.proname = 'ventas_vender_mostrador')
    or (p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_vender', 'ventas_cliente_mostrador', 'ventas_mostrador_protegido',
      'ventas_contacto', 'ventas_producto_suelto', 'facturacion_receptor')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
  end loop;
  grant execute on function public.ventas_vender_mostrador(uuid, jsonb, uuid) to authenticated;
end $$;

commit;
