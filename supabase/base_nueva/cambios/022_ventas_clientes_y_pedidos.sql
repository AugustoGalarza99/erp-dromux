-- 022 · Ventas: ficha comercial del cliente y pedidos con mercadería apartada.
-- Cliente: condición de IVA, documento validado, tipo, varias listas, vendedor, plazo, anticipo y límite.
-- Pedido: se toma sin descontar stock. Guarda el precio del momento y aparta lo que hay; lo que falta
--   queda pendiente y se completa solo cuando entra mercadería o termina la orden que se mandó a fabricar.
-- Autorizaciones: descuento sobre el tope, lista ajena más barata, límite superado y mejores condiciones
--   de pago que las del cliente. El pedido espera y no aparta nada hasta que alguien autorizado responde.
-- Lo apartado es firme: ni fabricación, ni ventas directas, ni salidas a mano lo pueden usar.
-- Sin pedidos cargados, stock y fabricación funcionan igual que antes.
begin;

-- ---------- Permiso nuevo ----------
insert into public.ajustes_permisos_catalogo(recurso, modulo, padre, etiqueta, ayuda, orden, acciones, es_grupo, solo_admin, exigido) values
  ('ventas_autorizaciones', 'ventas', 'ventas', 'Autorizar condiciones especiales', 'Ver: cuánto debe un cliente y su límite. Gestionar: autorizar descuentos, listas, plazos y límites, y fijar las condiciones de cada cliente.', 308, array['ver','gestionar']::text[], false, false, true);
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
select r.empresa_id, r.id, 'ventas_autorizaciones', a.accion
from public.ajustes_roles r cross join (values ('ver'), ('gestionar')) a(accion)
where r.codigo = 'administrador'
on conflict do nothing;
-- «Ventas» completo queda solo en quien tiene todas sus pantallas con esa acción (mismo criterio que 021).
delete from public.ajustes_roles_permisos g
where g.recurso = 'ventas' and g.accion = 'ver' and not exists (
  select 1 from public.ajustes_roles_permisos p
  where p.rol_id = g.rol_id and p.recurso = 'ventas_autorizaciones' and p.accion = 'ver');

-- ---------- Opciones por empresa ----------
alter table public.ventas_precios_config
  add column permite_fuera_de_lista boolean not null default true,
  add column reserva_stock boolean not null default true,
  add column plazo_dias_habitual integer not null default 0
    constraint ventas_precios_config_plazo_check check (plazo_dias_habitual between 0 and 730),
  add column anticipo_habitual_porcentaje numeric(5,2) not null default 0
    constraint ventas_precios_config_anticipo_check check (anticipo_habitual_porcentaje between 0 and 100),
  add column marca_requiere_autorizacion boolean not null default false;

-- ---------- Clientes ----------
create table public.ventas_clientes_tipos (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  nombre text not null,
  lista_precio_id uuid,
  activo boolean not null default true,
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_clientes_tipos_pkey primary key (id),
  constraint ventas_clientes_tipos_empresa_id_id_key unique (empresa_id, id),
  constraint ventas_clientes_tipos_nombre_check check (length(btrim(nombre)) between 2 and 80),
  constraint ventas_clientes_tipos_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_clientes_tipos_lista_fkey foreign key (empresa_id, lista_precio_id)
    references public.ventas_listas_precios (empresa_id, id)
);
create unique index ventas_clientes_tipos_nombre_key on public.ventas_clientes_tipos (empresa_id, lower(btrim(nombre)));

alter table public.ventas_clientes
  add column condicion_iva text
    constraint ventas_clientes_condicion_iva_check check (condicion_iva in
      ('responsable_inscripto', 'monotributista', 'exento', 'consumidor_final', 'no_alcanzado')),
  add column documento_tipo text
    constraint ventas_clientes_documento_tipo_check check (documento_tipo in ('cuit', 'cuil', 'dni', 'otro')),
  add column tipo_cliente_id uuid,
  add column vendedor_id uuid,
  add column plazo_dias integer
    constraint ventas_clientes_plazo_check check (plazo_dias between 0 and 730),
  add column anticipo_porcentaje numeric(5,2)
    constraint ventas_clientes_anticipo_check check (anticipo_porcentaje between 0 and 100),
  add column limite_credito numeric(18,2)
    constraint ventas_clientes_limite_check check (limite_credito >= 0),
  add column contactos jsonb not null default '[]'::jsonb
    constraint ventas_clientes_contactos_check check (jsonb_typeof(contactos) = 'array'),
  add column direcciones jsonb not null default '[]'::jsonb
    constraint ventas_clientes_direcciones_check check (jsonb_typeof(direcciones) = 'array'),
  add column actualizado_en timestamptz,
  add column actualizado_por uuid,
  add constraint ventas_clientes_tipo_fkey foreign key (empresa_id, tipo_cliente_id)
    references public.ventas_clientes_tipos (empresa_id, id),
  add constraint ventas_clientes_vendedor_fkey foreign key (vendedor_id) references auth.users (id);
-- Dos fichas no comparten documento. Las anteriores, sin tipo de documento, no se tocan.
create unique index ventas_clientes_documento_key on public.ventas_clientes (empresa_id, identificacion_fiscal)
  where documento_tipo in ('cuit', 'cuil', 'dni');

-- Listas que el cliente puede usar además de la principal (ventas_clientes.lista_precio_id).
create table public.ventas_clientes_listas (
  empresa_id uuid not null,
  cliente_id uuid not null,
  lista_precio_id uuid not null,
  constraint ventas_clientes_listas_pkey primary key (empresa_id, cliente_id, lista_precio_id),
  constraint ventas_clientes_listas_cliente_fkey foreign key (empresa_id, cliente_id)
    references public.ventas_clientes (empresa_id, id) on delete cascade,
  constraint ventas_clientes_listas_lista_fkey foreign key (empresa_id, lista_precio_id)
    references public.ventas_listas_precios (empresa_id, id)
);

-- ---------- Pedidos ----------
create table public.ventas_pedidos (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  numero bigint not null,
  solicitud_id uuid not null,
  solicitud_datos jsonb not null,
  estado text not null,
  cliente_id uuid not null,
  cliente_nombre text not null,
  cliente_identificacion_fiscal text not null default '',
  cliente_condicion_iva text,
  direccion_entrega text not null default '',
  vendedor_id uuid,
  vendedor_nombre text not null default '',
  presupuesto_id uuid,
  lista_precio_id uuid,
  marca text,
  plazo_dias integer not null,
  anticipo_porcentaje numeric(5,2) not null,
  fecha_entrega date,
  nota text not null default '',
  motivos_autorizacion jsonb not null default '[]'::jsonb,
  total_neto numeric(18,2) not null,
  total_impuesto numeric(18,2) not null,
  total numeric(18,2) not null,
  impuestos_detalle jsonb not null default '[]'::jsonb,
  autor_id uuid not null,
  autor_nombre text not null default '',
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_pedidos_pkey primary key (id),
  constraint ventas_pedidos_empresa_id_id_key unique (empresa_id, id),
  constraint ventas_pedidos_empresa_id_numero_key unique (empresa_id, numero),
  constraint ventas_pedidos_empresa_id_solicitud_id_key unique (empresa_id, solicitud_id),
  constraint ventas_pedidos_estado_check check (estado in ('por_autorizar', 'confirmado', 'rechazado', 'cancelado')),
  constraint ventas_pedidos_marca_check check (marca in ('con_factura', 'presupuesto')),
  constraint ventas_pedidos_plazo_check check (plazo_dias between 0 and 730),
  constraint ventas_pedidos_anticipo_check check (anticipo_porcentaje between 0 and 100),
  constraint ventas_pedidos_direccion_check check (length(direccion_entrega) <= 300),
  constraint ventas_pedidos_nota_check check (length(nota) <= 1000),
  constraint ventas_pedidos_total_check check (total = total_neto + total_impuesto and total_neto >= 0 and total_impuesto >= 0),
  constraint ventas_pedidos_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_pedidos_cliente_fkey foreign key (empresa_id, cliente_id)
    references public.ventas_clientes (empresa_id, id),
  constraint ventas_pedidos_presupuesto_fkey foreign key (empresa_id, presupuesto_id)
    references public.ventas_presupuestos (empresa_id, id),
  constraint ventas_pedidos_lista_fkey foreign key (empresa_id, lista_precio_id)
    references public.ventas_listas_precios (empresa_id, id),
  constraint ventas_pedidos_vendedor_fkey foreign key (vendedor_id) references auth.users (id),
  constraint ventas_pedidos_autor_fkey foreign key (autor_id) references auth.users (id)
);
create index ventas_pedidos_creado_idx on public.ventas_pedidos (empresa_id, creado_en desc);
create index ventas_pedidos_cliente_idx on public.ventas_pedidos (empresa_id, cliente_id);
-- Una cotización da un solo pedido vigente.
create unique index ventas_pedidos_presupuesto_key on public.ventas_pedidos (empresa_id, presupuesto_id)
  where presupuesto_id is not null and estado in ('por_autorizar', 'confirmado');

create table public.ventas_pedidos_lineas (
  empresa_id uuid not null,
  pedido_id uuid not null,
  linea smallint not null,
  item_id uuid not null,
  item_codigo text not null,
  item_nombre text not null,
  unidad_simbolo text not null,
  cantidad numeric(18,6) not null,
  lista_precio_id uuid,
  fuera_de_lista boolean not null default false,
  precio_unitario_lista numeric(18,2) not null,
  descuento_porcentaje numeric(5,2) not null default 0,
  descuento_motivo text,
  precio_unitario numeric(18,2) not null,
  total_linea numeric(18,2) not null,
  impuesto_porcentaje numeric(5,2) not null,
  -- Solo si pidió autorización: lo que este cliente pagaría con sus propias listas.
  precio_habitual numeric(18,2),
  requiere_autorizacion boolean not null default false,
  -- Lo que todavía se le debe entregar (cero si el pedido no está confirmado) y cuánto de eso está apartado.
  cantidad_pendiente numeric(18,6) not null default 0,
  cantidad_reservada numeric(18,6) not null default 0,
  constraint ventas_pedidos_lineas_pkey primary key (empresa_id, pedido_id, linea),
  constraint ventas_pedidos_lineas_item_key unique (empresa_id, pedido_id, item_id),
  constraint ventas_pedidos_lineas_linea_check check (linea between 1 and 200),
  constraint ventas_pedidos_lineas_cantidad_check check (cantidad > 0),
  constraint ventas_pedidos_lineas_precio_check check (precio_unitario > 0 and precio_unitario_lista > 0 and total_linea >= 0),
  constraint ventas_pedidos_lineas_descuento_check check (descuento_porcentaje >= 0 and descuento_porcentaje < 100),
  constraint ventas_pedidos_lineas_motivo_check check (length(descuento_motivo) <= 200),
  constraint ventas_pedidos_lineas_impuesto_check check (impuesto_porcentaje between 0 and 100),
  constraint ventas_pedidos_lineas_reserva_check check (cantidad_reservada >= 0
    and cantidad_reservada <= cantidad_pendiente and cantidad_pendiente <= cantidad),
  constraint ventas_pedidos_lineas_pedido_fkey foreign key (empresa_id, pedido_id)
    references public.ventas_pedidos (empresa_id, id),
  constraint ventas_pedidos_lineas_item_fkey foreign key (empresa_id, item_id)
    references public.stock_items (empresa_id, id),
  constraint ventas_pedidos_lineas_lista_fkey foreign key (empresa_id, lista_precio_id)
    references public.ventas_listas_precios (empresa_id, id)
);
create index ventas_pedidos_lineas_pendientes_idx on public.ventas_pedidos_lineas (empresa_id, item_id)
  where cantidad_pendiente > 0;

create table public.ventas_pedidos_estados (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  pedido_id uuid not null,
  estado_anterior text,
  estado_nuevo text not null,
  -- Verdadero cuando ese cambio autorizó condiciones especiales.
  autorizo boolean not null default false,
  motivo text not null default '',
  cambiado_por uuid not null,
  cambiado_por_nombre text not null default '',
  cambiado_en timestamptz not null default clock_timestamp(),
  constraint ventas_pedidos_estados_pkey primary key (id),
  constraint ventas_pedidos_estados_motivo_check check (length(motivo) <= 300),
  constraint ventas_pedidos_estados_pedido_fkey foreign key (empresa_id, pedido_id)
    references public.ventas_pedidos (empresa_id, id)
);
create index ventas_pedidos_estados_idx on public.ventas_pedidos_estados (empresa_id, pedido_id, cambiado_en);

create table public.ventas_pedidos_fabricaciones (
  empresa_id uuid not null,
  orden_id uuid not null,
  pedido_id uuid not null,
  linea smallint not null,
  solicitud_id uuid not null,
  creado_por uuid not null,
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_pedidos_fabricaciones_pkey primary key (empresa_id, orden_id),
  constraint ventas_pedidos_fabricaciones_linea_fkey foreign key (empresa_id, pedido_id, linea)
    references public.ventas_pedidos_lineas (empresa_id, pedido_id, linea),
  constraint ventas_pedidos_fabricaciones_orden_fkey foreign key (empresa_id, orden_id)
    references public.produccion_ordenes (empresa_id, id)
);
create index ventas_pedidos_fabricaciones_idx on public.ventas_pedidos_fabricaciones (empresa_id, pedido_id, linea);

-- ---------- Lectura de datos recibidos ----------
create function private.leer_numero(p_datos jsonb, p_clave text, p_etiqueta text)
returns numeric language plpgsql immutable set search_path to ''
as $function$
declare v text := nullif(btrim(p_datos ->> p_clave), '');
begin
  if v is null then return null; end if;
  if v !~ '^-?[0-9]{1,16}(\.[0-9]{1,8})?$' then raise exception 'Revisá %', p_etiqueta; end if;
  return v::numeric;
end;
$function$;

create function private.leer_uuid(p_datos jsonb, p_clave text, p_etiqueta text)
returns uuid language plpgsql immutable set search_path to ''
as $function$
declare v text := nullif(btrim(p_datos ->> p_clave), '');
begin
  if v is null then return null; end if;
  if v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Revisá %', p_etiqueta; end if;
  return v::uuid;
end;
$function$;

-- Normaliza y valida el documento. Los guiones y puntos se quitan; «otro» se guarda como viene.
create function private.documento_normalizado(p_tipo text, p_numero text)
returns text language plpgsql immutable set search_path to ''
as $function$
declare v text := regexp_replace(coalesce(p_numero, ''), '[^0-9]', '', 'g'); v_suma integer := 0; v_digito integer;
  v_pesos integer[] := array[5,4,3,2,7,6,5,4,3,2];
begin
  if p_tipo = 'otro' then return btrim(coalesce(p_numero, '')); end if;
  if coalesce(p_numero, '') !~ '^[0-9 .-]*$' then raise exception 'El documento solo puede tener números'; end if;
  if p_tipo = 'dni' then
    if v !~ '^[0-9]{7,8}$' then raise exception 'El DNI tiene que tener 7 u 8 números'; end if;
    return v;
  end if;
  if v !~ '^[0-9]{11}$' then raise exception 'El % tiene que tener 11 números', upper(p_tipo); end if;
  for i in 1..10 loop v_suma := v_suma + substr(v, i, 1)::integer * v_pesos[i]; end loop;
  v_digito := (11 - v_suma % 11) % 11;
  if v_digito <> substr(v, 11, 1)::integer then
    raise exception 'El % no es válido: revisá si falta o sobra un número', upper(p_tipo); end if;
  return v;
end;
$function$;

create function private.ventas_cliente_documento()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.documento_tipo is not null then
    new.identificacion_fiscal := private.documento_normalizado(new.documento_tipo, new.identificacion_fiscal);
  end if;
  return new;
end;
$function$;
create trigger ventas_clientes_documento before insert or update of documento_tipo, identificacion_fiscal
  on public.ventas_clientes for each row execute function private.ventas_cliente_documento();

-- ---------- Quién puede qué ----------
create function private.puede_autorizar_ventas(p_empresa uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$ select private.has_permission(p_empresa, 'ventas_autorizaciones', 'gestionar') $function$;

-- Un cliente sin vendedor es de todos. Con vendedor, lo ven esa persona y quien ve las ventas de todos.
create function private.ventas_de_persona_visible(p_empresa uuid, p_vendedor uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select p_vendedor is null or p_vendedor = (select auth.uid())
    or private.has_permission(p_empresa, 'ventas_de_todos', 'ver')
$function$;

create function private.nombre_de_usuario(p_empresa uuid, p_usuario uuid)
returns text language sql stable security definer set search_path to ''
as $function$
  select coalesce(private.etiqueta_soporte(p_empresa, p_usuario),
    (select nullif(btrim(p.nombre), '') from public.ajustes_perfiles p
      where p.id = p_usuario
        and p.nombre !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'),
    'Usuario')
$function$;

create function private.ventas_configuracion(p_empresa uuid)
returns table(descuento_maximo numeric, permite_fuera_de_lista boolean, reserva_stock boolean,
  plazo_dias integer, anticipo_porcentaje numeric, marca_requiere_autorizacion boolean)
language sql stable security definer set search_path to ''
as $function$
  select coalesce(c.descuento_maximo_porcentaje, 0), coalesce(c.permite_fuera_de_lista, true),
    coalesce(c.reserva_stock, true), coalesce(c.plazo_dias_habitual, 0),
    coalesce(c.anticipo_habitual_porcentaje, 0), coalesce(c.marca_requiere_autorizacion, false)
  from (select 1) x left join public.ventas_precios_config c on c.empresa_id = p_empresa
$function$;

-- ---------- Precios ----------
create function private.lista_vigente(p_empresa uuid, p_lista uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (select 1 from public.ventas_listas_precios l
    where l.empresa_id = p_empresa and l.id = p_lista and not l.archivado and l.moneda = 'ARS'
      and (l.vigente_desde is null or l.vigente_desde <= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
      and (l.vigente_hasta is null or l.vigente_hasta >= (now() at time zone 'America/Argentina/Buenos_Aires')::date))
$function$;

-- Listas que este cliente usa sin pedir autorización: las suyas; si no tiene, la de su tipo; si no, la general.
create function private.ventas_listas_permitidas(p_empresa uuid, p_cliente uuid)
returns table(lista_id uuid, orden integer, origen text)
language sql stable security definer set search_path to ''
as $function$
  with candidatas as (
    select c.lista_precio_id as lista_id, 1 as grupo, 1 as orden, 'cliente' as origen
      from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente
    union all
    select a.lista_precio_id, 1, 2, 'cliente' from public.ventas_clientes_listas a
      where a.empresa_id = p_empresa and a.cliente_id = p_cliente
        and not exists (select 1 from public.ventas_clientes c where c.empresa_id = p_empresa
          and c.id = p_cliente and c.lista_precio_id = a.lista_precio_id)
    union all
    select t.lista_precio_id, 2, 3, 'tipo' from public.ventas_clientes c
      join public.ventas_clientes_tipos t on t.empresa_id = c.empresa_id and t.id = c.tipo_cliente_id and t.activo
      where c.empresa_id = p_empresa and c.id = p_cliente
    union all
    select g.id, 3, 4, 'general' from public.ventas_listas_precios g
      where g.empresa_id = p_empresa and g.es_predeterminada
  ), validas as (
    select * from candidatas c where private.lista_vigente(p_empresa, c.lista_id)
  )
  select v.lista_id, v.orden, v.origen from validas v
  where v.grupo = (select min(x.grupo) from validas x)
$function$;

create function private.precio_en_lista(p_empresa uuid, p_lista uuid, p_item uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select coalesce(own.precio_neto,
    private.price_round(b.precio_neto * (1 - l.descuento_base_porcentaje / 100), l.redondeo))
  from public.ventas_listas_precios l
  left join public.ventas_listas_items own
    on own.empresa_id = l.empresa_id and own.lista_precio_id = l.id and own.item_id = p_item
  left join public.ventas_listas_items b
    on b.empresa_id = l.empresa_id and b.lista_precio_id = l.lista_base_id and b.item_id = p_item
  where l.empresa_id = p_empresa and l.id = p_lista
$function$;

drop function private.sale_resolve_price(uuid, uuid, uuid);
-- Precio único de venta: lista elegida (o la principal del cliente, o la de su tipo) → general → precio del producto.
-- «outside_list»: había una lista elegida o propia y el producto no está en ella. Si la empresa no lo permite,
-- no hay precio y «source» dice 'fuera_de_lista'.
create function private.sale_resolve_price(p_company uuid, p_customer uuid, p_item uuid, p_list uuid default null)
 returns table(price numeric, list_id uuid, tax_percent numeric, source text, outside_list boolean)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
declare v_tax numeric; v_price numeric; v_propia uuid; v_origen text; v_general uuid; v_fuera boolean;
begin
  select coalesce(s.impuesto_porcentaje, (select ps.impuesto_porcentaje_predeterminado from public.ventas_precios_config ps
    where ps.empresa_id = p_company), 21)
    into v_tax from (select 1) x
    left join public.ventas_items_config s on s.empresa_id = p_company and s.item_id = p_item;
  if p_list is not null and private.lista_vigente(p_company, p_list) then
    v_propia := p_list; v_origen := 'chosen';
  else
    select l.lista_id, case when l.origen = 'tipo' then 'type' else 'customer' end into v_propia, v_origen
      from private.ventas_listas_permitidas(p_company, p_customer) l
      where l.origen <> 'general' order by l.orden, l.lista_id limit 1;
  end if;
  if v_propia is not null then
    v_price := private.precio_en_lista(p_company, v_propia, p_item);
    if v_price is not null then
      return query select v_price, v_propia, v_tax, v_origen, false; return;
    end if;
  end if;
  v_fuera := v_propia is not null;
  if v_fuera and not (select c.permite_fuera_de_lista from private.ventas_configuracion(p_company) c) then
    return query select null::numeric, null::uuid, v_tax, 'fuera_de_lista'::text, true; return;
  end if;
  select g.id into v_general from public.ventas_listas_precios g
    where g.empresa_id = p_company and g.es_predeterminada and private.lista_vigente(p_company, g.id) limit 1;
  v_price := private.precio_en_lista(p_company, v_general, p_item);
  if v_price is not null then
    return query select v_price, v_general, v_tax, 'default'::text, v_fuera; return;
  end if;
  select i.precio_venta_unitario into v_price from public.stock_items i where i.empresa_id = p_company and i.id = p_item;
  return query select v_price, null::uuid, v_tax, 'item'::text, v_fuera;
end;
$function$;

-- Lo menos que este cliente paga por un producto sin autorización.
create function private.precio_habitual(p_empresa uuid, p_cliente uuid, p_item uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select coalesce(
    (select min(private.precio_en_lista(p_empresa, l.lista_id, p_item))
      from private.ventas_listas_permitidas(p_empresa, p_cliente) l),
    (select r.price from private.sale_resolve_price(p_empresa, p_cliente, p_item) r))
$function$;

-- ---------- Mercadería apartada para pedidos ----------
create function private.ventas_reserva_activa(p_empresa uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select private.module_enabled(p_empresa, 'ventas') and private.module_enabled(p_empresa, 'stock')
    and (select c.reserva_stock from private.ventas_configuracion(p_empresa) c)
$function$;

-- Existencia que se puede usar: depósitos activos y lotes sin vencer.
create function private.stock_utilizable(p_empresa uuid, p_item uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select coalesce(sum(x.cantidad), 0) from (
    select b.cantidad from public.stock_saldos b
    join public.stock_items i on i.empresa_id = b.empresa_id and i.id = b.item_id and not i.usa_lotes
    join public.stock_depositos w on w.empresa_id = b.empresa_id and w.id = b.deposito_id and w.activo
    where b.empresa_id = p_empresa and b.item_id = p_item
    union all
    select lb.cantidad from public.stock_lotes_saldos lb
    join public.stock_items i on i.empresa_id = lb.empresa_id and i.id = lb.item_id and i.usa_lotes
    join public.stock_depositos w on w.empresa_id = lb.empresa_id and w.id = lb.deposito_id and w.activo
    join public.stock_lotes l on l.empresa_id = lb.empresa_id and l.item_id = lb.item_id and l.id = lb.lote_id
    where lb.empresa_id = p_empresa and lb.item_id = p_item
      and (l.vencimiento is null or l.vencimiento >= (now() at time zone 'America/Argentina/Buenos_Aires')::date)
  ) x
$function$;

create function private.ventas_reservado(p_empresa uuid, p_item uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select coalesce(sum(l.cantidad_reservada), 0) from public.ventas_pedidos_lineas l
  where l.empresa_id = p_empresa and l.item_id = p_item and l.cantidad_pendiente > 0
$function$;

create function private.produccion_reservado(p_empresa uuid, p_item uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select coalesce(sum(a.cantidad), 0) from public.produccion_reservas_ubicaciones a
  join public.produccion_ordenes j on j.empresa_id = a.empresa_id and j.id = a.orden_id
  where a.empresa_id = p_empresa and a.componente_id = p_item and j.estado in ('pendiente', 'en_proceso')
$function$;

-- Las tres funciones que siguen se llaman con el turno de reservas de la empresa ya tomado
-- (production-reservations): así dos pedidos nunca apartan la misma unidad.

-- Lo apartado nunca supera lo que hay (lote vencido, opción apagada, ítem sin control de stock).
-- Si sobra, cede primero el pedido que se entrega más tarde. Devuelve lo que queda apartado.
create function private.ventas_ajustar_reservas(p_empresa uuid, p_item uuid)
returns numeric language plpgsql security definer set search_path to ''
as $function$
declare v_total numeric := private.ventas_reservado(p_empresa, p_item); v_hay numeric; v_linea record; v_quita numeric;
begin
  if v_total = 0 then return 0; end if;
  if not private.ventas_reserva_activa(p_empresa) or exists (select 1 from public.stock_items i
    where i.empresa_id = p_empresa and i.id = p_item and i.stock_infinito) then
    v_hay := 0;
  else
    v_hay := private.stock_utilizable(p_empresa, p_item);
  end if;
  if v_total <= v_hay then return v_total; end if;
  for v_linea in
    select l.pedido_id, l.linea, l.cantidad_reservada from public.ventas_pedidos_lineas l
    join public.ventas_pedidos p on p.empresa_id = l.empresa_id and p.id = l.pedido_id
    where l.empresa_id = p_empresa and l.item_id = p_item and l.cantidad_pendiente > 0 and l.cantidad_reservada > 0
    order by p.fecha_entrega desc nulls first, p.creado_en desc, p.id
  loop
    exit when v_total <= v_hay;
    v_quita := least(v_linea.cantidad_reservada, v_total - v_hay);
    update public.ventas_pedidos_lineas set cantidad_reservada = cantidad_reservada - v_quita
      where empresa_id = p_empresa and pedido_id = v_linea.pedido_id and linea = v_linea.linea;
    v_total := v_total - v_quita;
  end loop;
  return v_total;
end;
$function$;

-- Reparte lo libre entre los pedidos a los que les falta: primero el que se entrega antes.
create function private.ventas_completar_reservas(p_empresa uuid, p_item uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_libre numeric; v_linea record; v_toma numeric;
begin
  if not exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p_empresa and l.item_id = p_item
      and l.cantidad_pendiente > 0 and l.cantidad_reservada < l.cantidad_pendiente)
    or not private.ventas_reserva_activa(p_empresa)
    or exists (select 1 from public.stock_items i
      where i.empresa_id = p_empresa and i.id = p_item and i.stock_infinito) then return; end if;
  v_libre := private.stock_utilizable(p_empresa, p_item) - private.produccion_reservado(p_empresa, p_item)
    - private.ventas_reservado(p_empresa, p_item);
  for v_linea in
    select l.pedido_id, l.linea, l.cantidad_pendiente - l.cantidad_reservada as falta
    from public.ventas_pedidos_lineas l
    join public.ventas_pedidos p on p.empresa_id = l.empresa_id and p.id = l.pedido_id
    where l.empresa_id = p_empresa and l.item_id = p_item and l.cantidad_pendiente > 0
      and l.cantidad_reservada < l.cantidad_pendiente
    order by p.fecha_entrega asc nulls last, p.creado_en, p.id
  loop
    exit when v_libre <= 0;
    v_toma := least(v_linea.falta, v_libre);
    update public.ventas_pedidos_lineas set cantidad_reservada = cantidad_reservada + v_toma
      where empresa_id = p_empresa and pedido_id = v_linea.pedido_id and linea = v_linea.linea;
    v_libre := v_libre - v_toma;
  end loop;
end;
$function$;

-- Al terminar una orden mandada desde un pedido, lo fabricado es primero para ese pedido.
create function private.ventas_asignar_fabricado()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_linea record;
begin
  if not exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = new.empresa_id
    and l.item_id = new.producto_id and l.cantidad_pendiente > 0) then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:' || new.empresa_id::text, 0));
  if private.ventas_reserva_activa(new.empresa_id) then
    select l.pedido_id, l.linea, least(l.cantidad_pendiente - l.cantidad_reservada, new.cantidad_real,
        private.stock_utilizable(new.empresa_id, new.producto_id)
          - private.ventas_reservado(new.empresa_id, new.producto_id)) as toma
      into v_linea
      from public.ventas_pedidos_fabricaciones f
      join public.ventas_pedidos_lineas l on l.empresa_id = f.empresa_id and l.pedido_id = f.pedido_id and l.linea = f.linea
      where f.empresa_id = new.empresa_id and f.orden_id = new.id and l.cantidad_pendiente > l.cantidad_reservada;
    if found and v_linea.toma > 0 then
      update public.ventas_pedidos_lineas set cantidad_reservada = cantidad_reservada + v_linea.toma
        where empresa_id = new.empresa_id and pedido_id = v_linea.pedido_id and linea = v_linea.linea;
    end if;
  end if;
  perform private.rebalance_production_reservations_item(new.empresa_id, new.producto_id);
  return new;
end;
$function$;
create trigger ventas_asignar_fabricado after update on public.produccion_ordenes
  for each row when (new.estado = 'terminada' and old.estado is distinct from new.estado)
  execute function private.ventas_asignar_fabricado();

-- Baja de mercadería apartada (rota, perdida, mal contada): exige autorizar ventas además de mover stock.
-- El pedido que se entrega más tarde queda con lo que falte.
create function public.ventas_dar_de_baja_apartado(p_empresa uuid, p_item uuid, p_deposito uuid, p_cantidad numeric,
  p_motivo text, p_solicitud uuid, p_lote text default null, p_vencimiento date default null)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_operacion uuid;
begin
  if auth.uid() is null or not private.puede_autorizar_ventas(p_empresa) then
    raise exception 'Sin permiso para dar de baja mercadería apartada' using errcode = '42501'; end if;
  perform pg_catalog.set_config('dromux.baja_apartado', '1', true);
  v_operacion := public.post_stock_operation(p_empresa, p_item, p_deposito, null, 'egreso', p_cantidad, p_motivo, p_solicitud,
    p_lote, p_vencimiento);
  perform pg_catalog.set_config('dromux.baja_apartado', '', true);
  perform private.rebalance_production_reservations_item(p_empresa, p_item);
  return v_operacion;
end;
$function$;

-- ---------- Un pedido no se edita ni se borra ----------
create function private.ventas_pedido_protegido()
returns trigger language plpgsql set search_path to ''
as $function$
begin
  if tg_op = 'DELETE' then raise exception 'Un pedido no se borra: cancelalo'; end if;
  if tg_table_name = 'ventas_pedidos' then
    if (to_jsonb(new) - 'estado') is distinct from (to_jsonb(old) - 'estado') then
      raise exception 'Un pedido no se modifica: cancelalo y hacé uno nuevo'; end if;
    if old.estado <> new.estado and not (
      (old.estado = 'por_autorizar' and new.estado in ('confirmado', 'rechazado', 'cancelado'))
      or (old.estado = 'confirmado' and new.estado = 'cancelado')) then
      raise exception 'Ese pedido ya está cerrado'; end if;
  elsif tg_table_name = 'ventas_pedidos_lineas' then
    if (to_jsonb(new) - 'cantidad_pendiente' - 'cantidad_reservada')
      is distinct from (to_jsonb(old) - 'cantidad_pendiente' - 'cantidad_reservada') then
      raise exception 'El precio y la cantidad de un pedido no se modifican'; end if;
  else
    raise exception 'El historial de un pedido no se modifica';
  end if;
  return new;
end;
$function$;
create trigger ventas_pedidos_protegido before update or delete on public.ventas_pedidos
  for each row execute function private.ventas_pedido_protegido();
create trigger ventas_pedidos_lineas_protegido before update or delete on public.ventas_pedidos_lineas
  for each row execute function private.ventas_pedido_protegido();
create trigger ventas_pedidos_estados_protegido before update or delete on public.ventas_pedidos_estados
  for each row execute function private.ventas_pedido_protegido();
create trigger ventas_pedidos_fabricaciones_protegido before update or delete on public.ventas_pedidos_fabricaciones
  for each row execute function private.ventas_pedido_protegido();

-- ---------- Clientes ----------
create function private.ventas_lista_de_datos(p_lista jsonb, p_campos text[], p_obligatorio text, p_nombre text)
returns jsonb language plpgsql immutable set search_path to ''
as $function$
declare v_dato jsonb; v_campo text; v_texto text; v_uno jsonb; v_todos jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_lista) is distinct from 'array' or jsonb_array_length(p_lista) > 20 then
    raise exception 'Revisá % (hasta 20)', p_nombre; end if;
  for v_dato in select t.value from jsonb_array_elements(p_lista) with ordinality t(value, n) order by t.n loop
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá %', p_nombre; end if;
    v_uno := '{}'::jsonb;
    foreach v_campo in array p_campos loop
      v_texto := btrim(coalesce(v_dato ->> v_campo, ''));
      if length(v_texto) > 240 then raise exception 'Revisá %: hay un texto demasiado largo', p_nombre; end if;
      v_uno := v_uno || jsonb_build_object(v_campo, v_texto);
    end loop;
    if v_uno ->> p_obligatorio = '' then raise exception 'Revisá %: falta el dato «%»', p_nombre, p_obligatorio; end if;
    v_todos := v_todos || jsonb_build_array(v_uno);
  end loop;
  return v_todos;
end;
$function$;

-- Alta o cambio de un cliente. Solo se tocan los datos que vienen. Listas, tipo, vendedor, plazo, anticipo
-- y límite son condiciones comerciales: cambiarlas exige «Autorizar condiciones especiales: gestionar».
create function public.ventas_guardar_cliente(p_empresa uuid, p_cliente uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_antes public.ventas_clientes%rowtype; v public.ventas_clientes%rowtype; v_nuevo boolean := p_cliente is null;
  v_listas uuid[]; v_listas_antes uuid[]; v_lista uuid; v_autoriza boolean := private.puede_autorizar_ventas(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_clientes', case when v_nuevo then 'crear' else 'editar' end) then
    raise exception 'Sin permiso para guardar clientes' using errcode = '42501'; end if;
  if jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Revisá los datos del cliente'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if v_nuevo then
    v.nombre := ''; v.identificacion_fiscal := ''; v.email := ''; v.telefono := ''; v.direccion := ''; v.nota := '';
    v.activo := true; v.contactos := '[]'; v.direcciones := '[]';
    -- Quien ve solo lo suyo se queda con el cliente que carga.
    if not private.has_permission(p_empresa, 'ventas_de_todos', 'ver') then v.vendedor_id := auth.uid(); end if;
  else
    select * into v from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente
      and private.ventas_de_persona_visible(p_empresa, vendedor_id) for update;
    if not found then raise exception 'Cliente inexistente'; end if;
  end if;
  v_antes := v;
  select coalesce(array_agg(x.lista_id order by x.n, x.lista_id), '{}') into v_listas_antes from (
    select v.lista_precio_id as lista_id, 1 as n where v.lista_precio_id is not null
    union all select a.lista_precio_id, 2 from public.ventas_clientes_listas a
      where a.empresa_id = p_empresa and a.cliente_id = p_cliente and a.lista_precio_id is distinct from v.lista_precio_id) x;
  v_listas := v_listas_antes;

  if p_datos ? 'nombre' then v.nombre := btrim(coalesce(p_datos ->> 'nombre', '')); end if;
  if p_datos ? 'documento_tipo' then v.documento_tipo := nullif(p_datos ->> 'documento_tipo', ''); end if;
  if p_datos ? 'identificacion_fiscal' then v.identificacion_fiscal := btrim(coalesce(p_datos ->> 'identificacion_fiscal', '')); end if;
  if p_datos ? 'condicion_iva' then v.condicion_iva := nullif(p_datos ->> 'condicion_iva', ''); end if;
  if p_datos ? 'email' then v.email := btrim(coalesce(p_datos ->> 'email', '')); end if;
  if p_datos ? 'telefono' then v.telefono := btrim(coalesce(p_datos ->> 'telefono', '')); end if;
  if p_datos ? 'direccion' then v.direccion := btrim(coalesce(p_datos ->> 'direccion', '')); end if;
  if p_datos ? 'nota' then v.nota := btrim(coalesce(p_datos ->> 'nota', '')); end if;
  if p_datos ? 'activo' then v.activo := coalesce((p_datos ->> 'activo') = 'true', false); end if;
  if p_datos ? 'contactos' then v.contactos := private.ventas_lista_de_datos(p_datos -> 'contactos',
    array['nombre', 'cargo', 'telefono', 'email'], 'nombre', 'los contactos'); end if;
  if p_datos ? 'direcciones' then v.direcciones := private.ventas_lista_de_datos(p_datos -> 'direcciones',
    array['nombre', 'direccion', 'localidad', 'provincia', 'codigo_postal', 'nota'], 'direccion', 'las direcciones'); end if;
  if p_datos ? 'tipo_cliente_id' then v.tipo_cliente_id := private.leer_uuid(p_datos, 'tipo_cliente_id', 'el tipo de cliente'); end if;
  if p_datos ? 'vendedor_id' then v.vendedor_id := private.leer_uuid(p_datos, 'vendedor_id', 'el vendedor'); end if;
  if p_datos ? 'plazo_dias' then v.plazo_dias := private.leer_numero(p_datos, 'plazo_dias', 'el plazo'); end if;
  if p_datos ? 'anticipo_porcentaje' then v.anticipo_porcentaje := private.leer_numero(p_datos, 'anticipo_porcentaje', 'el anticipo'); end if;
  if p_datos ? 'limite_credito' then v.limite_credito := private.leer_numero(p_datos, 'limite_credito', 'el límite'); end if;
  if p_datos ? 'listas' then
    if jsonb_typeof(p_datos -> 'listas') is distinct from 'array' or jsonb_array_length(p_datos -> 'listas') > 50 then
      raise exception 'Revisá las listas de precios del cliente'; end if;
    v_listas := '{}';
    for v_lista in select private.leer_uuid(jsonb_build_object('x', t.value), 'x', 'las listas de precios')
      from jsonb_array_elements(p_datos -> 'listas') with ordinality t(value, n) order by t.n loop
      if v_lista is null or v_lista = any (v_listas) then raise exception 'Hay una lista de precios repetida o vacía'; end if;
      if not (v_lista = any (v_listas_antes)) and not exists (select 1 from public.ventas_listas_precios
        where empresa_id = p_empresa and id = v_lista and not archivado) then
        raise exception 'Lista de precios inexistente o archivada'; end if;
      v_listas := v_listas || v_lista;
    end loop;
    v.lista_precio_id := v_listas[1];
  end if;

  if length(v.nombre) not between 2 and 160 then raise exception 'Escribí el nombre del cliente (entre 2 y 160 letras)'; end if;
  if length(v.identificacion_fiscal) > 30 or length(v.email) > 160 or length(v.telefono) > 40
    or length(v.direccion) > 240 or length(v.nota) > 500 then
    raise exception 'Hay un dato del cliente demasiado largo'; end if;
  if v.documento_tipo is not null and v.documento_tipo not in ('cuit', 'cuil', 'dni', 'otro') then
    raise exception 'Elegí un tipo de documento de la lista'; end if;
  if v.condicion_iva is not null and v.condicion_iva not in
    ('responsable_inscripto', 'monotributista', 'exento', 'consumidor_final', 'no_alcanzado') then
    raise exception 'Elegí una condición de IVA de la lista'; end if;
  if not coalesce(v.plazo_dias between 0 and 730, true) then raise exception 'El plazo va de 0 a 730 días'; end if;
  if not coalesce(v.anticipo_porcentaje between 0 and 100, true) then raise exception 'El anticipo va de 0 a 100 %%'; end if;
  if not coalesce(v.limite_credito >= 0 and v.limite_credito < 10000000000000000, true) then raise exception 'Revisá el límite de crédito'; end if;

  if (v.tipo_cliente_id, v.vendedor_id, v.plazo_dias, v.anticipo_porcentaje, v.limite_credito)
      is distinct from (v_antes.tipo_cliente_id, v_antes.vendedor_id, v_antes.plazo_dias, v_antes.anticipo_porcentaje, v_antes.limite_credito)
    or v_listas <> v_listas_antes then
    if not v_autoriza then
      raise exception 'Listas, tipo, vendedor, plazo, anticipo y límite los define quien autoriza condiciones especiales' using errcode = '42501'; end if;
    if v.tipo_cliente_id is distinct from v_antes.tipo_cliente_id and v.tipo_cliente_id is not null
      and not exists (select 1 from public.ventas_clientes_tipos where empresa_id = p_empresa and id = v.tipo_cliente_id and activo) then
      raise exception 'Tipo de cliente inexistente'; end if;
    if v.vendedor_id is distinct from v_antes.vendedor_id and v.vendedor_id is not null
      and not exists (select 1 from public.empresas_usuarios where empresa_id = p_empresa and usuario_id = v.vendedor_id and activo) then
      raise exception 'El vendedor no es un usuario activo de la empresa'; end if;
  end if;

  begin
    if v_nuevo then
      insert into public.ventas_clientes(empresa_id, nombre, documento_tipo, identificacion_fiscal, condicion_iva, email, telefono,
        direccion, nota, activo, contactos, direcciones, tipo_cliente_id, vendedor_id, plazo_dias, anticipo_porcentaje,
        limite_credito, lista_precio_id, actualizado_en, actualizado_por)
      values (p_empresa, v.nombre, v.documento_tipo, v.identificacion_fiscal, v.condicion_iva, v.email, v.telefono,
        v.direccion, v.nota, v.activo, v.contactos, v.direcciones, v.tipo_cliente_id, v.vendedor_id, v.plazo_dias, v.anticipo_porcentaje,
        v.limite_credito, v.lista_precio_id, clock_timestamp(), auth.uid())
      returning id into v.id;
    else
      update public.ventas_clientes set nombre = v.nombre, documento_tipo = v.documento_tipo,
        identificacion_fiscal = v.identificacion_fiscal, condicion_iva = v.condicion_iva, email = v.email, telefono = v.telefono,
        direccion = v.direccion, nota = v.nota, activo = v.activo, contactos = v.contactos, direcciones = v.direcciones,
        tipo_cliente_id = v.tipo_cliente_id, vendedor_id = v.vendedor_id, plazo_dias = v.plazo_dias,
        anticipo_porcentaje = v.anticipo_porcentaje, limite_credito = v.limite_credito, lista_precio_id = v.lista_precio_id,
        actualizado_en = clock_timestamp(), actualizado_por = auth.uid()
      where empresa_id = p_empresa and id = p_cliente;
    end if;
  exception when unique_violation then
    raise exception 'Ya hay un cliente con ese documento';
  end;
  if v_listas <> v_listas_antes then
    delete from public.ventas_clientes_listas where empresa_id = p_empresa and cliente_id = v.id;
    insert into public.ventas_clientes_listas(empresa_id, cliente_id, lista_precio_id)
      select p_empresa, v.id, x from unnest(v_listas[2:]) x;
  end if;
  return v.id;
end;
$function$;

-- Se elimina solo si nunca tuvo ventas, cotizaciones ni pedidos.
create function public.ventas_eliminar_cliente(p_empresa uuid, p_cliente uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_clientes', 'editar') then
    raise exception 'Sin permiso para eliminar clientes' using errcode = '42501'; end if;
  delete from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente
    and private.ventas_de_persona_visible(p_empresa, vendedor_id);
  if not found then raise exception 'Cliente inexistente'; end if;
exception when foreign_key_violation then
  raise exception 'El cliente tiene operaciones registradas: desactivalo para conservar su historial';
end;
$function$;

create function public.ventas_guardar_tipo_cliente(p_empresa uuid, p_tipo uuid, p_nombre text, p_lista uuid, p_activo boolean default true)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid;
begin
  if auth.uid() is null or not private.puede_autorizar_ventas(p_empresa) then
    raise exception 'Sin permiso para definir tipos de cliente' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_nombre, ''))) not between 2 and 80 then raise exception 'Escribí un nombre de 2 a 80 letras'; end if;
  if p_lista is not null and not exists (select 1 from public.ventas_listas_precios
    where empresa_id = p_empresa and id = p_lista and not archivado) then raise exception 'Lista de precios inexistente o archivada'; end if;
  if p_tipo is null then
    insert into public.ventas_clientes_tipos(empresa_id, nombre, lista_precio_id, activo)
      values (p_empresa, btrim(p_nombre), p_lista, coalesce(p_activo, true)) returning id into v_id;
  else
    update public.ventas_clientes_tipos set nombre = btrim(p_nombre), lista_precio_id = p_lista, activo = coalesce(p_activo, true)
      where empresa_id = p_empresa and id = p_tipo returning id into v_id;
    if v_id is null then raise exception 'Tipo de cliente inexistente'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Ya hay un tipo de cliente con ese nombre';
end;
$function$;

create function public.ventas_eliminar_tipo_cliente(p_empresa uuid, p_tipo uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.puede_autorizar_ventas(p_empresa) then
    raise exception 'Sin permiso para definir tipos de cliente' using errcode = '42501'; end if;
  delete from public.ventas_clientes_tipos where empresa_id = p_empresa and id = p_tipo;
  if not found then raise exception 'Tipo de cliente inexistente'; end if;
exception when foreign_key_violation then
  raise exception 'Hay clientes de este tipo: cambialos primero o desactivá el tipo';
end;
$function$;

-- Personas a las que se les puede asignar un cliente o un pedido.
create function public.ventas_personas(p_empresa uuid)
returns table(usuario_id uuid, nombre text)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not (private.puede_autorizar_ventas(p_empresa)
    or (private.has_permission(p_empresa, 'ventas_pedidos', 'ver') and private.has_permission(p_empresa, 'ventas_de_todos', 'ver'))) then
    raise exception 'Sin permiso para ver los vendedores' using errcode = '42501'; end if;
  return query select m.usuario_id, private.nombre_de_usuario(p_empresa, m.usuario_id)
    from public.empresas_usuarios m where m.empresa_id = p_empresa and m.activo order by 2, 1;
end;
$function$;

-- Todas las listas en uso, marcando cuáles puede usar este cliente sin pedir autorización.
create function public.ventas_listas_para_cliente(p_empresa uuid, p_cliente uuid)
returns table(lista_id uuid, nombre text, permitida boolean, principal boolean, origen text)
language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501'; end if;
  if not exists (select 1 from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente
    and private.ventas_de_persona_visible(p_empresa, c.vendedor_id)) then raise exception 'Cliente inexistente'; end if;
  return query
  with permitidas as (select * from private.ventas_listas_permitidas(p_empresa, p_cliente))
  select l.id, l.nombre, a.lista_id is not null,
    a.lista_id is not null and a.orden = (select min(x.orden) from permitidas x), coalesce(a.origen, 'otra')
  from public.ventas_listas_precios l left join permitidas a on a.lista_id = l.id
  where l.empresa_id = p_empresa and private.lista_vigente(p_empresa, l.id)
  order by a.orden nulls last, l.nombre;
end;
$function$;

-- Lo que el cliente debe (ventas menos devoluciones y cobros) y lo que tiene pedido sin entregar. Importes sin IVA,
-- igual que las ventas de hoy; la sesión de cuenta corriente define el total con IVA.
create function private.ventas_deuda(p_empresa uuid, p_cliente uuid)
returns table(deuda numeric, en_pedidos numeric)
language sql stable security definer set search_path to ''
as $function$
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

create function public.ventas_situacion_cliente(p_empresa uuid, p_cliente uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_limite numeric; v record;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_autorizaciones', 'ver') then
    raise exception 'Sin permiso para ver la situación del cliente' using errcode = '42501'; end if;
  select c.limite_credito into v_limite from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente
    and private.ventas_de_persona_visible(p_empresa, c.vendedor_id);
  if not found then raise exception 'Cliente inexistente'; end if;
  select * into v from private.ventas_deuda(p_empresa, p_cliente);
  return jsonb_build_object('limite', v_limite, 'deuda', v.deuda, 'en_pedidos', v.en_pedidos,
    'disponible', v_limite - v.deuda - v.en_pedidos);
end;
$function$;

-- ---------- Opciones de Ventas por empresa ----------
create function public.ventas_opciones(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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

create function public.ventas_guardar_opciones(p_empresa uuid, p_opciones jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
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

-- ---------- Pedidos ----------
-- Un solo cálculo para revisar y para guardar: precios, descuentos, IVA, condiciones y qué pide autorización.
create function private.ventas_calcular_pedido(p_empresa uuid, p_datos jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
      and p.estado in ('por_autorizar', 'confirmado');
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

-- Muestra cómo quedaría un pedido sin guardarlo: precios, qué falta y si va a pedir autorización.
create function public.ventas_revisar_pedido(p_empresa uuid, p_datos jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
        when not v_stock or i.stock_infinito then 0
        else greatest(0, (x.value ->> 'cantidad')::numeric - greatest(0, private.stock_utilizable(p_empresa, i.id)
          - private.produccion_reservado(p_empresa, i.id) - private.ventas_reservado(p_empresa, i.id))) end) order by x.n)
      from jsonb_array_elements(v -> 'lineas') with ordinality x(value, n)
      join public.stock_items i on i.empresa_id = p_empresa and i.id = (x.value ->> 'item_id')::uuid));
end;
$function$;

-- Deja lo pedido como pendiente y aparta lo que haya. Se llama con el pedido recién confirmado.
create function private.ventas_apartar_pedido(p_empresa uuid, p_pedido uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_item uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));
  update public.ventas_pedidos_lineas set cantidad_pendiente = cantidad where empresa_id = p_empresa and pedido_id = p_pedido;
  if not private.ventas_reserva_activa(p_empresa) then return; end if;
  for v_item in select l.item_id from public.ventas_pedidos_lineas l
    where l.empresa_id = p_empresa and l.pedido_id = p_pedido order by 1 loop
    perform private.rebalance_production_reservations_item(p_empresa, v_item);
  end loop;
end;
$function$;

create function public.ventas_crear_pedido(p_empresa uuid, p_datos jsonb, p_solicitud uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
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

-- El pedido, si quien consulta puede verlo: lo cargó, es su vendedor o ve las ventas de todos.
create function private.ventas_pedido_visible(p_empresa uuid, p_autor uuid, p_vendedor uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select p_autor = (select auth.uid()) or p_vendedor = (select auth.uid())
    or private.has_permission(p_empresa, 'ventas_de_todos', 'ver')
$function$;

create function public.ventas_autorizar_pedido(p_empresa uuid, p_pedido uuid, p_aprobar boolean, p_motivo text default '',
  p_confirma_limite boolean default false)
returns void language plpgsql security definer set search_path to ''
as $function$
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

create function public.ventas_cancelar_pedido(p_empresa uuid, p_pedido uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.ventas_pedidos%rowtype; v_motivo text := btrim(coalesce(p_motivo, '')); v_item uuid;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'editar') then
    raise exception 'Sin permiso para cancelar pedidos' using errcode = '42501'; end if;
  if length(v_motivo) not between 3 and 300 then raise exception 'Escribí por qué se cancela (entre 3 y 300 letras)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select * into v from public.ventas_pedidos where empresa_id = p_empresa and id = p_pedido
    and private.ventas_pedido_visible(p_empresa, autor_id, vendedor_id) for update;
  if not found then raise exception 'Pedido inexistente'; end if;
  if v.estado = 'cancelado' then return; end if;
  update public.ventas_pedidos set estado = 'cancelado' where empresa_id = p_empresa and id = p_pedido;
  insert into public.ventas_pedidos_estados(empresa_id, pedido_id, estado_anterior, estado_nuevo, motivo, cambiado_por, cambiado_por_nombre)
  values (p_empresa, p_pedido, v.estado, 'cancelado', v_motivo, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid()));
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

-- Qué le falta a cada renglón de un pedido confirmado y cuánto de eso ya se está fabricando para él.
create function private.ventas_faltantes(p_empresa uuid, p_pedido uuid)
returns table(linea smallint, falta numeric, en_fabricacion numeric, tiene_formula boolean)
language sql stable security definer set search_path to ''
as $function$
  select l.linea,
    case when l.cantidad_pendiente = 0 or i.stock_infinito or not private.module_enabled(p_empresa, 'stock') then 0::numeric
      when private.ventas_reserva_activa(p_empresa) then l.cantidad_pendiente - l.cantidad_reservada
      else greatest(0, l.cantidad_pendiente - greatest(0, private.stock_utilizable(p_empresa, l.item_id)
        - private.produccion_reservado(p_empresa, l.item_id))) end,
    coalesce((select sum(o.cantidad_esperada) from public.ventas_pedidos_fabricaciones f
      join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id and o.estado in ('pendiente', 'en_proceso')
      where f.empresa_id = l.empresa_id and f.pedido_id = l.pedido_id and f.linea = l.linea), 0),
    exists (select 1 from public.produccion_formulas r where r.empresa_id = l.empresa_id and r.producto_id = l.item_id and not r.archivado)
  from public.ventas_pedidos_lineas l
  join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
  where l.empresa_id = p_empresa and l.pedido_id = p_pedido
$function$;

-- Crea las órdenes de fabricación de lo que falta. Exige además permiso para crear órdenes.
-- p_lineas nulo: todo lo que falta y tiene fórmula. Si no, [{linea, cantidad}] (cantidad de producto a obtener).
create function public.ventas_fabricar_faltante(p_empresa uuid, p_pedido uuid, p_lineas jsonb, p_deposito uuid, p_fecha date, p_solicitud uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
    join public.stock_items i on i.empresa_id = p_empresa and i.id = l.item_id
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

create function public.ventas_detalle_pedido(p_empresa uuid, p_pedido uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
    'ordenes', coalesce((select jsonb_agg(jsonb_build_object('linea', f.linea, 'orden_id', f.orden_id, 'numero', o.numero,
        'estado', o.estado, 'cantidad_esperada', o.cantidad_esperada, 'fecha_limite', o.fecha_limite) order by f.linea, o.numero)
      from public.ventas_pedidos_fabricaciones f join public.produccion_ordenes o on o.empresa_id = f.empresa_id and o.id = f.orden_id
      where f.empresa_id = p_empresa and f.pedido_id = p_pedido), '[]'::jsonb),
    'historial', (select jsonb_agg(jsonb_build_object('estado_anterior', e.estado_anterior, 'estado_nuevo', e.estado_nuevo,
        'autorizo', e.autorizo, 'motivo', e.motivo, 'por', e.cambiado_por_nombre, 'en', e.cambiado_en) order by e.cambiado_en)
      from public.ventas_pedidos_estados e where e.empresa_id = p_empresa and e.pedido_id = p_pedido));
end;
$function$;

-- Listado por páginas. Primero lo que espera autorización; después, lo que se entrega antes.
create function public.ventas_pagina_pedidos(p_empresa uuid, p_busqueda text default '', p_filtro text default 'abiertos',
  p_pagina integer default 0, p_tamano integer default 25)
returns table(id uuid, numero bigint, cliente_nombre text, vendedor_nombre text, estado text, marca text, fecha_entrega date,
  total_neto numeric, total numeric, renglones bigint, renglones_con_falta bigint, en_fabricacion boolean,
  motivos_autorizacion jsonb, creado_en timestamptz, total_filas bigint)
language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
declare v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_todos boolean := private.has_permission(p_empresa, 'ventas_de_todos', 'ver'); v_reserva boolean := private.ventas_reserva_activa(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('todos', 'abiertos', 'con_faltante', 'por_autorizar', 'confirmado', 'rechazado', 'cancelado')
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
    p.motivos_autorizacion, p.creado_en, count(*) over ()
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

-- ---------- Funciones vigentes con los cambios mínimos ----------
-- Cambian sus datos de entrada o de salida: se recrean.
drop function public.create_quote(uuid, uuid, text, text, text, text, text, date, text, boolean, jsonb, uuid, boolean);
drop function public.erp_sale_prices(uuid, uuid, uuid[]);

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

CREATE OR REPLACE FUNCTION public.post_stock_operation(p_company uuid, p_item uuid, p_warehouse uuid, p_to_warehouse uuid, p_kind text, p_quantity numeric, p_note text, p_request_id uuid, p_lot_code text, p_expires_on date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_reserved numeric; v_own numeric; v_usable numeric;
  v_slot_reserved numeric; v_slot_own numeric; v_slot_physical numeric;
  v_track boolean; v_lot uuid; v_expiry date;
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
      if p_quantity>greatest(0,v_usable-v_reserved+v_own-private.ventas_reservado(p_company,p_item))
        and coalesce(pg_catalog.current_setting('dromux.baja_apartado',true),'')='' then
        raise exception 'Hay mercadería apartada para pedidos de clientes: saldo libre insuficiente';
      end if;
    end if;
  end if;
  v_operation:=private.post_stock_operation(p_company,p_item,p_warehouse,
    p_to_warehouse,p_kind,p_quantity,p_note,p_request_id,p_lot_code,p_expires_on);
  if p_kind in ('ingreso','egreso','transferencia') then
    perform private.rebalance_production_reservations_item(p_company,p_item);
  end if;
  return v_operation;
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
  v_label text; v_item_id uuid; v_foreign boolean := false; v_usual numeric;
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','crear')
     or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Necesitás permiso para crear presupuestos' using errcode = '42501';
  end if;
  if p_request_id is null or p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Revisá los productos del presupuesto (entre 1 y 200)';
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

CREATE OR REPLACE FUNCTION public.erp_resolve_sale_price(p_company uuid, p_customer uuid, p_item uuid)
 RETURNS TABLE(net_price numeric, currency text, tax_percent numeric, gross_price numeric, price_list_id uuid, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  if p_customer is not null and not exists (select 1 from public.ventas_clientes c where c.empresa_id = p_company
    and c.id = p_customer and private.ventas_de_persona_visible(p_company, c.vendedor_id)) then
    raise exception 'Cliente inexistente';
  end if;
  return query select r.price, 'ARS'::text, r.tax_percent,
    case when r.price is not null then round(r.price * (1 + r.tax_percent / 100), 2) end, r.list_id, r.source
  from private.sale_resolve_price(p_company, p_customer, p_item) r;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_price_settings(p_company uuid, p_default_tax numeric, p_min_margin numeric, p_commission numeric, p_structure numeric, p_max_discount numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.price_require_admin(p_company, true);
  if p_default_tax is null or p_default_tax not between 0 and 100
     or p_min_margin is null or p_min_margin < 0 or p_min_margin >= 100
     or p_commission is null or p_commission not between 0 and 100
     or p_structure is null or p_structure not between 0 and 100
     or (p_max_discount is not null and (p_max_discount < 0 or p_max_discount >= 100)) then
    raise exception 'Revisá los porcentajes (IVA 0–100, margen mínimo y descuento máximo menores a 100)';
  end if;
  if p_max_discount is not null and not private.puede_autorizar_ventas(p_company) and p_max_discount is distinct from coalesce(
    (select s.descuento_maximo_porcentaje from public.ventas_precios_config s where s.empresa_id = p_company), 0) then
    raise exception 'El tope de descuento lo cambia quien autoriza ventas' using errcode = '42501';
  end if;
  insert into public.ventas_precios_config(empresa_id, impuesto_porcentaje_predeterminado, margen_minimo_porcentaje,
    comision_porcentaje, estructura_porcentaje, descuento_maximo_porcentaje, actualizado_por)
  values (p_company, p_default_tax, p_min_margin, p_commission, p_structure, coalesce(p_max_discount, 0), auth.uid())
  on conflict (empresa_id) do update set impuesto_porcentaje_predeterminado = excluded.impuesto_porcentaje_predeterminado,
    margen_minimo_porcentaje = excluded.margen_minimo_porcentaje, comision_porcentaje = excluded.comision_porcentaje,
    estructura_porcentaje = excluded.estructura_porcentaje,
    descuento_maximo_porcentaje = coalesce(p_max_discount, public.ventas_precios_config.descuento_maximo_porcentaje),
    actualizado_en = clock_timestamp(), actualizado_por = auth.uid();
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_sale_prices(p_company uuid, p_customer uuid, p_items uuid[], p_list uuid DEFAULT NULL::uuid)
 RETURNS TABLE(item_id uuid, net_price numeric, price_list_id uuid, list_name text, source text, tax_percent numeric, outside_list boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  if p_customer is not null and not exists (select 1 from public.ventas_clientes c where c.empresa_id = p_company
    and c.id = p_customer and private.ventas_de_persona_visible(p_company, c.vendedor_id)) then
    raise exception 'Cliente inexistente';
  end if;
  if p_items is null or cardinality(p_items) > 200 then
    raise exception 'Consultá hasta 200 productos por vez';
  end if;
  return query
  select i.id, r.price, r.list_id, l.nombre, r.source, r.tax_percent, r.outside_list
  from public.stock_items i
  cross join lateral private.sale_resolve_price(p_company, p_customer, i.id, p_list) r
  left join public.ventas_listas_precios l on l.empresa_id = p_company and l.id = r.list_id
  where i.empresa_id = p_company and i.id = any (p_items);
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_sale_discount_policy(p_company uuid)
 RETURNS TABLE(max_discount_percent numeric, can_exceed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','ver') then
    raise exception 'Sin acceso a ventas' using errcode = '42501';
  end if;
  return query select coalesce((select s.descuento_maximo_porcentaje from public.ventas_precios_config s
      where s.empresa_id = p_company), 0::numeric),
    (private.puede_autorizar_ventas(p_company)
      and private.has_permission(p_company,'ventas_pedidos','crear'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.assign_customer_price_list(p_company uuid, p_customer uuid, p_list uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.price_require_admin(p_company);
  if not private.puede_autorizar_ventas(p_company) then
    raise exception 'La lista de un cliente la asigna quien autoriza ventas' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ventas_clientes where empresa_id = p_company and id = p_customer
    and private.ventas_de_persona_visible(p_company, vendedor_id)) then
    raise exception 'Cliente inexistente';
  end if;
  if p_list is null then
    update public.ventas_clientes set lista_precio_id = null where empresa_id = p_company and id = p_customer;
    delete from public.ventas_clientes_listas where empresa_id = p_company and cliente_id = p_customer;
    return;
  end if;
  if not exists (select 1 from public.ventas_listas_precios where empresa_id = p_company and id = p_list and not archivado) then
    raise exception 'Lista inexistente o archivada';
  end if;
  update public.ventas_clientes set lista_precio_id = p_list where empresa_id = p_company and id = p_customer;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_quote_status(p_company uuid, p_quote uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.ventas_presupuestos%rowtype;
  v_autor uuid := private.autor_de_ventas_visible(p_company);
begin
  if auth.uid() is null or not private.has_permission(p_company,'ventas_pedidos','editar') then
    raise exception 'Sin permiso para cambiar presupuestos' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('abierto', 'aceptado', 'rechazado', 'cancelado') then
    raise exception 'Estado inválido';
  end if;
  select * into v_row from public.ventas_presupuestos where empresa_id = p_company and id = p_quote
    and (v_autor is null or creado_por=v_autor) for update;
  if not found then raise exception 'Presupuesto inexistente'; end if;
  if v_row.estado = p_status then return; end if;
  if exists (select 1 from public.ventas_pedidos p where p.empresa_id = p_company and p.presupuesto_id = p_quote
    and p.estado in ('por_autorizar', 'confirmado')) then
    raise exception 'Ya tiene un pedido en curso: cancelá primero el pedido';
  end if;
  if p_status = 'aceptado' and v_row.vigente_hasta < (now() at time zone 'America/Argentina/Buenos_Aires')::date
     and private.get_user_role(p_company) is distinct from 'administrador' then
    raise exception 'El presupuesto está vencido: solo un administrador puede aceptarlo';
  end if;
  if v_row.estado <> 'abierto' and (p_status <> 'abierto'
     or private.get_user_role(p_company) is distinct from 'administrador') then
    raise exception 'Ese presupuesto ya está resuelto; solo un administrador puede reabrirlo';
  end if;
  update public.ventas_presupuestos set estado = p_status, estado_cambiado_en = clock_timestamp(), estado_cambiado_por = auth.uid()
  where empresa_id = p_company and id = p_quote;
  insert into public.ventas_presupuestos_estados(empresa_id, presupuesto_id, estado_anterior, estado_nuevo, cambiado_por)
  values (p_company, p_quote, v_row.estado, p_status, auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.erp_can_manufacture(p_company uuid, p_product uuid, p_quantity numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_formula public.produccion_formulas%rowtype; v_lines jsonb;
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null
    or not private.has_permission(p_company,'produccion_disponibilidad','ver')
    or not private.has_permission(p_company,'stock_saldos','ver') then
    raise exception 'Necesitás acceso a producción y stock' using errcode='42501';
  end if;
  if p_product is null or p_quantity is null or p_quantity<=0
    or p_quantity>=1000000000000 or p_quantity<>round(p_quantity,6) then
    raise exception 'Indicá una cantidad válida con hasta seis decimales';
  end if;
  select * into v_formula from public.produccion_formulas
    where empresa_id=p_company and producto_id=p_product;
  if not found then raise exception 'El producto no tiene fórmula'; end if;
  select jsonb_agg(jsonb_build_object(
    'item_id',n.item_id,'item_code',n.item_code,'item_name',n.item_name,
    'item_type',n.tipo_item,'unit_symbol',n.unit_symbol,
    'required',n.required,'infinite_stock',n.stock_infinito,'physical',coalesce(b.physical,0),
    'usable',coalesce(sl.usable,0),'reserved',coalesce(r.reserved,0)+private.ventas_reservado(p_company,n.item_id),
    'free',case when n.stock_infinito then n.required else greatest(0,coalesce(sl.usable,0)-coalesce(r.reserved,0)-private.ventas_reservado(p_company,n.item_id)) end,
    'locations',coalesce(sl.locations,'[]'::jsonb)) order by n.item_name)
    into v_lines
  from (
    select i.empresa_id,i.id item_id,i.codigo item_code,i.nombre item_name,
      i.tipo_item,i.usa_lotes,i.stock_infinito,u.simbolo unit_symbol,
      round(sum(l.cantidad)*p_quantity/v_formula.cantidad_base,6) required
    from public.produccion_formulas_lineas l
    join public.stock_items i on i.empresa_id=l.empresa_id and i.id=l.componente_id
    join public.stock_unidades u on u.empresa_id=i.empresa_id and u.id=i.unidad_id
    where l.empresa_id=p_company and l.producto_id=p_product
    group by i.empresa_id,i.id,u.simbolo
  ) n
  left join lateral (
    select sum(b.cantidad) physical from public.stock_saldos b
    where b.empresa_id=p_company and b.item_id=n.item_id
  ) b on true
  left join lateral (
    select sum(a.cantidad) reserved from public.produccion_reservas_ubicaciones a
    join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
    where a.empresa_id=p_company and a.componente_id=n.item_id
      and j.estado in ('pendiente','en_proceso')
  ) r on true
  left join lateral (
    select sum(s.cantidad) usable,
      jsonb_agg(jsonb_build_object(
        'warehouse_id',s.deposito_id,'warehouse_name',s.warehouse_name,
        'lot_code',s.lote_codigo,'expires_on',s.vencimiento,
        'physical',s.cantidad,'reserved',coalesce(ar.reserved,0),
        'free',greatest(0,s.cantidad-coalesce(ar.reserved,0)))
        order by s.vencimiento asc nulls last,s.warehouse_name,s.lote_codigo) locations
    from (
      select sb.deposito_id,w.nombre warehouse_name,
        null::uuid lote_id,null::text lote_codigo,null::date vencimiento,sb.cantidad
      from public.stock_saldos sb
      join public.stock_depositos w on w.empresa_id=sb.empresa_id
        and w.id=sb.deposito_id and w.activo
      where sb.empresa_id=p_company and sb.item_id=n.item_id
        and not n.usa_lotes and sb.cantidad>0
      union all
      select lb.deposito_id,w.nombre,lb.lote_id,l.codigo,l.vencimiento,lb.cantidad
      from public.stock_lotes_saldos lb
      join public.stock_lotes l on l.empresa_id=lb.empresa_id
        and l.item_id=lb.item_id and l.id=lb.lote_id
      join public.stock_depositos w on w.empresa_id=lb.empresa_id
        and w.id=lb.deposito_id and w.activo
      where lb.empresa_id=p_company and lb.item_id=n.item_id
        and n.usa_lotes and lb.cantidad>0
        and (l.vencimiento is null or l.vencimiento>=v_today)
    ) s
    left join lateral (
      select sum(a.cantidad) reserved from public.produccion_reservas_ubicaciones a
      join public.produccion_ordenes j on j.empresa_id=a.empresa_id and j.id=a.orden_id
      where a.empresa_id=p_company and a.componente_id=n.item_id
        and a.deposito_id=s.deposito_id
        and a.lote_id is not distinct from s.lote_id
        and j.estado in ('pendiente','en_proceso')
    ) ar on true
  ) sl on true;
  return jsonb_build_object('product_id',p_product,'quantity',p_quantity,
    'formula_version',v_formula.version,'lines',coalesce(v_lines,'[]'::jsonb));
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
      coalesce(r.reservado,0)+private.ventas_reservado(p_empresa,i.id) reservado,coalesce(s.ubicaciones,'[]'::jsonb) ubicaciones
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

-- ---------- Reglas de lectura y permisos ----------
drop policy ventas_clientes_read on public.ventas_clientes;
create policy ventas_clientes_read on public.ventas_clientes
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes', 'ver'))
    and (vendedor_id is null or vendedor_id = (select auth.uid())
      or (select private.has_permission(ventas_clientes.empresa_id, 'ventas_de_todos', 'ver'))));

drop policy ventas_clientes_update on public.ventas_clientes;
create policy ventas_clientes_update on public.ventas_clientes
  as permissive for update to authenticated
  using ((select private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes', 'editar'))
    and (vendedor_id is null or vendedor_id = (select auth.uid())
      or (select private.has_permission(ventas_clientes.empresa_id, 'ventas_de_todos', 'ver'))))
  with check ((select private.has_permission(ventas_clientes.empresa_id, 'ventas_clientes', 'editar'))
    and (vendedor_id is null or vendedor_id = (select auth.uid())
      or (select private.has_permission(ventas_clientes.empresa_id, 'ventas_de_todos', 'ver'))));

-- El límite de crédito no se lee directo: lo da ventas_situacion_cliente a quien tiene permiso.
do $$
begin
  revoke select on table public.ventas_clientes from authenticated;
  execute (select format('grant select (%s) on table public.ventas_clientes to authenticated', string_agg(quote_ident(attname), ', ' order by attnum))
    from pg_attribute where attrelid = 'public.ventas_clientes'::regclass and attnum > 0 and not attisdropped and attname <> 'limite_credito');
end $$;

create policy ventas_clientes_tipos_read on public.ventas_clientes_tipos
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_clientes_tipos.empresa_id, 'ventas_clientes', 'ver')));
create policy ventas_clientes_listas_read on public.ventas_clientes_listas
  as permissive for select to authenticated
  using (exists (select 1 from public.ventas_clientes c
    where c.empresa_id = ventas_clientes_listas.empresa_id and c.id = ventas_clientes_listas.cliente_id));
create policy ventas_pedidos_read on public.ventas_pedidos
  as permissive for select to authenticated
  using ((select private.has_permission(ventas_pedidos.empresa_id, 'ventas_pedidos', 'ver'))
    and (autor_id = (select auth.uid()) or vendedor_id = (select auth.uid())
      or (select private.has_permission(ventas_pedidos.empresa_id, 'ventas_de_todos', 'ver'))));
create policy ventas_pedidos_lineas_read on public.ventas_pedidos_lineas
  as permissive for select to authenticated
  using (exists (select 1 from public.ventas_pedidos p
    where p.empresa_id = ventas_pedidos_lineas.empresa_id and p.id = ventas_pedidos_lineas.pedido_id));
create policy ventas_pedidos_estados_read on public.ventas_pedidos_estados
  as permissive for select to authenticated
  using (exists (select 1 from public.ventas_pedidos p
    where p.empresa_id = ventas_pedidos_estados.empresa_id and p.id = ventas_pedidos_estados.pedido_id));
create policy ventas_pedidos_fabricaciones_read on public.ventas_pedidos_fabricaciones
  as permissive for select to authenticated
  using (exists (select 1 from public.ventas_pedidos p
    where p.empresa_id = ventas_pedidos_fabricaciones.empresa_id and p.id = ventas_pedidos_fabricaciones.pedido_id));

do $$
declare v_tabla text; v_funcion regprocedure;
begin
  foreach v_tabla in array array['ventas_clientes_tipos', 'ventas_clientes_listas', 'ventas_pedidos', 'ventas_pedidos_lineas',
    'ventas_pedidos_estados', 'ventas_pedidos_fabricaciones'] loop
    execute format('alter table public.%I enable row level security', v_tabla);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', v_tabla);
    execute format('grant truncate, references, trigger, maintain on table public.%I to service_role', v_tabla);
    execute format('grant select on table public.%I to authenticated', v_tabla);
  end loop;
  -- Funciones nuevas o recreadas: cerradas para todos y abiertas solo las de la aplicación, con sesión.
  for v_funcion in select p.oid from pg_proc p
    where (p.pronamespace = 'public'::regnamespace and (p.proname like 'ventas\_%' or p.proname in ('create_quote', 'erp_sale_prices')))
      or (p.pronamespace = 'private'::regnamespace and (p.proname like 'ventas\_%' or p.proname in ('leer_numero', 'leer_uuid',
        'documento_normalizado', 'puede_autorizar_ventas', 'nombre_de_usuario', 'lista_vigente', 'precio_en_lista', 'precio_habitual',
        'stock_utilizable', 'produccion_reservado', 'sale_resolve_price'))) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
    if (select pronamespace from pg_proc where oid = v_funcion) = 'public'::regnamespace then
      execute format('grant execute on function %s to authenticated', v_funcion);
    end if;
  end loop;
end $$;

commit;
