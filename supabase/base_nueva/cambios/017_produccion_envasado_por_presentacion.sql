-- 017 · Envasado con stock por presentación.
-- Lo que sale de una fórmula queda «a granel». La operación «Envasar» descuenta ese granel (y los
-- materiales de cada presentación, como el envase vacío) e ingresa unidades de cada presentación.
-- Cada presentación es un producto terminado con su propia fórmula, así que ventas, remitos,
-- costos y disponibilidad funcionan sin cambios. Es opcional: sin presentaciones nada cambia.
begin;

alter table public.produccion_tipos_envase add column item_envase_id uuid;
alter table public.produccion_tipos_envase add constraint produccion_tipos_envase_item_envase_fkey
  foreign key (empresa_id, item_envase_id) references public.stock_items (empresa_id, id);

-- Las presentaciones apuntan al tipo de envase por empresa e id.
alter table public.produccion_tipos_envase
  add constraint produccion_tipos_envase_empresa_id_017_key unique (empresa_id, id);

create table public.produccion_presentaciones (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  granel_id uuid not null,
  tipo_envase_id uuid not null,
  producto_id uuid not null,
  contenido numeric(18,6) not null check (contenido > 0),
  creado_en timestamptz not null default clock_timestamp(),
  autor_id uuid not null,
  constraint produccion_presentaciones_pkey primary key (id),
  constraint produccion_presentaciones_empresa_id_id_key unique (empresa_id, id),
  constraint produccion_presentaciones_granel_tipo_key unique (empresa_id, granel_id, tipo_envase_id),
  constraint produccion_presentaciones_producto_key unique (empresa_id, producto_id),
  constraint produccion_presentaciones_distintos check (granel_id <> producto_id),
  constraint produccion_presentaciones_granel_fkey foreign key (empresa_id, granel_id)
    references public.stock_items (empresa_id, id),
  constraint produccion_presentaciones_producto_fkey foreign key (empresa_id, producto_id)
    references public.stock_items (empresa_id, id),
  constraint produccion_presentaciones_tipo_fkey foreign key (empresa_id, tipo_envase_id)
    references public.produccion_tipos_envase (empresa_id, id)
);

create table public.produccion_envasados (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  numero bigint not null,
  solicitud_id uuid not null,
  solicitud_datos jsonb not null,
  granel_id uuid not null,
  orden_id uuid,
  deposito_origen_id uuid not null,
  deposito_destino_id uuid not null,
  lote_codigo text,
  granel_envasado numeric(18,6) not null check (granel_envasado > 0),
  merma numeric(18,6) not null default 0 check (merma >= 0),
  costo_total numeric(18,2),
  nota text not null check (char_length(nota) between 3 and 300),
  estado text not null default 'registrado' check (estado in ('registrado', 'anulado')),
  motivo_anulacion text,
  anulado_en timestamptz,
  autor_id uuid not null,
  creado_en timestamptz not null default clock_timestamp(),
  constraint produccion_envasados_pkey primary key (id),
  constraint produccion_envasados_empresa_id_id_key unique (empresa_id, id),
  constraint produccion_envasados_solicitud_key unique (empresa_id, solicitud_id),
  constraint produccion_envasados_numero_key unique (empresa_id, numero),
  constraint produccion_envasados_anulacion check ((estado = 'anulado') = (anulado_en is not null)),
  constraint produccion_envasados_granel_fkey foreign key (empresa_id, granel_id)
    references public.stock_items (empresa_id, id),
  constraint produccion_envasados_orden_fkey foreign key (empresa_id, orden_id)
    references public.produccion_ordenes (empresa_id, id),
  constraint produccion_envasados_origen_fkey foreign key (empresa_id, deposito_origen_id)
    references public.stock_depositos (empresa_id, id),
  constraint produccion_envasados_destino_fkey foreign key (empresa_id, deposito_destino_id)
    references public.stock_depositos (empresa_id, id)
);
create index produccion_envasados_orden_idx on public.produccion_envasados (empresa_id, orden_id);
create index produccion_envasados_granel_idx on public.produccion_envasados (empresa_id, granel_id);

create table public.produccion_envasados_lineas (
  empresa_id uuid not null,
  envasado_id uuid not null,
  linea integer not null check (linea >= 1),
  tipo text not null check (tipo in ('salida', 'consumo')),
  item_id uuid not null,
  deposito_id uuid not null,
  lote_codigo text,
  cantidad numeric(18,6) not null check (cantidad > 0),
  costo_unitario numeric(18,2),
  constraint produccion_envasados_lineas_pkey primary key (empresa_id, envasado_id, linea),
  constraint produccion_envasados_lineas_envasado_fkey foreign key (empresa_id, envasado_id)
    references public.produccion_envasados (empresa_id, id),
  constraint produccion_envasados_lineas_item_fkey foreign key (empresa_id, item_id)
    references public.stock_items (empresa_id, id)
);

-- Sin políticas ni permisos de lectura: todo pasa por las funciones, que validan y ocultan costos.
alter table public.produccion_presentaciones enable row level security;
alter table public.produccion_envasados enable row level security;
alter table public.produccion_envasados_lineas enable row level security;
revoke all on table public.produccion_presentaciones from public, anon, authenticated, service_role;
revoke all on table public.produccion_envasados from public, anon, authenticated, service_role;
revoke all on table public.produccion_envasados_lineas from public, anon, authenticated, service_role;
grant truncate, references, trigger, maintain on table public.produccion_presentaciones to service_role;
grant truncate, references, trigger, maintain on table public.produccion_envasados to service_role;
grant truncate, references, trigger, maintain on table public.produccion_envasados_lineas to service_role;

comment on table public.produccion_presentaciones is 'Qué producto terminado resulta de envasar un granel en cada tipo de envase.';
comment on table public.produccion_envasados is 'Operaciones de envasado: granel consumido, merma y estado.';
comment on table public.produccion_envasados_lineas is 'Movimientos de cada envasado: presentaciones ingresadas y materiales consumidos.';

-- Cambiar la capacidad de un envase ya usado dejaría mal el contenido de sus presentaciones.
create or replace function private.produccion_proteger_tipo_envase()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if (new.capacidad <> old.capacidad or new.unidad_id <> old.unidad_id) and exists (
    select 1 from public.produccion_presentaciones p
    where p.empresa_id = old.empresa_id and p.tipo_envase_id = old.id) then
    raise exception 'Este envase ya tiene presentaciones: creá un envase nuevo en lugar de cambiar su capacidad';
  end if;
  return new;
end; $function$;
create trigger produccion_tipos_envase_proteger before update on public.produccion_tipos_envase
  for each row execute function private.produccion_proteger_tipo_envase();

create or replace function public.produccion_asignar_envase_vacio(p_empresa uuid, p_tipo uuid, p_item uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'produccion_envasado', 'editar') then
    raise exception 'Sin permiso para gestionar envases' using errcode = '42501';
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa está suspendida'; end if;
  if p_item is not null and not exists (select 1 from public.stock_items
    where empresa_id = p_empresa and id = p_item and activo and tipo_item in ('insumo', 'materia_prima')) then
    raise exception 'El envase vacío tiene que ser un insumo o material activo';
  end if;
  update public.produccion_tipos_envase set item_envase_id = p_item
    where empresa_id = p_empresa and id = p_tipo;
  if not found then raise exception 'Envase inexistente'; end if;
end; $function$;

create or replace function public.produccion_crear_presentaciones(p_empresa uuid, p_granel uuid, p_tipos uuid[])
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare
  v_granel public.stock_items%rowtype;
  v_tipo public.produccion_tipos_envase%rowtype;
  v_id uuid;
  v_unidad uuid;
  v_producto uuid;
  v_base text;
  v_codigo text;
  v_intento integer;
  v_creadas integer := 0;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'items', 'crear')
    or not private.has_permission(p_empresa, 'produccion_envasado', 'editar')
    or not private.has_permission(p_empresa, 'produccion_formulas', 'editar') then
    raise exception 'Necesitás permiso para crear ítems, fórmulas y editar envases' using errcode = '42501';
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa está suspendida'; end if;
  if coalesce(cardinality(p_tipos), 0) not between 1 and 40 then
    raise exception 'Elegí entre 1 y 40 envases';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'presentaciones:' || p_empresa::text || p_granel::text, 0));
  select * into v_granel from public.stock_items
    where empresa_id = p_empresa and id = p_granel and activo and not archivado;
  if not found or v_granel.tipo_item not in ('semielaborado', 'producto_terminado') or v_granel.stock_infinito then
    raise exception 'Elegí un producto o semielaborado activo y con stock controlado';
  end if;
  if exists (select 1 from public.produccion_presentaciones where empresa_id = p_empresa and producto_id = p_granel) then
    raise exception 'Una presentación no se puede volver a envasar';
  end if;
  select id into v_unidad from public.stock_unidades
    where empresa_id = p_empresa and magnitud = 'cantidad' and activo order by (codigo = 'un') desc, nombre limit 1;
  if v_unidad is null then
    raise exception 'Creá una unidad de cantidad (por ejemplo «Unidad») para contar envases';
  end if;

  foreach v_id in array p_tipos loop
    select * into v_tipo from public.produccion_tipos_envase
      where empresa_id = p_empresa and id = v_id and activo for share;
    if not found then raise exception 'Envase inexistente o inactivo'; end if;
    continue when exists (select 1 from public.produccion_presentaciones
      where empresa_id = p_empresa and granel_id = p_granel and tipo_envase_id = v_id);
    if v_tipo.unidad_id <> v_granel.unidad_id then
      raise exception 'El envase «%» usa otra unidad que el producto a granel', v_tipo.nombre;
    end if;
    v_base := left(v_granel.codigo, 36) || '-'
      || regexp_replace(regexp_replace(v_tipo.capacidad::text, '0+$', ''), '\.$', '');
    v_codigo := v_base;
    v_intento := 1;
    while exists (select 1 from public.stock_items where empresa_id = p_empresa and lower(codigo) = lower(v_codigo)) loop
      v_intento := v_intento + 1;
      v_codigo := v_base || '-' || v_intento;
    end loop;
    insert into public.stock_items (empresa_id, codigo, nombre, tipo_item, categoria_id, unidad_id, usa_lotes)
      values (p_empresa, v_codigo, left(v_granel.nombre || ' · ' || v_tipo.nombre, 160), 'producto_terminado',
        v_granel.categoria_id, v_unidad, v_granel.usa_lotes)
      returning id into v_producto;
    insert into public.produccion_formulas (empresa_id, producto_id, cantidad_base)
      values (p_empresa, v_producto, 1);
    insert into public.produccion_formulas_lineas (empresa_id, producto_id, componente_id, cantidad)
      values (p_empresa, v_producto, p_granel, v_tipo.capacidad);
    if v_tipo.item_envase_id is not null and v_tipo.item_envase_id <> p_granel then
      insert into public.produccion_formulas_lineas (empresa_id, producto_id, componente_id, cantidad)
        values (p_empresa, v_producto, v_tipo.item_envase_id, 1);
    end if;
    insert into public.produccion_presentaciones (empresa_id, granel_id, tipo_envase_id, producto_id, contenido, autor_id)
      values (p_empresa, p_granel, v_id, v_producto, v_tipo.capacidad, auth.uid());
    v_creadas := v_creadas + 1;
  end loop;
  return v_creadas;
end; $function$;

/*
 * p_lineas: [{"presentacion_id": "...", "unidades": "15"}]. Todo o nada; repetir la misma
 * solicitud devuelve el mismo envasado sin volver a mover stock.
 */
create or replace function public.produccion_envasar(
  p_empresa uuid, p_granel uuid, p_orden uuid, p_deposito_origen uuid, p_deposito_destino uuid,
  p_lote text, p_lineas jsonb, p_merma numeric, p_nota text, p_solicitud uuid)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
declare
  v_datos jsonb;
  v_previo public.produccion_envasados%rowtype;
  v_granel public.stock_items%rowtype;
  v_orden public.produccion_ordenes%rowtype;
  v_lote text := nullif(btrim(coalesce(p_lote, '')), '');
  v_vence date;
  v_nota text := btrim(coalesce(p_nota, ''));
  v_linea record;
  v_material record;
  v_envasado uuid := gen_random_uuid();
  v_numero bigint;
  v_total numeric := 0;
  v_usado numeric;
  v_costo_granel numeric;
  v_costo numeric;
  v_costo_envases numeric;
  v_costo_total numeric := 0;
  v_n integer := 0;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'produccion_envasado', 'crear')
    or not private.has_permission(p_empresa, 'stock', 'crear') then
    raise exception 'Sin permiso para envasar' using errcode = '42501';
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa está suspendida'; end if;
  if p_solicitud is null or p_merma is null or p_merma < 0 or p_merma >= 1000000000000
    or p_merma <> round(p_merma, 6) or char_length(v_nota) not between 3 and 300
    or coalesce(jsonb_typeof(p_lineas), '') <> 'array' or jsonb_array_length(p_lineas) not between 1 and 40 then
    raise exception 'Datos de envasado inválidos';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lineas) l
    where coalesce(l->>'unidades', '') !~ '^[0-9]{1,9}$' or (l->>'unidades')::numeric < 1
      or coalesce(l->>'presentacion_id', '') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$')
    or (select count(distinct l->>'presentacion_id') <> count(*) from jsonb_array_elements(p_lineas) l) then
    raise exception 'Indicá unidades enteras y sin repetir presentaciones';
  end if;

  v_datos := jsonb_build_object('granel', p_granel, 'orden', p_orden, 'origen', p_deposito_origen,
    'destino', p_deposito_destino, 'lote', v_lote, 'lineas', p_lineas, 'merma', p_merma, 'nota', v_nota);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('envasado:' || p_empresa::text || p_solicitud::text, 0));
  select * into v_previo from public.produccion_envasados
    where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.solicitud_datos <> v_datos or v_previo.autor_id <> auth.uid() then
      raise exception 'La solicitud ya se usó con otros datos';
    end if;
    return v_previo.id;
  end if;
  -- Mismo cerrojo que los movimientos de stock: evita que dos envasados tomen el mismo granel.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('production-reservations:' || p_empresa::text, 0));

  select * into v_granel from public.stock_items where empresa_id = p_empresa and id = p_granel and activo;
  if not found or v_granel.stock_infinito then raise exception 'Producto a granel inexistente o inactivo'; end if;
  if (select count(*) from jsonb_array_elements(p_lineas) l join public.produccion_presentaciones p
      on p.empresa_id = p_empresa and p.id = (l->>'presentacion_id')::uuid and p.granel_id = p_granel)
    <> jsonb_array_length(p_lineas) then
    raise exception 'Hay una presentación que no corresponde a este producto';
  end if;

  select sum((l->>'unidades')::numeric * p.contenido) into v_total
    from jsonb_array_elements(p_lineas) l join public.produccion_presentaciones p
      on p.empresa_id = p_empresa and p.id = (l->>'presentacion_id')::uuid;

  if p_orden is not null then
    select * into v_orden from public.produccion_ordenes where empresa_id = p_empresa and id = p_orden for update;
    if not found or v_orden.producto_id <> p_granel or v_orden.estado <> 'terminada' then
      raise exception 'La orden tiene que estar terminada y ser del mismo producto';
    end if;
    select coalesce(sum(granel_envasado + merma), 0) into v_usado from public.produccion_envasados
      where empresa_id = p_empresa and orden_id = p_orden and estado = 'registrado';
    if v_usado + v_total + p_merma > v_orden.cantidad_real then
      raise exception 'La orden % produjo % y ya se envasaron %: no alcanza para %',
        v_orden.numero, v_orden.cantidad_real::float8, v_usado::float8, (v_total + p_merma)::float8;
    end if;
    v_lote := coalesce(v_lote, v_orden.producto_lote);
  end if;

  if v_granel.usa_lotes then
    if v_lote is null then raise exception 'Indicá el lote del producto a granel'; end if;
    select vencimiento into v_vence from public.stock_lotes
      where empresa_id = p_empresa and item_id = p_granel and lower(codigo) = lower(v_lote);
  else
    v_lote := null;
  end if;

  begin
    select f.costo_estimado / nullif(f.cantidad, 0) into v_costo_granel
      from public.produccion_fabricaciones f where f.empresa_id = p_empresa and f.id = v_orden.fabricacion_id;
    v_costo_granel := coalesce(v_costo_granel, private.production_unit_cost(p_empresa, p_granel));
  exception when others then v_costo_granel := null;
  end;

  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'envasado')
    on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'envasado' returning proximo_numero - 1 into v_numero;

  insert into public.produccion_envasados (id, empresa_id, numero, solicitud_id, solicitud_datos, granel_id,
    orden_id, deposito_origen_id, deposito_destino_id, lote_codigo, granel_envasado, merma, nota, autor_id)
  values (v_envasado, p_empresa, v_numero, p_solicitud, v_datos, p_granel, p_orden, p_deposito_origen,
    p_deposito_destino, v_lote, v_total, p_merma, v_nota, auth.uid());

  -- Granel: una sola salida con lo envasado más la merma.
  v_n := 1;
  perform public.post_stock_operation(p_empresa, p_granel, p_deposito_origen, null, 'egreso', v_total + p_merma,
    'Envasado Nº ' || v_numero, md5(p_solicitud::text || ':granel')::uuid, v_lote, null);
  insert into public.produccion_envasados_lineas
    values (p_empresa, v_envasado, v_n, 'consumo', p_granel, p_deposito_origen, v_lote, v_total + p_merma, v_costo_granel);

  -- Envases vacíos y demás materiales de cada presentación, sumados por material.
  for v_material in
    select f.componente_id as item_id, i.nombre, i.usa_lotes,
      round(sum(f.cantidad * (l->>'unidades')::numeric / c.cantidad_base), 6) as cantidad
    from jsonb_array_elements(p_lineas) l
    join public.produccion_presentaciones p on p.empresa_id = p_empresa and p.id = (l->>'presentacion_id')::uuid
    join public.produccion_formulas c on c.empresa_id = p_empresa and c.producto_id = p.producto_id
    join public.produccion_formulas_lineas f on f.empresa_id = p_empresa and f.producto_id = p.producto_id
      and f.componente_id <> p_granel
    join public.stock_items i on i.empresa_id = p_empresa and i.id = f.componente_id
    group by f.componente_id, i.nombre, i.usa_lotes
    order by i.nombre
  loop
    if v_material.usa_lotes then
      raise exception '«%» se sigue por lotes y todavía no se puede descontar al envasar', v_material.nombre;
    end if;
    v_n := v_n + 1;
    perform public.post_stock_operation(p_empresa, v_material.item_id, p_deposito_origen, null, 'egreso',
      v_material.cantidad, 'Envasado Nº ' || v_numero,
      md5(p_solicitud::text || ':material:' || v_material.item_id::text)::uuid, null, null);
    begin
      v_costo := private.production_unit_cost(p_empresa, v_material.item_id);
    exception when others then v_costo := null;
    end;
    insert into public.produccion_envasados_lineas
      values (p_empresa, v_envasado, v_n, 'consumo', v_material.item_id, p_deposito_origen, null,
        v_material.cantidad, v_costo);
  end loop;

  -- Ingreso de cada presentación, con su costo: granel (incluida la merma) más sus materiales.
  for v_linea in
    select p.producto_id, p.contenido, (l->>'unidades')::numeric as unidades, i.usa_lotes, c.cantidad_base
    from jsonb_array_elements(p_lineas) l
    join public.produccion_presentaciones p on p.empresa_id = p_empresa and p.id = (l->>'presentacion_id')::uuid
    join public.stock_items i on i.empresa_id = p_empresa and i.id = p.producto_id
    left join public.produccion_formulas c on c.empresa_id = p_empresa and c.producto_id = p.producto_id
    order by p.contenido desc
  loop
    if v_linea.cantidad_base is null then raise exception 'Una presentación perdió su fórmula'; end if;
    begin
      select coalesce(sum(f.cantidad * private.production_unit_cost(p_empresa, f.componente_id)), 0)
        / v_linea.cantidad_base into v_costo_envases
      from public.produccion_formulas_lineas f
      where f.empresa_id = p_empresa and f.producto_id = v_linea.producto_id and f.componente_id <> p_granel;
    exception when others then v_costo_envases := null;
    end;
    v_costo := round(v_costo_granel * v_linea.contenido * (1 + p_merma / v_total) + v_costo_envases, 2);
    v_costo_total := v_costo_total + v_costo * v_linea.unidades;
    v_n := v_n + 1;
    perform public.post_stock_operation(p_empresa, v_linea.producto_id, p_deposito_destino, null, 'ingreso',
      v_linea.unidades, 'Envasado Nº ' || v_numero,
      md5(p_solicitud::text || ':salida:' || v_linea.producto_id::text)::uuid,
      case when v_linea.usa_lotes then v_lote end, case when v_linea.usa_lotes then v_vence end);
    insert into public.produccion_envasados_lineas
      values (p_empresa, v_envasado, v_n, 'salida', v_linea.producto_id, p_deposito_destino,
        case when v_linea.usa_lotes then v_lote end, v_linea.unidades, v_costo);
  end loop;

  update public.produccion_envasados set costo_total = v_costo_total where id = v_envasado;
  return v_envasado;
end; $function$;

create or replace function public.produccion_anular_envasado(p_empresa uuid, p_envasado uuid, p_motivo text)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_envasado public.produccion_envasados%rowtype;
  v_linea record;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'produccion_envasado', 'eliminar')
    or not private.has_permission(p_empresa, 'stock', 'crear') then
    raise exception 'Sin permiso para anular envasados' using errcode = '42501';
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa está suspendida'; end if;
  if char_length(v_motivo) not between 5 and 300 then raise exception 'Indicá el motivo (5 caracteres o más)'; end if;
  select * into v_envasado from public.produccion_envasados
    where empresa_id = p_empresa and id = p_envasado for update;
  if not found then raise exception 'Envasado inexistente'; end if;
  if v_envasado.estado = 'anulado' then return; end if;

  -- Primero salen las presentaciones: si ya se usaron, no se anula nada.
  for v_linea in
    select l.*, i.nombre, i.stock_infinito from public.produccion_envasados_lineas l
    join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
    where l.empresa_id = p_empresa and l.envasado_id = p_envasado
    order by (l.tipo = 'salida') desc, l.linea
  loop
    if v_linea.tipo = 'salida' and coalesce((select s.cantidad from public.stock_saldos s
      where s.empresa_id = p_empresa and s.item_id = v_linea.item_id and s.deposito_id = v_linea.deposito_id), 0)
      < v_linea.cantidad then
      raise exception 'Ya se usaron unidades de «%»: no se puede anular este envasado', v_linea.nombre;
    end if;
    perform public.post_stock_operation(p_empresa, v_linea.item_id, v_linea.deposito_id, null,
      case when v_linea.tipo = 'salida' then 'egreso' else 'ingreso' end, v_linea.cantidad,
      'Anulación de envasado Nº ' || v_envasado.numero,
      md5(p_envasado::text || ':anular:' || v_linea.linea)::uuid, v_linea.lote_codigo, null);
  end loop;

  update public.produccion_envasados set estado = 'anulado', anulado_en = clock_timestamp(),
    motivo_anulacion = v_motivo where id = p_envasado;
end; $function$;

/* Presentaciones de un producto a granel, con su existencia y los envases que se pueden sumar. */
create or replace function public.produccion_presentaciones_de(p_empresa uuid, p_granel uuid)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not (private.has_permission(p_empresa, 'produccion_envasado', 'ver')
    or private.has_permission(p_empresa, 'produccion_ordenes', 'ver')) then
    raise exception 'Sin permiso para ver envasados' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'granel', (select jsonb_build_object('id', i.id, 'nombre', i.nombre, 'unidad', u.simbolo, 'usa_lotes', i.usa_lotes,
        'saldos', coalesce((select jsonb_object_agg(s.deposito_id, s.cantidad) from public.stock_saldos s
          where s.empresa_id = i.empresa_id and s.item_id = i.id), '{}'::jsonb))
      from public.stock_items i join public.stock_unidades u on u.empresa_id = i.empresa_id and u.id = i.unidad_id
      where i.empresa_id = p_empresa and i.id = p_granel),
    'presentaciones', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'producto_id', p.producto_id,
        'tipo_envase_id', p.tipo_envase_id, 'codigo', i.codigo, 'nombre', i.nombre, 'envase', t.nombre,
        'contenido', p.contenido, 'unidades', coalesce((select sum(s.cantidad) from public.stock_saldos s
          where s.empresa_id = p.empresa_id and s.item_id = p.producto_id), 0))
        order by p.contenido desc)
      from public.produccion_presentaciones p
      join public.stock_items i on i.empresa_id = p.empresa_id and i.id = p.producto_id
      join public.produccion_tipos_envase t on t.empresa_id = p.empresa_id and t.id = p.tipo_envase_id
      where p.empresa_id = p_empresa and p.granel_id = p_granel), '[]'::jsonb));
end; $function$;

/* Stock agrupado: granel, unidades por presentación y total equivalente. */
create or replace function public.stock_familias_presentacion(p_empresa uuid, p_busqueda text, p_pagina integer)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_resultado jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'stock_saldos', 'ver') then
    raise exception 'Sin permiso para ver existencias' using errcode = '42501';
  end if;
  with familias as (
    select i.id, i.codigo, i.nombre, u.simbolo, count(*) over () as total
    from public.stock_items i
    join public.stock_unidades u on u.empresa_id = i.empresa_id and u.id = i.unidad_id
    where i.empresa_id = p_empresa
      and exists (select 1 from public.produccion_presentaciones p where p.empresa_id = i.empresa_id and p.granel_id = i.id)
      and (btrim(coalesce(p_busqueda, '')) = ''
        or strpos(lower(i.nombre || ' ' || i.codigo), lower(btrim(p_busqueda))) > 0)
    order by i.nombre, i.id
    limit 25 offset greatest(coalesce(p_pagina, 0), 0) * 25
  ), detalle as (
    select f.id, f.codigo, f.nombre, f.simbolo, f.total,
      coalesce((select sum(s.cantidad) from public.stock_saldos s where s.empresa_id = p_empresa and s.item_id = f.id), 0) as granel,
      (select jsonb_agg(jsonb_build_object('producto_id', p.producto_id, 'nombre', t.nombre, 'codigo', i.codigo,
          'contenido', p.contenido, 'unidades', coalesce(e.unidades, 0)) order by p.contenido desc)
        from public.produccion_presentaciones p
        join public.stock_items i on i.empresa_id = p.empresa_id and i.id = p.producto_id
        join public.produccion_tipos_envase t on t.empresa_id = p.empresa_id and t.id = p.tipo_envase_id
        left join lateral (select sum(s.cantidad) as unidades from public.stock_saldos s
          where s.empresa_id = p.empresa_id and s.item_id = p.producto_id) e on true
        where p.empresa_id = p_empresa and p.granel_id = f.id) as presentaciones
    from familias f
  )
  select jsonb_build_object('total', coalesce(max(total), 0), 'filas', coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'codigo', codigo, 'nombre', nombre, 'unidad', simbolo, 'granel', granel,
      'presentaciones', presentaciones,
      'envasado', (select coalesce(sum((x->>'contenido')::numeric * (x->>'unidades')::numeric), 0)
        from jsonb_array_elements(presentaciones) x)) order by nombre, id), '[]'::jsonb))
    into v_resultado from detalle;
  return v_resultado;
end; $function$;

create or replace function public.produccion_envasados_pagina(p_empresa uuid, p_granel uuid, p_pagina integer)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not (private.has_permission(p_empresa, 'produccion_envasado', 'ver')
    or private.has_permission(p_empresa, 'produccion_ordenes', 'ver')) then
    raise exception 'Sin permiso para ver envasados' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.produccion_envasados e
      where e.empresa_id = p_empresa and (p_granel is null or e.granel_id = p_granel)),
    'filas', coalesce((select jsonb_agg(x.fila order by x.numero desc) from (
      select e.numero, jsonb_build_object('id', e.id, 'numero', e.numero, 'creado_en', e.creado_en,
        'estado', e.estado, 'orden', o.numero, 'granel', g.nombre, 'envasado', e.granel_envasado, 'merma', e.merma,
        'unidad', u.simbolo,
        'detalle', (select string_agg(l.cantidad::float8 || ' × ' || i.nombre, ' · ' order by l.linea)
          from public.produccion_envasados_lineas l
          join public.stock_items i on i.empresa_id = l.empresa_id and i.id = l.item_id
          where l.empresa_id = e.empresa_id and l.envasado_id = e.id and l.tipo = 'salida')) as fila
      from public.produccion_envasados e
      join public.stock_items g on g.empresa_id = e.empresa_id and g.id = e.granel_id
      join public.stock_unidades u on u.empresa_id = g.empresa_id and u.id = g.unidad_id
      left join public.produccion_ordenes o on o.empresa_id = e.empresa_id and o.id = e.orden_id
      where e.empresa_id = p_empresa and (p_granel is null or e.granel_id = p_granel)
      order by e.numero desc limit 10 offset greatest(coalesce(p_pagina, 0), 0) * 10) x), '[]'::jsonb));
end; $function$;

revoke all on function private.produccion_proteger_tipo_envase() from public, anon, authenticated, service_role;
revoke all on function public.produccion_asignar_envase_vacio(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.produccion_crear_presentaciones(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.produccion_envasar(uuid, uuid, uuid, uuid, uuid, text, jsonb, numeric, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.produccion_anular_envasado(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.produccion_presentaciones_de(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.stock_familias_presentacion(uuid, text, integer) from public, anon, authenticated, service_role;
revoke all on function public.produccion_envasados_pagina(uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.produccion_asignar_envase_vacio(uuid, uuid, uuid) to authenticated;
grant execute on function public.produccion_crear_presentaciones(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.produccion_envasar(uuid, uuid, uuid, uuid, uuid, text, jsonb, numeric, text, uuid) to authenticated;
grant execute on function public.produccion_anular_envasado(uuid, uuid, text) to authenticated;
grant execute on function public.produccion_presentaciones_de(uuid, uuid) to authenticated;
grant execute on function public.stock_familias_presentacion(uuid, text, integer) to authenticated;
grant execute on function public.produccion_envasados_pagina(uuid, uuid, integer) to authenticated;

commit;
