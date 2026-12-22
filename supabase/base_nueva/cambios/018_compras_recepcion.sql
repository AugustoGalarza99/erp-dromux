-- 018 · Compras: recibir órdenes de compra largas y con el rol de compras.
-- H-C01: la recepción validaba el número de línea con dos dígitos como máximo, así que las
--   líneas 100 a 200 de una orden no se podían recibir.
-- H-C02: recibir exigía «Stock: crear» (todas las pantallas de Stock) y la plantilla
--   «Encargado de compras» solo da «Stock por depósito». Ahora recibir exige
--   «Órdenes de compra: crear» y «Stock por depósito: ver y crear».
-- El ingreso de stock se acepta solo dentro de la recepción que la función está registrando:
-- estos permisos no habilitan movimientos manuales, remitos ni ajustes.
-- receive_purchase_order es copia de la línea base con los cambios mínimos.
begin;

create or replace function private.can_receive_purchase(p_company uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select private.has_permission(p_company, 'compras_ordenes', 'crear')
     and private.has_permission(p_company, 'stock_saldos', 'ver')
     and private.has_permission(p_company, 'stock_saldos', 'crear')
$function$;

create or replace function private.can_post_stock(p_company uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select private.has_permission(p_company, 'stock', 'crear')
    or (private.can_operate_production(p_company)
      and exists (select 1 from public.produccion_ordenes j
        where j.empresa_id = p_company
          and j.id::text = nullif(pg_catalog.current_setting('dromux.production_job', true), '')
          and j.estado in ('pendiente', 'en_proceso')))
    or (private.can_receive_purchase(p_company)
      and exists (select 1 from public.compras_recepciones r
        where r.empresa_id = p_company
          and r.id::text = nullif(pg_catalog.current_setting('dromux.purchase_receipt', true), '')
          and r.autor_id = (select auth.uid())
          -- Solo la recepción creada en esta misma transacción: una anterior no sirve.
          and r.creado_en >= pg_catalog.transaction_timestamp()))
$function$;

revoke all on function private.can_receive_purchase(uuid) from public, anon, authenticated, service_role;
revoke all on function private.can_post_stock(uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.receive_purchase_order(p_company uuid, p_order uuid, p_request_id uuid, p_note text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_note text := btrim(p_note);
  v_order public.compras_ordenes%rowtype;
  v_existing public.compras_recepciones%rowtype;
  v_receipt uuid;
  v_entry jsonb;
  v_line_no smallint;
  v_item uuid;
  v_order_quantity numeric(18, 6);
  v_received numeric(18, 6);
  v_price numeric(18, 2);
  v_quantity numeric(18, 6);
  v_warehouse uuid;
  v_warehouse_code text;
  v_lot_code text;
  v_expires date;
  v_operation uuid;
  v_count integer := 0;
begin
  if auth.uid() is null or not private.can_receive_purchase(p_company) then
    raise exception 'Sin permiso para recibir compras y registrar stock'
      using errcode = '42501';
  end if;

  if p_request_id is null or p_order is null or v_note is null
     or length(v_note) not between 3 and 430
     or jsonb_typeof(p_lines) is distinct from 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Datos de recepción inválidos';
  end if;

  perform 1 from public.empresas c
  where c.id = p_company and c.activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;

  -- Todas las recepciones de una orden compiten por la misma fila.
  select * into v_order from public.compras_ordenes o
  where o.empresa_id = p_company and o.id = p_order for update;
  if not found then raise exception 'Orden inexistente'; end if;

  select * into v_existing from public.compras_recepciones r
  where r.empresa_id = p_company and r.solicitud_id = p_request_id;
  if found then
    if v_existing.orden_compra_id is distinct from p_order
       or v_existing.autor_id is distinct from auth.uid()
       or v_existing.nota is distinct from v_note
       or v_existing.solicitud_datos is distinct from p_lines then
      raise exception 'Esta solicitud ya se usó con otros datos';
    end if;
    return v_existing.id;
  end if;

  if v_order.estado not in ('abierta', 'parcial') then
    raise exception 'La orden ya no admite recepciones';
  end if;

  insert into public.compras_recepciones(
    empresa_id, orden_compra_id, solicitud_id, solicitud_datos, nota, autor_id
  ) values (p_company, p_order, p_request_id, p_lines, v_note, auth.uid())
  returning id into v_receipt;

  -- Habilita, solo dentro de esta transacción, los ingresos de stock de esta recepción.
  perform pg_catalog.set_config('dromux.purchase_receipt', v_receipt::text, true);

  for v_entry in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_entry) is distinct from 'object'
       or coalesce(v_entry->>'line_no', '') !~ '^[1-9][0-9]{0,2}$'
       or coalesce(v_entry->>'quantity', '') !~ '^[0-9]+(\.[0-9]{1,6})?$'
       or coalesce(v_entry->>'warehouse_id', '') !~
          '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       or length(coalesce(v_entry->>'lot_code', '')) > 80
       or (v_entry->>'expires_on' is not null
         and (v_entry->>'expires_on') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
      raise exception 'Línea de recepción inválida';
    end if;

    v_line_no := (v_entry->>'line_no')::smallint;
    v_quantity := (v_entry->>'quantity')::numeric;
    v_warehouse := (v_entry->>'warehouse_id')::uuid;
    v_lot_code := nullif(btrim(v_entry->>'lot_code'), '');
    v_expires := nullif(v_entry->>'expires_on', '')::date;

    if v_quantity <= 0 or v_quantity >= 1000000000000 then
      raise exception 'La cantidad debe ser mayor a cero';
    end if;

    select l.item_id, l.cantidad, l.cantidad_recibida, l.precio_unitario
    into v_item, v_order_quantity, v_received, v_price
    from public.compras_ordenes_lineas l
    where l.empresa_id = p_company and l.orden_compra_id = p_order
      and l.linea = v_line_no for update;
    if not found then raise exception 'Línea inexistente en la orden'; end if;
    if v_received + v_quantity > v_order_quantity then
      raise exception 'La cantidad supera lo pendiente en la línea %', v_line_no;
    end if;

    -- Reutiliza la operación transaccional y las reglas de depósito/lote.
    v_operation := public.post_stock_operation(
      p_company, v_item, v_warehouse, null, 'ingreso', v_quantity,
      'Recepción OC #' || v_order.numero::text || ' · ' || v_note,
      gen_random_uuid(), v_lot_code, v_expires
    );

    select op.lote_codigo, op.lote_vencimiento
    into v_lot_code, v_expires
    from public.stock_operaciones op
    where op.empresa_id = p_company and op.id = v_operation;

    select w.codigo into v_warehouse_code from public.stock_depositos w
    where w.empresa_id = p_company and w.id = v_warehouse;

    insert into public.compras_recepciones_lineas(
      empresa_id, recepcion_id, orden_compra_id, linea, item_id,
      deposito_id, deposito_codigo, cantidad, precio_unitario, lote_codigo, vencimiento,
      operacion_stock_id
    ) values (
      p_company, v_receipt, p_order, v_line_no, v_item,
      v_warehouse, v_warehouse_code, v_quantity, v_price, v_lot_code, v_expires,
      v_operation
    );

    update public.compras_ordenes_lineas l
    set cantidad_recibida = l.cantidad_recibida + v_quantity
    where l.empresa_id = p_company and l.orden_compra_id = p_order
      and l.linea = v_line_no;

    v_count := v_count + 1;
  end loop;

  perform pg_catalog.set_config('dromux.purchase_receipt', '', true);

  update public.compras_ordenes o
  set estado = case
    when not exists (
      select 1 from public.compras_ordenes_lineas l
      where l.empresa_id = p_company and l.orden_compra_id = p_order
        and l.cantidad_recibida < l.cantidad
    ) then 'recibida' else 'parcial' end
  where o.empresa_id = p_company and o.id = p_order;

  return v_receipt;
end;
$function$;

commit;
