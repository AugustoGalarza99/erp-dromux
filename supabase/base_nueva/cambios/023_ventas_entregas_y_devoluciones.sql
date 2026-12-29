-- 023 · Ventas: entregar pedidos por partes y recibir devoluciones.
-- Entregar: cada entrega queda como una venta por lo que salió, unida a su pedido y con su remito, todo en un
--   solo paso. Ahí se descuenta el stock y se libera lo apartado. Usa el precio guardado en el pedido, así que
--   deuda, cobros, devoluciones y reportes siguen funcionando igual que con una venta directa.
-- Una entrega se anula o se devuelve por un solo camino (adjust_sale), que obliga a decir si la mercadería
--   vuelve al stock y si se vuelve a entregar. Anular el remito suelto de una entrega ya no se puede.
-- Un pedido termina «entregado», o «cerrado» si se entregó una parte y el resto se canceló.
-- Las ventas anteriores no se tocan: quedan como ventas directas, ya entregadas (sin pedido).
begin;

-- ---------- Datos nuevos ----------
-- En una entrega, autor_id es de quién es la venta (el vendedor del pedido, o quien lo cargó) y
-- entregado_por, quién la despachó. En una venta directa los dos datos nuevos quedan vacíos.
alter table public.ventas
  add column pedido_id uuid,
  add column entregado_por uuid,
  add constraint ventas_pedido_fkey foreign key (empresa_id, pedido_id) references public.ventas_pedidos (empresa_id, id),
  add constraint ventas_entregado_por_fkey foreign key (entregado_por) references auth.users (id),
  add constraint ventas_entrega_check check ((pedido_id is null) = (entregado_por is null));
create index ventas_pedido_idx on public.ventas (empresa_id, pedido_id) where pedido_id is not null;

-- Un producto puede salir de varios depósitos o lotes: ocupa un renglón por cada uno.
alter table public.ventas_lineas
  drop constraint ventas_lineas_empresa_id_venta_id_item_id_key,
  drop constraint ventas_lineas_linea_check,
  add constraint ventas_lineas_linea_check check (linea between 1 and 500);

-- Lo que el cliente tiene hoy de cada renglón: lo entregado menos lo devuelto.
alter table public.ventas_pedidos_lineas
  add column cantidad_entregada numeric(18,6) not null default 0,
  add constraint ventas_pedidos_lineas_entregada_check check (cantidad_entregada >= 0
    and cantidad_pendiente + cantidad_entregada <= cantidad);

alter table public.ventas_pedidos
  drop constraint ventas_pedidos_estado_check,
  add constraint ventas_pedidos_estado_check check (estado in
    ('por_autorizar', 'confirmado', 'entregado', 'cerrado', 'rechazado', 'cancelado'));
-- Una cotización ya entregada tampoco puede dar otro pedido.
drop index public.ventas_pedidos_presupuesto_key;
create unique index ventas_pedidos_presupuesto_key on public.ventas_pedidos (empresa_id, presupuesto_id)
  where presupuesto_id is not null and estado in ('por_autorizar', 'confirmado', 'entregado', 'cerrado');

alter table public.ventas_ajustes_lineas add column vuelve_al_pedido boolean not null default false;

alter table public.stock_remitos
  add column direccion_entrega text not null default ''
    constraint stock_remitos_direccion_check check (length(direccion_entrega) <= 300),
  add column recibido_por text
    constraint stock_remitos_recibido_check check (length(btrim(recibido_por)) between 3 and 120),
  add column recibido_en timestamptz,
  add constraint stock_remitos_recibido_fecha_check check ((recibido_por is null) = (recibido_en is null));

update public.ajustes_permisos_catalogo
  set ayuda = 'Entregar pedidos y hacer remitos de lo vendido. Gestionar: anular remitos y corregir quién recibió.'
  where recurso = 'ventas_entregas';

-- ---------- Piezas internas ----------
-- El pedido que se está entregando en esta misma operación, o nulo. Solo vale la entrega recién creada por esta persona.
create function private.ventas_pedido_en_entrega(p_empresa uuid)
returns uuid language sql stable security definer set search_path to ''
as $function$
  select v.pedido_id from public.ventas v
  where v.empresa_id = p_empresa
    and v.id = nullif(pg_catalog.current_setting('dromux.venta', true), '')::uuid
    and v.entregado_por = (select auth.uid())
    and v.creado_en >= pg_catalog.transaction_timestamp()
$function$;

-- Baja de lo pendiente y de lo apartado lo que sale. Es el único lugar donde un pedido pasa mercadería a entregada.
create function private.ventas_descontar_entrega(p_empresa uuid, p_pedido uuid, p_item uuid, p_cantidad numeric)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update public.ventas_pedidos_lineas set cantidad_pendiente = cantidad_pendiente - p_cantidad,
    cantidad_reservada = greatest(0, cantidad_reservada - p_cantidad), cantidad_entregada = cantidad_entregada + p_cantidad
    where empresa_id = p_empresa and pedido_id = p_pedido and item_id = p_item and cantidad_pendiente >= p_cantidad;
  if not found then raise exception 'Esa cantidad ya no está pendiente en el pedido: actualizá la pantalla'; end if;
end;
$function$;

create function private.ventas_anotar_estado(p_empresa uuid, p_pedido uuid, p_anterior text, p_nuevo text, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if p_anterior = p_nuevo then return; end if;
  update public.ventas_pedidos set estado = p_nuevo where empresa_id = p_empresa and id = p_pedido;
  insert into public.ventas_pedidos_estados(empresa_id, pedido_id, estado_anterior, estado_nuevo, motivo, cambiado_por, cambiado_por_nombre)
  values (p_empresa, p_pedido, p_anterior, p_nuevo, left(p_motivo, 300), auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid()));
end;
$function$;

-- Entregas de un pedido, de la más nueva a la más vieja. Los importes van solo a quien ve pedidos.
create function private.ventas_entregas_de_pedido(p_empresa uuid, p_pedido uuid, p_con_importes boolean)
returns jsonb language sql stable security definer set search_path to ''
as $function$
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

-- ---------- Entregar ----------
-- Qué se puede entregar hoy de un pedido y desde qué depósito y lote (primero lo que vence antes). Sin precios:
-- la usa quien despacha. Antes de mirar, vuelve a repartir lo apartado si quedó viejo (un lote que venció, por ejemplo).
create function public.ventas_preparar_entrega(p_empresa uuid, p_pedido uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
        'apartada', l.cantidad_reservada, 'entregada', l.cantidad_entregada, 'usa_lotes', i.usa_lotes, 'sin_control_de_stock', i.stock_infinito,
        'se_puede_entregar', case when not v_stock or i.stock_infinito or l.cantidad_pendiente = 0 then l.cantidad_pendiente
          else least(l.cantidad_pendiente, u.total, greatest(0, private.stock_utilizable(p_empresa, i.id) - private.produccion_reservado(p_empresa, i.id)
            - private.ventas_reservado(p_empresa, i.id) + l.cantidad_reservada)) end,
        'ubicaciones', u.lista) order by l.linea)
      from public.ventas_pedidos_lineas l
      join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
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

-- p_datos: {destinatario, direccion_entrega, nota, lineas: [{linea, cantidad, deposito_id, lote}]}. «linea» es el renglón
-- del pedido; puede repetirse si sale de varios depósitos o lotes. Un reintento devuelve la misma entrega.
create function public.ventas_entregar_pedido(p_empresa uuid, p_pedido uuid, p_datos jsonb, p_solicitud uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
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

-- Quién recibió la mercadería. Se anota una vez; corregirlo exige «Entregas: gestionar».
create function public.ventas_confirmar_recepcion(p_empresa uuid, p_remito uuid, p_recibio text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.stock_remitos%rowtype; v_nombre text := btrim(coalesce(p_recibio, '')); v_autor uuid := private.autor_de_ventas_visible(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_entregas', 'crear') then
    raise exception 'Sin permiso para confirmar entregas' using errcode = '42501'; end if;
  if length(v_nombre) not between 3 and 120 then raise exception 'Escribí quién recibió (entre 3 y 120 letras)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select r.* into v from public.stock_remitos r join public.ventas s on s.empresa_id = r.empresa_id and s.id = r.venta_id
    where r.empresa_id = p_empresa and r.id = p_remito and r.tipo = 'venta' and (v_autor is null or s.autor_id = v_autor) for update of r;
  if not found then raise exception 'Remito inexistente'; end if;
  if v.estado <> 'emitido' then raise exception 'Ese remito está anulado'; end if;
  if v.recibido_por = v_nombre then return; end if;
  if v.recibido_por is not null and not private.has_permission(p_empresa, 'ventas_entregas', 'gestionar') then
    raise exception 'Ya figura quién recibió: solo lo corrige quien gestiona entregas' using errcode = '42501'; end if;
  update public.stock_remitos set recibido_por = v_nombre, recibido_en = clock_timestamp() where empresa_id = p_empresa and id = p_remito;
end;
$function$;

-- Pedidos por entregar, primero lo más urgente. Sin precios: la usa quien despacha.
-- «listo»: todo lo pendiente está apartado (o no lleva control de stock).
create function public.ventas_pagina_entregas(p_empresa uuid, p_busqueda text default '', p_filtro text default 'todos',
  p_pagina integer default 0, p_tamano integer default 25)
returns table(id uuid, numero bigint, cliente_nombre text, direccion_entrega text, fecha_entrega date, marca text,
  renglones_pendientes bigint, renglones_listos bigint, con_entregas boolean, creado_en timestamptz, total_filas bigint)
language plpgsql stable security definer set search_path to ''
as $function$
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
        count(*) filter (where l.cantidad_pendiente > 0 and (not v_reserva or i.stock_infinito or l.cantidad_reservada = l.cantidad_pendiente)) as listos,
        coalesce(bool_or(l.cantidad_entregada > 0), false) as entregas
      from public.ventas_pedidos_lineas l join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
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

-- ---------- Funciones vigentes con los cambios mínimos ----------
create or replace function private.can_post_stock(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    or (private.has_permission(p_company, 'ventas_pedidos', 'crear')
      and exists (select 1 from public.ventas v
        where v.empresa_id = p_company
          and v.id::text = nullif(pg_catalog.current_setting('dromux.venta', true), '')
          and v.pedido_id is null and v.autor_id = (select auth.uid())
          and v.creado_en >= pg_catalog.transaction_timestamp()))
    -- Entrega de un pedido: alcanza con el permiso de entregas y solo mientras se registra.
    or (private.has_permission(p_company, 'ventas_entregas', 'crear')
      and private.ventas_pedido_en_entrega(p_company) is not null)
    or (private.has_permission(p_company, 'ventas_pedidos', 'gestionar')
      and exists (select 1 from public.ventas_ajustes a
        where a.empresa_id = p_company
          and a.id::text = nullif(pg_catalog.current_setting('dromux.venta_ajuste', true), '')
          and a.autor_id = (select auth.uid())
          and a.creado_en >= pg_catalog.transaction_timestamp()))
$function$;

create or replace function public.post_stock_operation(p_company uuid, p_item uuid, p_warehouse uuid, p_to_warehouse uuid, p_kind text, p_quantity numeric, p_note text, p_request_id uuid, p_lot_code text, p_expires_on date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_reserved numeric; v_own numeric; v_usable numeric;
  v_slot_reserved numeric; v_slot_own numeric; v_slot_physical numeric;
  v_track boolean; v_lot uuid; v_expiry date;
  v_pedido uuid; v_apartado numeric;
  v_job uuid; v_operation uuid; v_infinite boolean; v_existing public.stock_operaciones%rowtype;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.can_post_stock(p_company) then
    raise exception 'Sin permiso para registrar movimientos' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:'||p_company::text,0));
  if p_request_id is not null and exists (
    select 1 from public.stock_operaciones o
    where o.empresa_id=p_company and o.solicitud_id=p_request_id
  ) then
    return private.post_stock_operation(p_company,p_item,p_warehouse,
      p_to_warehouse,p_kind,p_quantity,p_note,p_request_id,p_lot_code,p_expires_on);
  end if;
  select i.stock_infinito into v_infinite from public.stock_items i
    where i.empresa_id=p_company and i.id=p_item and i.activo for share;
  if coalesce(v_infinite,false) then
    if p_request_id is null or p_warehouse is null or p_kind not in ('ingreso','egreso')
      or p_to_warehouse is not null or p_quantity is null or p_quantity<=0
      or p_quantity>=1000000000000 or p_quantity<>round(p_quantity,6)
      or length(btrim(coalesce(p_note,''))) not between 3 and 500
      or nullif(btrim(coalesce(p_lot_code,'')),'') is not null
      or p_expires_on is not null then
      raise exception 'Movimiento inválido para un ítem de stock infinito';
    end if;
    perform 1 from public.empresas c where c.id=p_company and c.activo for share;
    if not found then raise exception 'La empresa está suspendida'; end if;
    perform 1 from public.stock_depositos w where w.empresa_id=p_company
      and w.id=p_warehouse and w.activo for share;
    if not found then raise exception 'Elegí un depósito activo'; end if;
    v_job:=nullif(pg_catalog.current_setting('dromux.production_job',true),'')::uuid;
    if v_job is not null and p_kind='egreso' and not exists (
      select 1 from public.produccion_ordenes j where j.empresa_id=p_company
        and j.id=v_job and j.estado in ('pendiente','en_proceso')) then
      raise exception 'Orden de fabricación no activa';
    end if;
    insert into public.stock_operaciones(empresa_id,solicitud_id,item_id,deposito_id,
      tipo,cantidad,nota,autor_id)
    values(p_company,p_request_id,p_item,p_warehouse,p_kind,p_quantity,btrim(p_note),auth.uid())
    on conflict(empresa_id,solicitud_id) do nothing returning id into v_operation;
    if v_operation is null then
      select * into v_existing from public.stock_operaciones o
        where o.empresa_id=p_company and o.solicitud_id=p_request_id;
      if v_existing.item_id is distinct from p_item
        or v_existing.deposito_id is distinct from p_warehouse
        or v_existing.deposito_destino_id is not null or v_existing.tipo<>p_kind
        or v_existing.cantidad<>p_quantity or v_existing.nota<>btrim(p_note)
        or v_existing.autor_id<>auth.uid() then
        raise exception 'Esta solicitud ya se usó con otros datos';
      end if;
      return v_existing.id;
    end if;
    return v_operation;
  end if;
  if p_kind='egreso' then v_pedido:=private.ventas_pedido_en_entrega(p_company); end if;
  perform private.rebalance_production_reservations_item(p_company,p_item);
  if p_kind in ('egreso','transferencia') and p_item is not null
    and p_warehouse is not null and p_quantity>0 then
    v_job:=nullif(pg_catalog.current_setting('dromux.production_job',true),'')::uuid;
    if v_job is not null and p_kind='egreso' then
      perform 1 from public.produccion_ordenes j where j.empresa_id=p_company
        and j.id=v_job and j.estado in ('pendiente','en_proceso');
      if not found then raise exception 'Orden de fabricación no activa'; end if;
    end if;
    select i.usa_lotes into v_track from public.stock_items i
      where i.empresa_id=p_company and i.id=p_item;
    if v_track then
      select l.id,l.vencimiento into v_lot,v_expiry from public.stock_lotes l
        where l.empresa_id=p_company and l.item_id=p_item
          and lower(l.codigo)=lower(btrim(p_lot_code));
      if v_lot is null then raise exception 'Elegí un lote existente'; end if;
      if p_kind='egreso' and v_expiry<v_today then
        raise exception 'El lote está vencido. Elegí uno vigente'; end if;
      select coalesce(b.cantidad,0) into v_slot_physical
        from public.stock_lotes_saldos b where b.empresa_id=p_company
          and b.item_id=p_item and b.deposito_id=p_warehouse and b.lote_id=v_lot;
    else
      select coalesce(b.cantidad,0) into v_slot_physical
        from public.stock_saldos b where b.empresa_id=p_company
          and b.item_id=p_item and b.deposito_id=p_warehouse;
    end if;
    v_slot_physical:=coalesce(v_slot_physical,0);
    select coalesce(sum(a.cantidad),0),
      coalesce(sum(a.cantidad) filter(where a.orden_id=v_job),0)
      into v_slot_reserved,v_slot_own
      from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_company and a.componente_id=p_item
        and a.deposito_id=p_warehouse
        and a.lote_id is not distinct from v_lot
        and j.estado in ('pendiente','en_proceso');
    if p_quantity>greatest(0,v_slot_physical-v_slot_reserved
      +case when p_kind='egreso' then v_slot_own else 0 end) then
      raise exception 'Stock libre insuficiente en el depósito y lote elegidos';
    end if;
    if p_kind='egreso' then
      select coalesce(sum(a.cantidad),0),
        coalesce(sum(a.cantidad) filter(where a.orden_id=v_job),0)
        into v_reserved,v_own from public.produccion_reservas_ubicaciones a
        join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
        where a.empresa_id=p_company and a.componente_id=p_item
          and j.estado in ('pendiente','en_proceso');
      if v_track then
        select coalesce(sum(lb.cantidad),0) into v_usable
          from public.stock_lotes_saldos lb
          join public.stock_depositos w on w.empresa_id=lb.empresa_id
            and w.id=lb.deposito_id and w.activo
          join public.stock_lotes l on l.empresa_id=lb.empresa_id
            and l.item_id=lb.item_id and l.id=lb.lote_id
          where lb.empresa_id=p_company and lb.item_id=p_item
            and (l.vencimiento is null or l.vencimiento>=v_today);
      else
        select coalesce(sum(b.cantidad),0) into v_usable
          from public.stock_saldos b
          join public.stock_depositos w on w.empresa_id=b.empresa_id
            and w.id=b.deposito_id and w.activo
          where b.empresa_id=p_company and b.item_id=p_item;
      end if;
      if p_quantity>greatest(0,v_usable-v_reserved+v_own) then
        raise exception 'Stock comprometido para fabricación: saldo libre insuficiente';
      end if;
      -- La entrega de un pedido puede usar lo que ese mismo pedido tiene apartado, y nada de los demás.
      select private.ventas_reservado(p_company,p_item)-coalesce(sum(l.cantidad_reservada),0) into v_apartado
        from public.ventas_pedidos_lineas l
        where l.empresa_id=p_company and l.pedido_id=v_pedido and l.item_id=p_item;
      if p_quantity>greatest(0,v_usable-v_reserved+v_own-v_apartado)
        and coalesce(pg_catalog.current_setting('dromux.baja_apartado',true),'')='' then
        raise exception 'Hay mercadería apartada para pedidos de clientes: saldo libre insuficiente';
      end if;
    end if;
  end if;
  v_operation:=private.post_stock_operation(p_company,p_item,p_warehouse,
    p_to_warehouse,p_kind,p_quantity,p_note,p_request_id,p_lot_code,p_expires_on);
  -- Antes de volver a repartir: si no, lo que acaba de salir se le quitaría a otro pedido.
  if v_pedido is not null then
    perform private.ventas_descontar_entrega(p_company,v_pedido,p_item,p_quantity);
  end if;
  if p_kind in ('ingreso','egreso','transferencia') then
    perform private.rebalance_production_reservations_item(p_company,p_item);
  end if;
  return v_operation;
end;
$function$;

create or replace function public.adjust_sale(p_company uuid, p_sale uuid, p_kind text, p_reason text, p_lines jsonb, p_request_id uuid)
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

create or replace function public.void_delivery_note(p_company uuid, p_note uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_note public.stock_remitos%rowtype;
  v_line public.stock_remitos_lineas%rowtype;
  v_operation uuid;
  v_event uuid;
  v_expiry date;
  v_stock boolean := private.has_permission(p_company, 'stock', 'crear')
    and private.has_permission(p_company, 'stock', 'eliminar');
  v_ventas boolean := private.has_permission(p_company,'ventas_entregas','gestionar');
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not (v_stock or v_ventas) then
    raise exception 'Necesitás permiso para anular entregas'
      using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 5 and 300 then
    raise exception 'Escribí un motivo de al menos cinco caracteres'; end if;
  select * into v_note from public.stock_remitos
    where empresa_id = p_company and id = p_note for update;
  if not found then raise exception 'Remito inexistente'; end if;
  -- El remito de una venta se anula con permisos de Ventas; los demás, con los de Stock.
  if v_note.tipo = 'venta' then
    if not v_ventas or not exists (select 1 from public.ventas s
      where s.empresa_id = p_company and s.id = v_note.venta_id and (v_autor is null or s.autor_id=v_autor)) then
      raise exception 'Sin permiso para anular remitos de esta venta' using errcode = '42501'; end if;
  elsif not v_stock then
    raise exception 'Necesitás permiso para anular entregas y reingresar stock' using errcode = '42501';
  end if;
  if v_note.estado = 'anulado' then
    if v_note.motivo_anulacion <> btrim(p_reason) then
      raise exception 'El remito ya fue anulado con otro motivo'; end if;
    return v_note.id;
  end if;
  if v_note.tipo = 'venta' then
    if exists (select 1 from public.ventas s where s.empresa_id = p_company and s.id = v_note.venta_id
      and s.pedido_id is not null) then
      raise exception 'Este remito es la entrega de un pedido: anulá la entrega e indicá si la mercadería vuelve al stock'; end if;
    update public.stock_remitos set estado = 'anulado',
      motivo_anulacion = btrim(p_reason), anulado_en = clock_timestamp()
      where empresa_id = p_company and id = p_note;
    return p_note;
  end if;
  if v_note.tipo = 'produccion' then
    if not private.has_permission(p_company,'produccion_ordenes','editar') then
      raise exception 'Necesitás permiso para devolver insumos de producción'
        using errcode = '42501'; end if;
    perform 1 from public.produccion_ordenes
      where empresa_id = p_company and id = v_note.orden_id
        and estado = 'en_proceso' for update;
    if not found then
      raise exception 'La fabricación ya fue cerrada. No se puede anular esta entrega'; end if;
  end if;
  for v_line in select * from public.stock_remitos_lineas
    where empresa_id = p_company and remito_id = p_note order by linea loop
    if v_note.tipo = 'produccion' then
      if exists(select 1 from public.produccion_ordenes_eventos e
        where e.empresa_id = p_company and e.entrega_id = v_line.evento_produccion_id) then
        raise exception 'Ya se devolvió parte de esta entrega. Ajustá la orden manualmente';
      end if;
      v_event := public.return_production_material(p_company, v_note.orden_id,
        v_line.evento_produccion_id, v_line.cantidad,
        'Anulación remito Nº ' || v_note.numero || ' · ' || left(btrim(p_reason), 245),
        gen_random_uuid());
      select operacion_stock_id into v_operation from public.produccion_ordenes_eventos
        where empresa_id = p_company and id = v_event;
    else
      v_event := null;
      v_expiry := null;
      if v_line.lote_codigo is not null then
        select l.vencimiento into v_expiry from public.stock_lotes l
          where l.empresa_id = p_company and l.item_id = v_line.item_id
            and lower(l.codigo) = lower(v_line.lote_codigo);
        if not found then raise exception 'No se encuentra el lote de origen'; end if;
      end if;
      v_operation := public.post_stock_operation(p_company, v_line.item_id,
        v_line.deposito_id, null, 'ingreso', v_line.cantidad,
        'Anulación remito Nº ' || v_note.numero || ' · ' || left(btrim(p_reason), 245),
        gen_random_uuid(), v_line.lote_codigo, v_expiry);
    end if;
    insert into public.stock_remitos_reversiones(empresa_id, remito_id, linea,
      operacion_stock_id, evento_produccion_id)
    values (p_company, p_note, v_line.linea, v_operation, v_event);
  end loop;
  update public.stock_remitos set estado = 'anulado',
    motivo_anulacion = btrim(p_reason), anulado_en = clock_timestamp()
    where empresa_id = p_company and id = p_note;
  return p_note;
end;
$function$;

create or replace function private.ventas_pedido_protegido()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' then raise exception 'Un pedido no se borra: cancelalo'; end if;
  if tg_table_name = 'ventas_pedidos' then
    if (to_jsonb(new) - 'estado') is distinct from (to_jsonb(old) - 'estado') then
      raise exception 'Un pedido no se modifica: cancelalo y hacé uno nuevo'; end if;
    if old.estado <> new.estado and not (
      (old.estado = 'por_autorizar' and new.estado in ('confirmado', 'rechazado', 'cancelado'))
      or (old.estado = 'confirmado' and new.estado in ('entregado', 'cerrado', 'cancelado'))
      or (old.estado in ('entregado', 'cerrado') and new.estado in ('confirmado', 'cancelado'))) then
      raise exception 'Ese pedido ya está cerrado'; end if;
  elsif tg_table_name = 'ventas_pedidos_lineas' then
    if (to_jsonb(new) - 'cantidad_pendiente' - 'cantidad_reservada' - 'cantidad_entregada')
      is distinct from (to_jsonb(old) - 'cantidad_pendiente' - 'cantidad_reservada' - 'cantidad_entregada') then
      raise exception 'El precio y la cantidad de un pedido no se modifican'; end if;
  else
    raise exception 'El historial de un pedido no se modifica';
  end if;
  return new;
end;
$function$;

create or replace function public.ventas_cancelar_pedido(p_empresa uuid, p_pedido uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype; v_motivo text := btrim(coalesce(p_motivo, '')); v_item uuid; v_nuevo text;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'editar') then
    raise exception 'Sin permiso para cancelar pedidos' using errcode = '42501'; end if;
  if length(v_motivo) not between 3 and 300 then raise exception 'Escribí por qué se cancela (entre 3 y 300 letras)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id) for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v.estado in ('cancelado', 'cerrado') then return; end if;
  if v.estado = 'entregado' then
    raise exception 'Ese pedido ya se entregó: si vuelve mercadería, registrá la devolución en la entrega'; end if;
  -- Con algo entregado se cancela solo lo que falta: el pedido queda cerrado y lo entregado no cambia.
  v_nuevo := case when exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p_empresa
    and l.pedido_id = p_pedido and l.cantidad_entregada > 0) then 'cerrado' else 'cancelado' end;
  update public.ventas_pedidos set estado = v_nuevo where empresa_id = p_empresa and id = p_pedido;
  insert into public.ventas_pedidos_estados(empresa_id, pedido_id, estado_anterior, estado_nuevo, motivo, cambiado_por, cambiado_por_nombre)
  values (p_empresa, p_pedido, v.estado, v_nuevo, v_motivo, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid()));
  if v.estado = 'confirmado' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
    update public.ventas_pedidos_lineas set cantidad_pendiente = 0, cantidad_reservada = 0
      where empresa_id = p_empresa and pedido_id = p_pedido;
    -- Lo que se libera pasa a fabricación y a los demás pedidos que esperan.
    for v_item in select l.item_id from public.ventas_pedidos_lineas l
      where l.empresa_id = p_empresa and l.pedido_id = p_pedido order by 1 loop
      perform private.rebalance_production_reservations_item(p_empresa, v_item);
    end loop;
  end if;
end;
$function$;

create or replace function private.ventas_calcular_pedido(p_empresa uuid, p_datos jsonb)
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

create or replace function public.set_quote_status(p_company uuid, p_quote uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.ventas_presupuestos%rowtype;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','editar') then
    raise exception 'Sin permiso para cambiar cotizaciones' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('abierto', 'aceptado', 'rechazado', 'cancelado') then
    raise exception 'Estado inválido';
  end if;
  select * into v_row from public.ventas_presupuestos where empresa_id = p_company and id = p_quote
    and (v_autor is null or creado_por=v_autor) for update;
  if not found then raise exception 'Cotización inexistente'; end if;
  if v_row.estado = p_status then return; end if;
  if exists (select 1 from public.ventas_pedidos p where p.empresa_id = p_company and p.presupuesto_id = p_quote
    and p.estado in ('por_autorizar', 'confirmado', 'entregado', 'cerrado')) then
    raise exception 'Ya tiene un pedido en curso o entregado: no se puede cambiar';
  end if;
  if p_status = 'aceptado' and v_row.vigente_hasta < (now() at time zone 'America/Argentina/Buenos_Aires')::date
     and private.get_user_role(p_company) is distinct from 'administrador' then
    raise exception 'La cotización está vencida: solo un administrador puede aceptarla';
  end if;
  if v_row.estado <> 'abierto' and (p_status <> 'abierto'
     or private.get_user_role(p_company) is distinct from 'administrador') then
    raise exception 'Esa cotización ya está resuelta; solo un administrador puede reabrirla';
  end if;
  update public.ventas_presupuestos set estado = p_status, estado_cambiado_en = clock_timestamp(), estado_cambiado_por = auth.uid()
  where empresa_id = p_company and id = p_quote;
  insert into public.ventas_presupuestos_estados(empresa_id, presupuesto_id, estado_anterior, estado_nuevo, cambiado_por)
  values (p_company, p_quote, v_row.estado, p_status, auth.uid());
end;
$function$;

create or replace function public.ventas_detalle_pedido(p_empresa uuid, p_pedido uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.ventas_pedidos%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501'; end if;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id);
  if not found then raise exception 'Pedido inexistente'; end if;
  return (to_jsonb(v) - 'solicitud_id' - 'solicitud_datos' - 'empresa_id') || jsonb_build_object(
    'presupuesto_numero', (select q.numero from public.ventas_presupuestos q where q.empresa_id = p_empresa and q.id = v.presupuesto_id),
    'lista_nombre', (select l.nombre from public.ventas_listas_precios l where l.empresa_id = p_empresa and l.id = v.lista_precio_id),
    'reserva_stock', private.ventas_reserva_activa(p_empresa),
    'puede_autorizar', private.puede_autorizar_ventas(p_empresa),
    'lineas', (select jsonb_agg((to_jsonb(l) - 'empresa_id' - 'pedido_id') || jsonb_build_object('falta', f.falta,
        'en_fabricacion', f.en_fabricacion, 'se_puede_fabricar', f.tiene_formula) order by l.linea)
      from public.ventas_pedidos_lineas l join private.ventas_faltantes(p_empresa, p_pedido) f on f.linea = l.linea
      where l.empresa_id = p_empresa and l.pedido_id = p_pedido),
    'entregas', private.ventas_entregas_de_pedido(p_empresa, p_pedido, true),
    'ordenes', coalesce((select jsonb_agg(jsonb_build_object('linea', f.linea, 'orden_id', f.orden_id, 'numero', o.numero,
        'estado', o.estado, 'cantidad_esperada', o.cantidad_esperada, 'fecha_limite', o.fecha_limite) order by f.linea, o.numero)
      from public.ventas_pedidos_fabricaciones f join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id
      where f.empresa_id = p_empresa and f.pedido_id = p_pedido), '[]'::jsonb),
    'historial', (select jsonb_agg(jsonb_build_object('estado_anterior', e.estado_anterior, 'estado_nuevo', e.estado_nuevo,
        'autorizo', e.autorizo, 'motivo', e.motivo, 'por', e.cambiado_por_nombre, 'en', e.cambiado_en) order by e.cambiado_en)
      from public.ventas_pedidos_estados e where e.empresa_id = p_empresa and e.pedido_id = p_pedido));
end;
$function$;

-- Informa además si el pedido ya tuvo entregas: cambia lo que devuelve y se recrea.
drop function public.ventas_pagina_pedidos(uuid, text, text, integer, integer);
create function public.ventas_pagina_pedidos(p_empresa uuid, p_busqueda text DEFAULT ''::text, p_filtro text DEFAULT 'abiertos'::text, p_pagina integer DEFAULT 0, p_tamano integer DEFAULT 25)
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

-- Mensajes que todavía decían «presupuesto» por una cotización (H-V04).
create or replace function private.quote_lines_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'Las líneas de una cotización no se modifican ni se borran';
end;
$function$;

create or replace function private.quotes_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' then
    raise exception 'Una cotización no se borra: cancelala';
  end if;
  if (to_jsonb(new) - 'estado' - 'estado_cambiado_en' - 'estado_cambiado_por')
     is distinct from (to_jsonb(old) - 'estado' - 'estado_cambiado_en' - 'estado_cambiado_por') then
    raise exception 'Una cotización no se edita: hacé una nueva';
  end if;
  return new;
end;
$function$;

create or replace function public.create_quote(p_company uuid, p_customer uuid, p_name text, p_tax_id text, p_email text, p_phone text, p_address text, p_valid_until date, p_note text, p_show_tax boolean, p_lines jsonb, p_request_id uuid, p_tax_included boolean DEFAULT false, p_list uuid DEFAULT NULL::uuid)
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
  v_label text; v_item_id uuid; v_foreign boolean := false; v_usual numeric;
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
    where empresa_id = p_company and id = p_customer and activo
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

create or replace function public.erp_quote_detail(p_company uuid, p_quote uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_q public.ventas_presupuestos%rowtype;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  select * into v_q from public.ventas_presupuestos where empresa_id = p_company and id = p_quote
    and (v_autor is null or creado_por=v_autor);
  if not found then raise exception 'Cotización inexistente'; end if;
  return jsonb_build_object(
    'id', v_q.id, 'number', v_q.numero, 'customer_name', v_q.cliente_nombre, 'customer_tax_id', v_q.cliente_identificacion_fiscal,
    'customer_email', v_q.cliente_email, 'customer_phone', v_q.cliente_telefono,
    'customer_address', v_q.cliente_direccion, 'status', v_q.estado,
    'effective_status', case when v_q.estado = 'abierto' and v_q.vigente_hasta < v_today then 'vencido' else v_q.estado end,
    'valid_until', v_q.vigente_hasta, 'note', v_q.nota, 'show_tax', v_q.mostrar_impuesto, 'tax_included', v_q.impuesto_incluido, 'net_total', v_q.total_neto,
    'tax_total', v_q.total_impuesto, 'gross_total', v_q.total_bruto, 'tax_breakdown', v_q.impuestos_detalle,
    'created_at', v_q.creado_en, 'created_by_label', v_q.creado_por_nombre,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'line_no', l.linea, 'item_code', l.item_codigo, 'item_name', l.item_nombre, 'unit_symbol', l.unidad_simbolo,
        'quantity', l.cantidad, 'list_unit_price', l.precio_unitario_lista, 'discount_percent', l.descuento_porcentaje,
        'unit_price', l.precio_unitario, 'line_total', l.total_linea, 'tax_percent', l.impuesto_porcentaje,
        'line_gross', case when v_q.impuesto_incluido then round(l.total_linea * (1 + l.impuesto_porcentaje / 100), 2) end) order by l.linea)
      from public.ventas_presupuestos_lineas l where l.empresa_id = v_q.empresa_id and l.presupuesto_id = v_q.id), '[]'::jsonb));
end;
$function$;

-- ---------- Permisos de las funciones ----------
do $$
declare v_funcion regprocedure;
begin
  for v_funcion in select p.oid from pg_proc p
    where (p.pronamespace = 'public'::regnamespace and p.proname in ('ventas_preparar_entrega', 'ventas_entregar_pedido',
        'ventas_confirmar_recepcion', 'ventas_pagina_entregas', 'ventas_pagina_pedidos'))
      or (p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_pedido_en_entrega', 'ventas_descontar_entrega',
        'ventas_anotar_estado', 'ventas_entregas_de_pedido')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
    if (select pronamespace from pg_proc where oid = v_funcion) = 'public'::regnamespace then
      execute format('grant execute on function %s to authenticated', v_funcion);
    end if;
  end loop;
end $$;

commit;
