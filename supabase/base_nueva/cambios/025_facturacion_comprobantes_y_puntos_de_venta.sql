-- 025 · Facturación: datos fiscales, puntos de venta, comprobantes y marca de cada venta. Todavía sin conexión con ARCA.
-- Origen: un comprobante sale de un pedido (aunque no se haya entregado) o de una venta directa, por cantidades. Así se factura por
--   partes, por adelantado, o solo una parte de un Presupuesto: el resto sigue siendo Presupuesto.
-- Marca: no se guarda, se calcula. «Facturado» sale únicamente de comprobantes autorizados, y autorizar no está al alcance de
--   ningún usuario: lo hace el servidor con la respuesta de ARCA (sesión 10).
-- Cuenta corriente: la deuda nace en la venta, como hasta ahora. Facturar un Presupuesto agrega el IVA como un «cargo»; una nota de
--   débito agrega su total y una de crédito por importe lo descuenta. Un cargo es una fila de `ventas` sin productos: se cobra igual.
-- Fuente de códigos y validaciones: manual WSFEv1 v4.8 de ARCA, vigente desde el 1/12/2026.
begin;

-- ---------- Permisos ----------
update public.ajustes_permisos_catalogo set acciones = array['ver','crear','editar','gestionar']::text[],
  ayuda = 'Facturas de lo vendido. Editar: datos fiscales y puntos de venta. Gestionar: notas de crédito y de débito.'
  where recurso = 'facturacion';
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
  select r.empresa_id, r.id, 'facturacion', 'gestionar' from public.ajustes_roles r where r.codigo = 'administrador' on conflict do nothing;

-- ---------- Datos nuevos ----------
-- Montos que fija una norma: cambian con una fila nueva, no con el código.
create table private.facturacion_parametros (
  codigo text not null,
  desde date not null,
  valor numeric(18,2) not null,
  fuente text not null,
  constraint facturacion_parametros_pkey primary key (codigo, desde)
);
insert into private.facturacion_parametros(codigo, desde, valor, fuente) values
  ('identificar_consumidor_final', '2026-07-01', 10000000, 'RG ARCA 5866/2026'),
  ('mipyme_minimo', '2026-04-14', 5549862, 'Por prensa: confirmar con el contador');

create table public.facturacion_config (
  empresa_id uuid not null,
  condicion_iva text,
  ingresos_brutos text not null default '',
  inicio_actividades date,
  -- Cuándo conviene facturar: ordena la lista «Por facturar», no obliga.
  momento text not null default 'al_entregar',
  -- Qué significa un producto con IVA 0 en el comprobante.
  iva_cero text not null default 'exento',
  -- Solo cuentan los comprobantes del entorno vigente. Pasar a «real» es de la sesión 17: la aplicación no puede cambiarlo.
  entorno text not null default 'prueba',
  actualizado_en timestamptz not null default clock_timestamp(),
  actualizado_por uuid,
  constraint facturacion_config_pkey primary key (empresa_id),
  constraint facturacion_config_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint facturacion_config_condicion_check check (condicion_iva in ('responsable_inscripto', 'monotributista', 'exento')),
  constraint facturacion_config_ingresos_check check (length(ingresos_brutos) <= 40),
  constraint facturacion_config_momento_check check (momento in ('al_vender', 'al_entregar', 'al_cobrar', 'fin_de_mes')),
  constraint facturacion_config_cero_check check (iva_cero in ('exento', 'no_gravado', 'gravado')),
  constraint facturacion_config_entorno_check check (entorno in ('prueba', 'real'))
);

create table public.facturacion_puntos_venta (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  numero integer not null,
  nombre text not null,
  predeterminado boolean not null default false,
  activo boolean not null default true,
  creado_en timestamptz not null default clock_timestamp(),
  creado_por uuid not null,
  constraint facturacion_puntos_venta_pkey primary key (id),
  constraint facturacion_puntos_venta_empresa_id_key unique (empresa_id, id),
  constraint facturacion_puntos_venta_numero_key unique (empresa_id, numero),
  constraint facturacion_puntos_venta_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint facturacion_puntos_venta_numero_check check (numero between 1 and 99998),
  constraint facturacion_puntos_venta_nombre_check check (length(btrim(nombre)) between 2 and 80),
  constraint facturacion_puntos_venta_predeterminado_check check (activo or not predeterminado)
);
create unique index facturacion_puntos_venta_predeterminado_key on public.facturacion_puntos_venta (empresa_id) where predeterminado;

create table public.facturacion_comprobantes (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  entorno text not null,
  clase text not null,
  letra text not null,
  codigo_arca smallint not null,
  punto_venta_id uuid not null,
  punto_venta integer not null,
  -- El número lo da ARCA: se conoce recién al enviar.
  numero bigint,
  fecha date not null,
  -- pendiente: listo para enviar · enviado: esperando a ARCA · autorizado: tiene CAE · rechazado · descartado: no se envió nunca.
  estado text not null default 'pendiente',
  cliente_id uuid not null,
  pedido_id uuid,
  venta_id uuid,
  vendedor_id uuid not null,
  asociado_id uuid,
  -- cantidades: productos del pedido o la venta · importe: conceptos sueltos (bonificación, intereses, diferencia de precio).
  modo text not null,
  motivo text not null default '',
  emisor jsonb not null,
  receptor jsonb not null,
  neto_gravado numeric(18,2) not null,
  exento numeric(18,2) not null,
  no_gravado numeric(18,2) not null,
  total_impuesto numeric(18,2) not null,
  total numeric(18,2) not null,
  impuestos_detalle jsonb not null,
  -- Cuánto cambia la cuenta del cliente al autorizarse (positivo: debe más).
  suma_a_cuenta numeric(18,2) not null default 0,
  cargo_id uuid,
  aviso_cuenta text,
  cae text,
  cae_vence date,
  respuesta jsonb,
  solicitud_id uuid not null,
  solicitud_datos jsonb not null,
  autor_id uuid not null,
  autor_nombre text not null default '',
  creado_en timestamptz not null default clock_timestamp(),
  enviado_en timestamptz,
  resuelto_en timestamptz,
  descartado_por uuid,
  constraint facturacion_comprobantes_pkey primary key (id),
  constraint facturacion_comprobantes_empresa_id_key unique (empresa_id, id),
  constraint facturacion_comprobantes_solicitud_key unique (empresa_id, solicitud_id),
  constraint facturacion_comprobantes_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint facturacion_comprobantes_punto_fkey foreign key (empresa_id, punto_venta_id) references public.facturacion_puntos_venta (empresa_id, id),
  constraint facturacion_comprobantes_cliente_fkey foreign key (empresa_id, cliente_id) references public.ventas_clientes (empresa_id, id),
  constraint facturacion_comprobantes_pedido_fkey foreign key (empresa_id, pedido_id) references public.ventas_pedidos (empresa_id, id),
  constraint facturacion_comprobantes_venta_fkey foreign key (empresa_id, venta_id) references public.ventas (empresa_id, id),
  constraint facturacion_comprobantes_cargo_fkey foreign key (empresa_id, cargo_id) references public.ventas (empresa_id, id),
  constraint facturacion_comprobantes_asociado_fkey foreign key (empresa_id, asociado_id) references public.facturacion_comprobantes (empresa_id, id),
  constraint facturacion_comprobantes_vendedor_fkey foreign key (vendedor_id) references auth.users (id),
  constraint facturacion_comprobantes_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint facturacion_comprobantes_entorno_check check (entorno in ('prueba', 'real')),
  constraint facturacion_comprobantes_tipo_check check ((clase, letra, codigo_arca) in (
    ('factura', 'A', 1), ('nota_debito', 'A', 2), ('nota_credito', 'A', 3), ('factura', 'B', 6), ('nota_debito', 'B', 7),
    ('nota_credito', 'B', 8), ('factura', 'C', 11), ('nota_debito', 'C', 12), ('nota_credito', 'C', 13))),
  constraint facturacion_comprobantes_origen_check check (num_nonnulls(pedido_id, venta_id) = 1 and (clase = 'factura') = (asociado_id is null)),
  constraint facturacion_comprobantes_modo_check check (modo in ('cantidades', 'importe') and (modo = 'cantidades' or clase <> 'factura')
    and (modo = 'importe' or clase <> 'nota_debito')),
  constraint facturacion_comprobantes_motivo_check check (length(motivo) <= 300 and (clase = 'factura' or length(btrim(motivo)) >= 5)),
  constraint facturacion_comprobantes_importes_check check (neto_gravado >= 0 and exento >= 0 and no_gravado >= 0 and total_impuesto >= 0
    and total > 0 and total = neto_gravado + exento + no_gravado + total_impuesto and jsonb_typeof(impuestos_detalle) = 'array'),
  constraint facturacion_comprobantes_sin_iva_check check (letra <> 'C' or (total_impuesto = 0 and exento = 0 and no_gravado = 0)),
  constraint facturacion_comprobantes_numero_check check (numero between 1 and 99999999 and (estado in ('enviado', 'autorizado')) <= (numero is not null)),
  constraint facturacion_comprobantes_estado_check check (estado in ('pendiente', 'enviado', 'autorizado', 'rechazado', 'descartado')),
  constraint facturacion_comprobantes_cae_check check ((estado = 'autorizado') = (cae is not null) and (cae is null) = (cae_vence is null)
    and cae ~ '^[0-9]{14}$')
);
create unique index facturacion_comprobantes_numero_key on public.facturacion_comprobantes
  (empresa_id, entorno, punto_venta, codigo_arca, numero) where estado in ('enviado', 'autorizado');
-- De a uno por punto de venta y tipo: hasta saber qué pasó con el anterior no se envía otro.
create unique index facturacion_comprobantes_en_vuelo_key on public.facturacion_comprobantes
  (empresa_id, entorno, punto_venta, codigo_arca) where estado = 'enviado';
create index facturacion_comprobantes_pedido_idx on public.facturacion_comprobantes (empresa_id, pedido_id) where pedido_id is not null;
create index facturacion_comprobantes_venta_idx on public.facturacion_comprobantes (empresa_id, venta_id) where venta_id is not null;
create index facturacion_comprobantes_asociado_idx on public.facturacion_comprobantes (empresa_id, asociado_id) where asociado_id is not null;
create index facturacion_comprobantes_fecha_idx on public.facturacion_comprobantes (empresa_id, fecha, creado_en);

create table public.facturacion_comprobantes_lineas (
  empresa_id uuid not null,
  comprobante_id uuid not null,
  linea smallint not null,
  -- Renglón del pedido o de la venta que se factura o se acredita. Vacío: concepto suelto.
  origen_linea smallint,
  item_id uuid,
  item_codigo text not null default '',
  descripcion text not null,
  unidad_simbolo text not null default '',
  cantidad numeric(18,6),
  precio_unitario numeric(18,2),
  importe numeric(18,2) not null,
  impuesto_porcentaje numeric(5,2) not null,
  constraint facturacion_comprobantes_lineas_pkey primary key (empresa_id, comprobante_id, linea),
  constraint facturacion_comprobantes_lineas_comprobante_fkey foreign key (empresa_id, comprobante_id)
    references public.facturacion_comprobantes (empresa_id, id),
  constraint facturacion_comprobantes_lineas_item_fkey foreign key (empresa_id, item_id) references public.stock_items (empresa_id, id),
  constraint facturacion_comprobantes_lineas_linea_check check (linea between 1 and 500),
  constraint facturacion_comprobantes_lineas_datos_check check (importe >= 0 and cantidad > 0 and length(descripcion) between 1 and 300
    and (origen_linea is null) = (cantidad is null) and impuesto_porcentaje between 0 and 100)
);

-- La venta directa también lleva marca. «cargo»: sin productos, nace de una factura o una nota de débito.
alter table public.ventas
  add column marca text,
  add column clase text not null default 'mercaderia',
  add constraint ventas_marca_check check (marca in ('con_factura', 'presupuesto') and (marca is null or pedido_id is null)),
  add constraint ventas_clase_check check (clase in ('mercaderia', 'cargo'));
alter table public.ventas_ajustes
  add column comprobante_id uuid,
  add constraint ventas_ajustes_comprobante_fkey foreign key (empresa_id, comprobante_id) references public.facturacion_comprobantes (empresa_id, id);

-- ---------- Piezas internas ----------

create function private.facturacion_parametro(p_codigo text, p_fecha date)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select valor from private.facturacion_parametros where codigo = p_codigo and desde <= p_fecha order by desde desc limit 1
$function$;

create function private.facturacion_entorno(p_empresa uuid)
returns text language sql stable security definer set search_path to ''
as $function$ select coalesce((select entorno from public.facturacion_config where empresa_id = p_empresa), 'prueba') $function$;

-- Solo un Responsable Inscripto suma IVA a lo que factura. Sin datos fiscales cargados, se cobra como hasta ahora.
create function private.facturacion_suma_iva(p_empresa uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce((select condicion_iva = 'responsable_inscripto' from public.facturacion_config where empresa_id = p_empresa), true)
$function$;

create function private.facturacion_numero(p_punto integer, p_numero bigint)
returns text language sql immutable set search_path to ''
as $function$ select lpad(p_punto::text, 5, '0') || '-' || coalesce(lpad(p_numero::text, 8, '0'), 'sin número') $function$;

create function private.facturacion_nombre(p_clase text, p_letra text)
returns text language sql immutable set search_path to ''
as $function$
  select case p_clase when 'factura' then 'Factura ' when 'nota_credito' then 'Nota de crédito ' else 'Nota de débito ' end || p_letra
$function$;

-- Código de alícuota de ARCA. Sin fila: ese porcentaje no existe para facturar.
create function private.facturacion_alicuota(p_porcentaje numeric)
returns smallint language sql immutable set search_path to ''
as $function$
  select case p_porcentaje when 0 then 3 when 10.5 then 4 when 21 then 5 when 27 then 6 when 5 then 8 when 2.5 then 9 end::smallint
$function$;

-- A quién se le factura, con la condición de IVA y el documento tal como los pide ARCA.
create function private.facturacion_receptor(p_empresa uuid, p_cliente uuid, p_emisor text)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.ventas_clientes%rowtype; v_letra text; v_tipo text; v_numero text; v_doc smallint;
begin
  select * into v from public.ventas_clientes where empresa_id = p_empresa and id = p_cliente;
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

-- Qué falta para poder facturar, en palabras. Vacío: está todo.
create function private.facturacion_faltantes(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.facturacion_config%rowtype; p public.empresas_perfil%rowtype; v_falta text[] := '{}';
begin
  select * into v from public.facturacion_config where empresa_id = p_empresa;
  select * into p from public.empresas_perfil where empresa_id = p_empresa;
  if v.condicion_iva is null then v_falta := v_falta || 'condicion_iva'::text; end if;
  if v.inicio_actividades is null then v_falta := v_falta || 'inicio_actividades'::text; end if;
  if btrim(coalesce(v.ingresos_brutos, '')) = '' then v_falta := v_falta || 'ingresos_brutos'::text; end if;
  if btrim(coalesce(p.razon_social, '')) = '' then v_falta := v_falta || 'razon_social'::text; end if;
  if btrim(coalesce(p.direccion, '')) = '' then v_falta := v_falta || 'domicilio'::text; end if;
  begin
    perform private.documento_normalizado('cuit', p.identificacion_fiscal);
  exception when others then v_falta := v_falta || 'cuit'::text;
  end;
  if not exists (select 1 from public.facturacion_puntos_venta where empresa_id = p_empresa and activo) then
    v_falta := v_falta || 'punto_venta'::text; end if;
  return to_jsonb(v_falta);
end;
$function$;

-- Por cada renglón de un pedido o de una venta directa: cuánto se puede facturar, cuánto está autorizado y cuánto comprometido.
-- Comprometido es prudente: cuenta las facturas en trámite como hechas y las notas de crédito recién cuando se autorizan.
-- En un pedido se factura lo entregado más lo que falta entregar; lo cancelado o devuelto sin reponer deja de contar.
create function private.facturacion_saldos(p_empresa uuid, p_pedidos uuid[], p_ventas uuid[])
returns table(origen_id uuid, linea smallint, item_id uuid, item_codigo text, item_nombre text, unidad_simbolo text, precio numeric,
  porcentaje numeric, facturable numeric, entregado numeric, autorizado numeric, comprometido numeric, importe_autorizado numeric, importe_comprometido numeric)
language sql stable security definer set search_path to ''
as $function$
  with origen as (
    select l.pedido_id as id, l.linea, l.item_id, l.item_codigo, l.item_nombre, l.unidad_simbolo, l.precio_unitario, l.impuesto_porcentaje,
      l.cantidad_entregada + l.cantidad_pendiente as facturable, l.cantidad_entregada as entregado
    from public.ventas_pedidos_lineas l where l.empresa_id = p_empresa and l.pedido_id = any (p_pedidos)
    union all
    select l.venta_id, l.linea, l.item_id, l.item_codigo, l.item_nombre, l.unidad_simbolo, l.precio_unitario, l.impuesto_porcentaje, q.neta, q.neta
    from public.ventas v join public.ventas_lineas l on l.empresa_id = v.empresa_id and l.venta_id = v.id
    cross join lateral (select l.cantidad - coalesce(sum(a.cantidad), 0) as neta from public.ventas_ajustes_lineas a
      where a.empresa_id = l.empresa_id and a.venta_id = l.venta_id and a.venta_linea = l.linea) q
    where v.empresa_id = p_empresa and v.id = any (p_ventas) and v.pedido_id is null
  ), hechos as (
    select coalesce(c.pedido_id, c.venta_id) as id, x.origen_linea as linea,
      sum(case when c.estado = 'autorizado' then s.signo * x.cantidad else 0 end) as autorizado,
      sum(case when c.estado = 'autorizado' then s.signo * x.importe else 0 end) as importe_autorizado,
      sum(case when c.estado = 'autorizado' or c.clase = 'factura' then s.signo * x.cantidad else 0 end) as comprometido,
      sum(case when c.estado = 'autorizado' or c.clase = 'factura' then s.signo * x.importe else 0 end) as importe_comprometido
    from public.facturacion_comprobantes c
    join public.facturacion_comprobantes_lineas x on x.empresa_id = c.empresa_id and x.comprobante_id = c.id
    cross join lateral (select case when c.clase = 'factura' then 1 else -1 end as signo) s
    where c.empresa_id = p_empresa and (c.pedido_id = any (p_pedidos) or c.venta_id = any (p_ventas)) and c.modo = 'cantidades'
      and c.estado in ('pendiente', 'enviado', 'autorizado') and c.entorno = private.facturacion_entorno(p_empresa)
    group by 1, 2
  )
  select o.id, o.linea, o.item_id, o.item_codigo, o.item_nombre, o.unidad_simbolo, o.precio_unitario, o.impuesto_porcentaje, o.facturable,
    o.entregado, coalesce(h.autorizado, 0), coalesce(h.comprometido, 0), coalesce(h.importe_autorizado, 0), coalesce(h.importe_comprometido, 0)
  from origen o left join hechos h on h.id = o.id and h.linea = o.linea
$function$;

-- La marca de cada pedido o venta directa. Es el único lugar donde se decide que algo está «Facturado».
create function private.facturacion_situaciones(p_empresa uuid, p_pedidos uuid[], p_ventas uuid[])
returns table(origen_id uuid, marca text, situacion text, en_tramite boolean, a_acreditar boolean)
language sql stable security definer set search_path to ''
as $function$
  select s.origen_id, o.marca,
    case when s.hay_autorizado and s.completo then 'facturado'
      when s.hay_autorizado then 'facturado_en_parte'
      when s.nada and o.estado is distinct from 'por_autorizar' then null
      when o.marca = 'con_factura' then 'por_facturar' when o.marca = 'presupuesto' then 'presupuesto' end,
    exists (select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and (c.pedido_id = s.origen_id or c.venta_id = s.origen_id)
      and c.estado in ('pendiente', 'enviado') and c.entorno = private.facturacion_entorno(p_empresa)),
    s.excedido
  from (select x.origen_id, bool_or(x.autorizado > 0) as hay_autorizado, bool_and(x.autorizado >= x.facturable) as completo,
      bool_and(x.facturable = 0) as nada, bool_or(x.autorizado > x.facturable) as excedido
    from private.facturacion_saldos(p_empresa, p_pedidos, p_ventas) x group by x.origen_id) s
  join (select p.id, p.marca, p.estado from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = any (p_pedidos)
    union all select v.id, v.marca, null from public.ventas v where v.empresa_id = p_empresa and v.id = any (p_ventas)) o on o.id = s.origen_id
$function$;

create function private.facturacion_visible(p_empresa uuid, p_vendedor uuid, p_autor uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select auth.uid() is not null and private.has_permission(p_empresa, 'facturacion', 'ver')
    and private.ventas_pedido_visible(p_empresa, p_autor, p_vendedor)
$function$;

-- Arma el comprobante completo sin guardarlo: lo usan la revisión en pantalla y el alta, así nunca difieren.
create function private.facturacion_calcular(p_empresa uuid, p_datos jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
    v_receptor := private.facturacion_receptor(p_empresa, v_cliente, v_conf.condicion_iva);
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

-- Reparte una nota de crédito por importe entre las ventas que la originaron, de la última a la primera. Si no alcanza, avisa.
create function private.facturacion_repartir_credito(p_empresa uuid, p_pedido uuid, p_venta uuid, p_lineas jsonb, p_suma_iva boolean)
returns table(venta_id uuid, credito numeric, impuesto numeric, detalle jsonb)
language plpgsql stable security definer set search_path to ''
as $function$
declare v record; v_pct record; v_reparto jsonb := '{}'; v_resta numeric; v_toma numeric; v_iva numeric; v_iva_resta numeric; v_libre numeric; v_clave text;
begin
  for v_pct in select (x ->> 'impuesto_porcentaje')::numeric as pct, sum((x ->> 'importe')::numeric) as base from jsonb_array_elements(p_lineas) x group by 1 order by 1 loop
    v_resta := v_pct.base;
    v_iva_resta := case when p_suma_iva then round(v_pct.base * v_pct.pct / 100, 2) else 0 end;
    for v in
      select s.id, s.total - (select coalesce(sum(a.credito_total), 0) from public.ventas_ajustes a where a.empresa_id = p_empresa and a.venta_id = s.id) as queda,
        (select coalesce(sum(l.total_linea), 0) from public.ventas_lineas l where l.empresa_id = p_empresa and l.venta_id = s.id and (l.impuesto_porcentaje = v_pct.pct or not p_suma_iva))
          - (select coalesce(sum(al.credito_importe), 0) from public.ventas_ajustes_lineas al join public.ventas_lineas l on l.empresa_id = al.empresa_id
              and l.venta_id = al.venta_id and l.linea = al.venta_linea where al.empresa_id = p_empresa and al.venta_id = s.id and (l.impuesto_porcentaje = v_pct.pct or not p_suma_iva))
          - (select coalesce(sum(d.base), 0) from public.ventas_ajustes a cross join lateral jsonb_to_recordset(a.impuestos_detalle) d(porcentaje numeric, base numeric)
              where a.empresa_id = p_empresa and a.venta_id = s.id and a.comprobante_id is not null and (d.porcentaje = v_pct.pct or not p_suma_iva)) as base,
        (select coalesce(sum(d.impuesto), 0) from jsonb_to_recordset(s.impuestos_detalle) d(porcentaje numeric, impuesto numeric) where d.porcentaje = v_pct.pct)
          - (select coalesce(sum(d.impuesto), 0) from public.ventas_ajustes a cross join lateral jsonb_to_recordset(a.impuestos_detalle) d(porcentaje numeric, impuesto numeric)
              where a.empresa_id = p_empresa and a.venta_id = s.id and d.porcentaje = v_pct.pct) as iva
      from public.ventas s where s.empresa_id = p_empresa and s.clase = 'mercaderia' and (s.pedido_id = p_pedido or s.id = p_venta) order by s.numero desc
    loop
      exit when v_resta <= 0 and v_iva_resta <= 0;
      v_clave := v.id::text;
      v_libre := least(v.base, v.queda - coalesce((v_reparto -> v_clave ->> 'credito')::numeric, 0));
      v_toma := greatest(0, least(v_resta, v_libre));
      v_iva := greatest(0, case when v_toma = v_resta then least(v_iva_resta, v.iva) else least(v_iva_resta, v.iva, round(v_toma * v_pct.pct / 100, 2)) end);
      continue when v_toma = 0 and v_iva = 0;
      v_reparto := v_reparto || jsonb_build_object(v_clave, jsonb_build_object(
        'credito', coalesce((v_reparto -> v_clave ->> 'credito')::numeric, 0) + v_toma,
        'impuesto', coalesce((v_reparto -> v_clave ->> 'impuesto')::numeric, 0) + v_iva,
        'detalle', coalesce(v_reparto -> v_clave -> 'detalle', '[]') || jsonb_build_array(jsonb_build_object('porcentaje', v_pct.pct, 'base', v_toma, 'impuesto', v_iva))));
      v_resta := v_resta - v_toma; v_iva_resta := v_iva_resta - v_iva;
    end loop;
    if v_resta > 0 or v_iva_resta > 0.01 then
      raise exception 'La nota supera lo entregado y no devuelto de esta venta'; end if;
  end loop;
  return query select e.key::uuid, (e.value ->> 'credito')::numeric, (e.value ->> 'impuesto')::numeric, e.value -> 'detalle' from jsonb_each(v_reparto) e order by 1;
end;
$function$;

-- Lleva a la cuenta del cliente lo que agrega o descuenta un comprobante autorizado. Se hace una sola vez.
create function private.facturacion_aplicar_en_cuenta(p_empresa uuid, p_comprobante uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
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
      total, total_impuesto, impuestos_detalle, autor_id, vence_en, marca, clase)
    select p_empresa, v_numero, v.id, jsonb_build_object('comprobante', v.id), v.cliente_id, c.nombre, c.identificacion_fiscal,
      case when v.clase = 'factura' then 'IVA de la ' || v_nombre else v_nombre || ' · ' || v.motivo end,
      v.suma_a_cuenta - v.total_impuesto, v.total_impuesto, v.impuestos_detalle, v.vendedor_id, v.fecha + v_plazo, 'con_factura', 'cargo'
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

-- Un comprobante solo avanza de estado; sus datos no cambian y nunca se borra.
create function private.facturacion_comprobante_protegido()
returns trigger language plpgsql set search_path to ''
as $function$
declare v_libres text[] := array['estado', 'numero', 'fecha', 'cae', 'cae_vence', 'respuesta', 'enviado_en', 'resuelto_en', 'cargo_id', 'aviso_cuenta', 'descartado_por'];
begin
  if tg_op = 'DELETE' then raise exception 'Un comprobante no se borra: se corrige con una nota'; end if;
  if tg_table_name = 'facturacion_comprobantes_lineas' then raise exception 'Un comprobante no se modifica: se corrige con una nota'; end if;
  if tg_op = 'INSERT' then
    if new.estado <> 'pendiente' or new.numero is not null then raise exception 'Un comprobante empieza pendiente de autorizar'; end if;
    return new;
  end if;
  if (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres) then
    raise exception 'Un comprobante no se modifica: se corrige con una nota'; end if;
  if old.estado = new.estado then
    -- Lo único que puede completarse después es el paso a la cuenta del cliente.
    if old.estado <> 'autorizado' or (to_jsonb(new) - array['cargo_id', 'aviso_cuenta']) is distinct from (to_jsonb(old) - array['cargo_id', 'aviso_cuenta'])
      or (old.cargo_id is not null and new.cargo_id is distinct from old.cargo_id) then raise exception 'Un comprobante no se modifica: se corrige con una nota'; end if;
  elsif (old.estado, new.estado) not in (('pendiente', 'enviado'), ('pendiente', 'descartado'), ('enviado', 'autorizado'), ('enviado', 'rechazado'), ('enviado', 'pendiente')) then
    raise exception 'Ese comprobante ya está %', old.estado;
  elsif old.estado = 'enviado' and new.estado <> 'pendiente' and (new.numero, new.fecha) is distinct from (old.numero, old.fecha) then
    raise exception 'El número y la fecha se fijan al enviar';
  end if;
  return new;
end;
$function$;
create trigger facturacion_comprobantes_protegido before insert or update or delete on public.facturacion_comprobantes
  for each row execute function private.facturacion_comprobante_protegido();
create trigger facturacion_comprobantes_lineas_protegido before update or delete on public.facturacion_comprobantes_lineas
  for each row execute function private.facturacion_comprobante_protegido();

-- ---------- Datos fiscales y puntos de venta ----------

create function public.facturacion_opciones(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.facturacion_config%rowtype; p public.empresas_perfil%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') then
    raise exception 'Sin permiso para ver Facturación' using errcode = '42501'; end if;
  select * into v from public.facturacion_config where empresa_id = p_empresa;
  select * into p from public.empresas_perfil where empresa_id = p_empresa;
  return jsonb_build_object('condicion_iva', v.condicion_iva, 'ingresos_brutos', coalesce(v.ingresos_brutos, ''), 'inicio_actividades', v.inicio_actividades,
    'momento', coalesce(v.momento, 'al_entregar'), 'iva_cero', coalesce(v.iva_cero, 'exento'), 'entorno', private.facturacion_entorno(p_empresa),
    'razon_social', coalesce(p.razon_social, ''), 'cuit', coalesce(p.identificacion_fiscal, ''), 'domicilio', coalesce(p.direccion, ''),
    'faltan', private.facturacion_faltantes(p_empresa),
    'puntos_venta', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'numero', x.numero, 'nombre', x.nombre, 'predeterminado', x.predeterminado,
        'activo', x.activo, 'usado', exists (select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.punto_venta_id = x.id)) order by x.numero), '[]')
      from public.facturacion_puntos_venta x where x.empresa_id = p_empresa),
    'puede_facturar', private.has_permission(p_empresa, 'facturacion', 'crear'), 'puede_configurar', private.has_permission(p_empresa, 'facturacion', 'editar'),
    'puede_corregir', private.has_permission(p_empresa, 'facturacion', 'gestionar'));
end;
$function$;

create function public.facturacion_guardar_opciones(p_empresa uuid, p_datos jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_condicion text := p_datos ->> 'condicion_iva'; v_inicio date; v_ingresos text := btrim(coalesce(p_datos ->> 'ingresos_brutos', ''));
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'editar') then
    raise exception 'Sin permiso para cambiar los datos fiscales' using errcode = '42501'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Revisá los datos fiscales'; end if;
  if v_condicion is null or v_condicion not in ('responsable_inscripto', 'monotributista', 'exento') then raise exception 'Elegí la condición de IVA de la empresa'; end if;
  if length(v_ingresos) > 40 then raise exception 'El número de Ingresos Brutos es demasiado largo'; end if;
  begin
    v_inicio := nullif(p_datos ->> 'inicio_actividades', '')::date;
  exception when others then raise exception 'Revisá la fecha de inicio de actividades';
  end;
  if v_inicio > current_date or v_inicio < '1900-01-01' then raise exception 'Revisá la fecha de inicio de actividades'; end if;
  if coalesce(p_datos ->> 'momento', 'al_entregar') not in ('al_vender', 'al_entregar', 'al_cobrar', 'fin_de_mes')
    or coalesce(p_datos ->> 'iva_cero', 'exento') not in ('exento', 'no_gravado', 'gravado') then raise exception 'Revisá las opciones de facturación'; end if;
  insert into public.facturacion_config as f (empresa_id, condicion_iva, ingresos_brutos, inicio_actividades, momento, iva_cero, actualizado_por)
  values (p_empresa, v_condicion, v_ingresos, v_inicio, coalesce(p_datos ->> 'momento', 'al_entregar'), coalesce(p_datos ->> 'iva_cero', 'exento'), auth.uid())
  on conflict (empresa_id) do update set condicion_iva = excluded.condicion_iva, ingresos_brutos = excluded.ingresos_brutos,
    inicio_actividades = excluded.inicio_actividades, momento = coalesce(p_datos ->> 'momento', f.momento), iva_cero = coalesce(p_datos ->> 'iva_cero', f.iva_cero),
    actualizado_en = clock_timestamp(), actualizado_por = auth.uid();
end;
$function$;

create function public.facturacion_guardar_punto_venta(p_empresa uuid, p_punto uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_puntos_venta%rowtype; v_numero numeric := private.leer_numero(p_datos, 'numero', 'el número del punto de venta');
  v_nombre text := btrim(coalesce(p_datos ->> 'nombre', '')); v_activo boolean := coalesce(p_datos ->> 'activo', 'true') = 'true';
  v_principal boolean := coalesce(p_datos ->> 'predeterminado', 'false') = 'true'; v_id uuid := p_punto;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'editar') then
    raise exception 'Sin permiso para cambiar los puntos de venta' using errcode = '42501'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if v_numero is null or v_numero not between 1 and 99998 or v_numero <> trunc(v_numero) then raise exception 'El número va de 1 a 99998, igual que en ARCA'; end if;
  if length(v_nombre) not between 2 and 80 then raise exception 'Escribí un nombre para el punto de venta'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('puntos-venta:' || p_empresa::text, 0));
  if exists (select 1 from public.facturacion_puntos_venta where empresa_id = p_empresa and numero = v_numero and id is distinct from p_punto) then
    raise exception 'Ya existe el punto de venta %', v_numero; end if;
  -- Siempre queda uno marcado mientras haya alguno activo.
  v_principal := v_activo and (v_principal or not exists (select 1 from public.facturacion_puntos_venta where empresa_id = p_empresa and predeterminado
    and id is distinct from p_punto));
  if p_punto is not null then
    select * into v from public.facturacion_puntos_venta where empresa_id = p_empresa and id = p_punto for update;
    if not found then raise exception 'Punto de venta inexistente'; end if;
    if v.numero <> v_numero and exists (select 1 from public.facturacion_comprobantes where empresa_id = p_empresa and punto_venta_id = p_punto) then
      raise exception 'Ese punto de venta ya tiene comprobantes: no se le puede cambiar el número'; end if;
  end if;
  if v_principal then update public.facturacion_puntos_venta set predeterminado = false where empresa_id = p_empresa and predeterminado and id is distinct from p_punto; end if;
  if p_punto is null then
    insert into public.facturacion_puntos_venta(empresa_id, numero, nombre, predeterminado, activo, creado_por)
      values (p_empresa, v_numero, v_nombre, v_principal, v_activo, auth.uid()) returning id into v_id;
  else
    update public.facturacion_puntos_venta set numero = v_numero, nombre = v_nombre, predeterminado = v_principal, activo = v_activo
      where empresa_id = p_empresa and id = p_punto;
  end if;
  if not exists (select 1 from public.facturacion_puntos_venta where empresa_id = p_empresa and predeterminado) then
    update public.facturacion_puntos_venta set predeterminado = true where id = (select x.id from public.facturacion_puntos_venta x
      where x.empresa_id = p_empresa and x.activo order by x.numero limit 1); end if;
  return v_id;
end;
$function$;

create function public.facturacion_eliminar_punto_venta(p_empresa uuid, p_punto uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_principal boolean;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'editar') then
    raise exception 'Sin permiso para cambiar los puntos de venta' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('puntos-venta:' || p_empresa::text, 0));
  if exists (select 1 from public.facturacion_comprobantes where empresa_id = p_empresa and punto_venta_id = p_punto) then
    raise exception 'Ese punto de venta ya tiene comprobantes: desactivalo para dejar de usarlo'; end if;
  delete from public.facturacion_puntos_venta where empresa_id = p_empresa and id = p_punto returning predeterminado into v_principal;
  if not found then raise exception 'Punto de venta inexistente'; end if;
  if v_principal then
    update public.facturacion_puntos_venta set predeterminado = true where id = (select x.id from public.facturacion_puntos_venta x
      where x.empresa_id = p_empresa and x.activo order by x.numero limit 1); end if;
end;
$function$;

-- ---------- Comprobantes ----------

create function public.facturacion_revisar(p_empresa uuid, p_datos jsonb)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') or not private.has_permission(p_empresa, 'facturacion',
      case when p_datos ->> 'clase' = 'factura' then 'crear' else 'gestionar' end) then
    raise exception 'Sin permiso para hacer este comprobante' using errcode = '42501'; end if;
  return private.facturacion_calcular(p_empresa, p_datos);
end;
$function$;

-- Deja el comprobante listo para que el servidor lo mande a ARCA. Todavía no es una factura: no tiene número ni CAE.
create function public.facturacion_crear(p_empresa uuid, p_datos jsonb, p_solicitud uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_previo public.facturacion_comprobantes%rowtype; v jsonb; v_id uuid := gen_random_uuid(); v_cliente uuid; v_origen record;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') or not private.has_permission(p_empresa, 'facturacion',
      case when p_datos ->> 'clase' = 'factura' then 'crear' else 'gestionar' end) then
    raise exception 'Sin permiso para hacer este comprobante' using errcode = '42501'; end if;
  if p_solicitud is null or jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Revisá los datos del comprobante'; end if;
  -- Un doble clic o un reintento devuelve el mismo comprobante.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comprobante:' || p_empresa::text || ':' || p_solicitud::text, 0));
  select * into v_previo from public.facturacion_comprobantes where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.solicitud_datos <> p_datos then raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_previo.id;
  end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  -- De a uno por cliente, con el mismo turno que entregas, devoluciones y cobros: el segundo ve lo que ya facturó el primero.
  select coalesce(
    (select cliente_id from public.ventas_pedidos where empresa_id = p_empresa and id = private.leer_uuid(p_datos, 'pedido_id', 'el pedido')),
    (select cliente_id from public.ventas where empresa_id = p_empresa and id = private.leer_uuid(p_datos, 'venta_id', 'la venta')),
    (select cliente_id from public.facturacion_comprobantes where empresa_id = p_empresa and id = private.leer_uuid(p_datos, 'comprobante_id', 'el comprobante')))
    into v_cliente;
  if v_cliente is null then raise exception 'Elegí qué se factura'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, v_cliente);
  select pedido_id, venta_id into v_origen from public.facturacion_comprobantes where empresa_id = p_empresa
    and id = private.leer_uuid(p_datos, 'comprobante_id', 'el comprobante');
  perform 1 from public.ventas_pedidos where empresa_id = p_empresa
    and id = coalesce(v_origen.pedido_id, private.leer_uuid(p_datos, 'pedido_id', 'el pedido')) for share;
  v := private.facturacion_calcular(p_empresa, p_datos);
  -- Lo que la persona vio en pantalla tiene que ser lo que se guarda, también lo que se le suma a la cuenta del cliente.
  if private.leer_numero(p_datos, 'total_esperado', 'el total') is distinct from (v ->> 'total')::numeric
    or coalesce(private.leer_numero(p_datos, 'suma_a_cuenta_esperada', 'el cambio en la cuenta'), 0) <> (v ->> 'suma_a_cuenta')::numeric then
    raise exception 'Los importes cambiaron: actualizá la pantalla y revisá el comprobante'; end if;
  insert into public.facturacion_comprobantes(id, empresa_id, entorno, clase, letra, codigo_arca, punto_venta_id, punto_venta, fecha, cliente_id, pedido_id,
    venta_id, vendedor_id, asociado_id, modo, motivo, emisor, receptor, neto_gravado, exento, no_gravado, total_impuesto, total, impuestos_detalle,
    suma_a_cuenta, solicitud_id, solicitud_datos, autor_id, autor_nombre)
  select v_id, p_empresa, x.entorno, x.clase, x.letra, x.codigo_arca, x.punto_venta_id, x.punto_venta, x.fecha, x.cliente_id, x.pedido_id, x.venta_id,
    x.vendedor_id, x.asociado_id, x.modo, x.motivo, x.emisor, x.receptor, x.neto_gravado, x.exento, x.no_gravado, x.total_impuesto, x.total,
    x.impuestos_detalle, x.suma_a_cuenta, p_solicitud, p_datos, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid())
  from jsonb_populate_record(null::public.facturacion_comprobantes, v) x;
  insert into public.facturacion_comprobantes_lineas(empresa_id, comprobante_id, linea, origen_linea, item_id, item_codigo, descripcion, unidad_simbolo,
    cantidad, precio_unitario, importe, impuesto_porcentaje)
  select p_empresa, v_id, x.linea, x.origen_linea, x.item_id, coalesce(x.item_codigo, ''), x.descripcion, coalesce(x.unidad_simbolo, ''), x.cantidad,
    x.precio_unitario, x.importe, x.impuesto_porcentaje
  from jsonb_populate_recordset(null::public.facturacion_comprobantes_lineas, v -> 'lineas') x;
  return v_id;
end;
$function$;

-- Solo lo que nunca se envió. Lo enviado espera la respuesta de ARCA; lo autorizado se corrige con una nota.
create function public.facturacion_descartar(p_empresa uuid, p_comprobante uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype;
begin
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante
    and private.facturacion_visible(p_empresa, vendedor_id, autor_id) for update;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if not private.has_permission(p_empresa, 'facturacion', case when v.clase = 'factura' then 'crear' else 'gestionar' end) then
    raise exception 'Sin permiso para descartar este comprobante' using errcode = '42501'; end if;
  if v.estado = 'descartado' then return; end if;
  if v.estado <> 'pendiente' then raise exception 'Solo se descarta un comprobante que todavía no se envió a ARCA'; end if;
  update public.facturacion_comprobantes set estado = 'descartado', descartado_por = auth.uid(), resuelto_en = clock_timestamp()
    where empresa_id = p_empresa and id = p_comprobante;
end;
$function$;

-- Si al autorizar no se pudo actualizar la cuenta del cliente, se completa después sin volver a ARCA.
create function private.facturacion_pasar_a_cuenta(p_empresa uuid, p_comprobante uuid)
returns text language plpgsql security definer set search_path to ''
as $function$
declare v_cargo uuid; v_aviso text;
begin
  begin
    v_cargo := private.facturacion_aplicar_en_cuenta(p_empresa, p_comprobante);
  exception when others then v_aviso := left(sqlerrm, 300);
  end;
  update public.facturacion_comprobantes set cargo_id = v_cargo, aviso_cuenta = v_aviso where empresa_id = p_empresa and id = p_comprobante;
  return v_aviso;
end;
$function$;

create function public.facturacion_reintentar_cuenta(p_empresa uuid, p_comprobante uuid)
returns text language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'gestionar') then
    raise exception 'Sin permiso para corregir comprobantes' using errcode = '42501'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, (select cliente_id from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante));
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante
    and private.facturacion_visible(p_empresa, vendedor_id, autor_id) for update;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if v.estado <> 'autorizado' or v.aviso_cuenta is null then return null; end if;
  return private.facturacion_pasar_a_cuenta(p_empresa, p_comprobante);
end;
$function$;

-- ---------- Solo para el servidor: ida y vuelta con ARCA (la conexión se hace en la sesión 10) ----------

-- Fija número y fecha antes de llamar a ARCA. Si ya estaba enviado, devuelve los mismos datos: hay que consultar, no volver a emitir.
create function public.facturacion_iniciar_envio(p_empresa uuid, p_comprobante uuid, p_numero bigint)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype; v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_fecha date; v_ultimo record;
  v_ya boolean := false;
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
    select max(c.numero) as numero, max(c.fecha) as fecha into v_ultimo from public.facturacion_comprobantes c where c.empresa_id = p_empresa
      and c.entorno = v.entorno and c.punto_venta = v.punto_venta and c.codigo_arca = v.codigo_arca and c.estado = 'autorizado';
    if p_numero is null or p_numero not between 1 and 99999999 or p_numero <= v_ultimo.numero then raise exception 'El número no sigue al último autorizado'; end if;
    -- ARCA acepta hasta 5 días atrás y nunca antes que el último del mismo tipo.
    v_fecha := case when v.fecha between v_hoy - 5 and v_hoy and v.fecha >= coalesce(v_ultimo.fecha, v.fecha) then v.fecha else greatest(v_hoy, v_ultimo.fecha) end;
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

-- Único camino a «Facturado». resultado: autorizado (con CAE), rechazado, o no_enviado (ARCA confirmó que nunca lo recibió).
create function public.facturacion_registrar_respuesta(p_empresa uuid, p_comprobante uuid, p_respuesta jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype; v_resultado text := p_respuesta ->> 'resultado'; v_vence date;
begin
  if v_resultado is null or v_resultado not in ('autorizado', 'rechazado', 'no_enviado') then raise exception 'Respuesta de ARCA sin resultado'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, (select cliente_id from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante));
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante for update;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if v.estado = 'autorizado' and v_resultado = 'autorizado' and v.cae = p_respuesta ->> 'cae' then
    return jsonb_build_object('estado', v.estado, 'aviso_cuenta', v.aviso_cuenta); end if;
  if v.estado <> 'enviado' then raise exception 'Ese comprobante no espera una respuesta: está %', v.estado; end if;
  if p_respuesta ->> 'numero' is distinct from v.numero::text then raise exception 'La respuesta es de otro número de comprobante'; end if;
  if v_resultado = 'no_enviado' then
    update public.facturacion_comprobantes set estado = 'pendiente', numero = null, enviado_en = null, respuesta = p_respuesta
      where empresa_id = p_empresa and id = p_comprobante;
    return jsonb_build_object('estado', 'pendiente');
  elsif v_resultado = 'rechazado' then
    update public.facturacion_comprobantes set estado = 'rechazado', respuesta = p_respuesta, resuelto_en = clock_timestamp()
      where empresa_id = p_empresa and id = p_comprobante;
    return jsonb_build_object('estado', 'rechazado');
  end if;
  v_vence := (p_respuesta ->> 'cae_vence')::date;
  if coalesce(p_respuesta ->> 'cae', '') !~ '^[0-9]{14}$' or v_vence is null then raise exception 'La autorización vino sin CAE o sin su vencimiento'; end if;
  update public.facturacion_comprobantes set estado = 'autorizado', cae = p_respuesta ->> 'cae', cae_vence = v_vence, respuesta = p_respuesta,
    resuelto_en = clock_timestamp() where empresa_id = p_empresa and id = p_comprobante;
  -- El CAE queda guardado aunque la cuenta del cliente no se pueda actualizar en el momento.
  return jsonb_build_object('estado', 'autorizado', 'aviso_cuenta', private.facturacion_pasar_a_cuenta(p_empresa, p_comprobante));
end;
$function$;

-- ---------- Consultas para las pantallas ----------

-- Marca de una lista de pedidos o ventas, sin importes: también para quien despacha (H-V06). La venta de una entrega muestra la de su pedido.
create function public.facturacion_marcas(p_empresa uuid, p_pedidos uuid[] default '{}', p_ventas uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_autor uuid; v_pedidos uuid[]; v_ventas uuid[];
begin
  if auth.uid() is null or not private.module_enabled(p_empresa, 'facturacion') or not (private.has_permission(p_empresa, 'ventas_pedidos', 'ver')
    or private.has_permission(p_empresa, 'ventas_entregas', 'ver') or private.has_permission(p_empresa, 'ventas_cobranzas', 'ver')
    or private.has_permission(p_empresa, 'stock_remitos', 'ver') or private.has_permission(p_empresa, 'facturacion', 'ver')) then
    raise exception 'Sin acceso a las marcas de ventas' using errcode = '42501'; end if;
  if cardinality(coalesce(p_pedidos, '{}')) + cardinality(coalesce(p_ventas, '{}')) > 500 then raise exception 'Pedí hasta 500 marcas por vez'; end if;
  -- Quien ve todos los remitos ya sabe de estas ventas: puede ver su marca.
  v_autor := case when private.has_permission(p_empresa, 'stock_remitos', 'ver') then null else private.autor_de_ventas_visible(p_empresa) end;
  select coalesce(array_agg(v.id), '{}') into v_ventas from public.ventas v where v.empresa_id = p_empresa and v.id = any (p_ventas)
    and (v_autor is null or v.autor_id = v_autor);
  select coalesce(array_agg(p.id), '{}') into v_pedidos from public.ventas_pedidos p where p.empresa_id = p_empresa
    and ((p.id = any (p_pedidos) and (v_autor is null or p.autor_id = v_autor or p.vendedor_id = v_autor))
      or p.id in (select v.pedido_id from public.ventas v where v.empresa_id = p_empresa and v.id = any (v_ventas)));
  return (with s as (select * from private.facturacion_situaciones(p_empresa, v_pedidos, v_ventas)), todo as (
      select s.* from s
      union all
      select v.id, s.marca, s.situacion, s.en_tramite, s.a_acreditar from public.ventas v join s on s.origen_id = v.pedido_id
        where v.empresa_id = p_empresa and v.id = any (v_ventas)
      union all
      select v.id, v.marca, 'facturado', false, false from public.ventas v where v.empresa_id = p_empresa and v.id = any (v_ventas) and v.clase = 'cargo')
    select coalesce(jsonb_object_agg(t.origen_id, jsonb_build_object('marca', t.marca, 'situacion', t.situacion, 'en_tramite', t.en_tramite, 'a_acreditar', t.a_acreditar)), '{}') from todo t);
end;
$function$;

-- Lo vendido que falta facturar o acreditar. Lo que vence antes va primero.
create function public.facturacion_pagina_por_facturar(p_empresa uuid, p_busqueda text default '', p_filtro text default 'por_facturar',
  p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_autor uuid; v_pedidos uuid[]; v_ventas uuid[]; v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_texto text := '%' || replace(replace(replace(lower(btrim(coalesce(p_busqueda, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_momento text; v_suma boolean := private.facturacion_suma_iva(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') then
    raise exception 'Sin permiso para ver Facturación' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('por_facturar', 'listas', 'por_acreditar', 'presupuestos') then raise exception 'Filtro inválido'; end if;
  v_autor := private.autor_de_ventas_visible(p_empresa);
  v_momento := coalesce((select momento from public.facturacion_config where empresa_id = p_empresa), 'al_entregar');
  select coalesce(array_agg(p.id), '{}') into v_pedidos from public.ventas_pedidos p where p.empresa_id = p_empresa
    and (v_autor is null or p.autor_id = v_autor or p.vendedor_id = v_autor) and (lower(p.cliente_nombre) like v_texto or p.numero::text like v_texto)
    and p.estado in ('confirmado', 'entregado', 'cerrado', 'cancelado')
    and (p.marca = case when p_filtro = 'presupuestos' then 'presupuesto' else 'con_factura' end or (p_filtro = 'por_acreditar' and exists (
      select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.pedido_id = p.id)));
  select coalesce(array_agg(v.id), '{}') into v_ventas from public.ventas v where v.empresa_id = p_empresa and v.pedido_id is null and v.clase = 'mercaderia'
    and (v_autor is null or v.autor_id = v_autor) and (lower(v.cliente_nombre) like v_texto or v.numero::text like v_texto)
    and (v.marca = case when p_filtro = 'presupuestos' then 'presupuesto' else 'con_factura' end or (p_filtro = 'por_acreditar' and exists (
      select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.venta_id = v.id)));
  return (
    with renglones as (select * from private.facturacion_saldos(p_empresa, v_pedidos, v_ventas)),
    sumas as (
      select r.origen_id, coalesce(sum(round(r.facturable * r.precio, 2) - r.importe_comprometido) filter (where r.facturable > r.comprometido), 0) as neto,
        coalesce(sum(round((round(r.facturable * r.precio, 2) - r.importe_comprometido) * case when v_suma then 1 + r.porcentaje / 100 else 1 end, 2))
          filter (where r.facturable > r.comprometido), 0) as total,
        bool_or(r.autorizado > 0) as empezado, bool_or(r.autorizado > r.facturable) as a_acreditar, bool_or(r.entregado > r.comprometido) as entregado
      from renglones r group by r.origen_id
    ), filas as (
      select s.*, case when p.id is null then 'venta' else 'pedido' end as origen, coalesce(p.numero, v.numero) as numero, coalesce(p.cliente_id, v.cliente_id) as cliente_id,
        coalesce(p.cliente_nombre, v.cliente_nombre) as cliente_nombre, coalesce(p.creado_en, v.creado_en) as creado_en, coalesce(p.marca, v.marca) as marca,
        -- La factura se emite hasta el último día del mes de la entrega (RG 5866/2026).
        case when s.entregado then (date_trunc('month', coalesce((select min(e.creado_en) from public.ventas e where e.empresa_id = p_empresa and e.pedido_id = p.id
            and e.creado_en > coalesce((select max(c.creado_en) from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.pedido_id = p.id
              and c.clase = 'factura' and c.estado = 'autorizado'), '-infinity')), v.creado_en, now()) at time zone 'America/Argentina/Buenos_Aires')
          + interval '1 month - 1 day')::date end as limite,
        exists (select 1 from public.ventas_aplicaciones a join public.ventas e on e.empresa_id = a.empresa_id and e.id = a.venta_id
            where a.empresa_id = p_empresa and (e.id = v.id or e.pedido_id = p.id) group by e.id having sum(a.importe) > 0)
          or exists (select 1 from public.ventas_recibos q where q.empresa_id = p_empresa and q.pedido_id = p.id and q.anulado_en is null) as cobrado,
        exists (select 1 from public.facturacion_comprobantes c where c.empresa_id = p_empresa and (c.pedido_id = p.id or c.venta_id = v.id)
          and c.estado in ('pendiente', 'enviado')) as en_tramite
      from sumas s left join public.ventas_pedidos p on p.empresa_id = p_empresa and p.id = s.origen_id
      left join public.ventas v on v.empresa_id = p_empresa and v.id = s.origen_id
      where case when p_filtro = 'por_acreditar' then s.a_acreditar else s.neto > 0 end
    ), marcadas as (
      select f.*, case v_momento when 'al_vender' then true when 'al_entregar' then f.entregado when 'al_cobrar' then f.cobrado
        else f.limite - v_hoy <= 5 end is true as lista from filas f
    ), elegidas as (select * from marcadas where p_filtro <> 'listas' or lista)
    select jsonb_build_object('total_filas', count(*), 'total', coalesce(sum(e.total), 0), 'listas', count(*) filter (where e.lista),
      'filas', coalesce((select jsonb_agg(jsonb_build_object('origen', x.origen, 'id', x.origen_id, 'numero', x.numero, 'cliente_id', x.cliente_id,
          'cliente_nombre', x.cliente_nombre, 'creado_en', x.creado_en, 'marca', x.marca, 'neto', x.neto, 'total', x.total, 'empezado', x.empezado,
          'a_acreditar', x.a_acreditar, 'en_tramite', x.en_tramite, 'limite', x.limite, 'lista', x.lista) order by x.limite nulls last, x.creado_en, x.origen_id)
        from (select * from elegidas order by limite nulls last, creado_en, origen_id limit v_tamano offset v_salto) x), '[]'))
    from elegidas e);
end;
$function$;

create function public.facturacion_pagina_comprobantes(p_empresa uuid, p_busqueda text default '', p_estado text default 'todos', p_desde date default null,
  p_hasta date default null, p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_autor uuid; v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_texto text := '%' || replace(replace(replace(lower(btrim(coalesce(p_busqueda, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') then
    raise exception 'Sin permiso para ver Facturación' using errcode = '42501'; end if;
  if p_estado is null or p_estado not in ('todos', 'en_tramite', 'autorizado', 'rechazado', 'descartado', 'con_aviso') then raise exception 'Filtro inválido'; end if;
  v_autor := private.autor_de_ventas_visible(p_empresa);
  return (with filas as (
      select c.* from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.entorno = private.facturacion_entorno(p_empresa)
        and (v_autor is null or c.vendedor_id = v_autor or c.autor_id = v_autor)
        and case p_estado when 'todos' then c.estado <> 'descartado' when 'en_tramite' then c.estado in ('pendiente', 'enviado')
          when 'con_aviso' then c.aviso_cuenta is not null else c.estado = p_estado end
        and (p_desde is null or c.fecha >= p_desde) and (p_hasta is null or c.fecha <= p_hasta)
        and (lower(c.receptor ->> 'nombre') like v_texto or c.receptor ->> 'documento' like v_texto or private.facturacion_numero(c.punto_venta, c.numero) like v_texto))
    select jsonb_build_object('total_filas', count(*), 'filas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'clase', x.clase, 'letra', x.letra,
          'nombre', private.facturacion_nombre(x.clase, x.letra), 'numero', private.facturacion_numero(x.punto_venta, x.numero), 'fecha', x.fecha, 'estado', x.estado,
          'cliente_nombre', x.receptor ->> 'nombre', 'total', x.total, 'pedido_id', x.pedido_id, 'venta_id', x.venta_id, 'aviso_cuenta', x.aviso_cuenta,
          'entorno', x.entorno) order by x.creado_en desc, x.id) from (select * from filas order by creado_en desc, id limit v_tamano offset v_salto) x), '[]')) from filas);
end;
$function$;

create function public.facturacion_detalle(p_empresa uuid, p_comprobante uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype;
begin
  select * into v from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.id = p_comprobante
    and private.facturacion_visible(p_empresa, c.vendedor_id, c.autor_id);
  if not found then raise exception 'Comprobante inexistente' using errcode = '42501'; end if;
  return (to_jsonb(v) - 'solicitud_id' - 'solicitud_datos' - 'empresa_id' - 'numero') || jsonb_build_object(
    'nombre', private.facturacion_nombre(v.clase, v.letra), 'numero', v.numero, 'numero_completo', private.facturacion_numero(v.punto_venta, v.numero),
    'lineas', (select jsonb_agg((to_jsonb(x) - 'empresa_id' - 'comprobante_id') || jsonb_build_object('acreditado', coalesce((
        select sum(y.cantidad) from public.facturacion_comprobantes n join public.facturacion_comprobantes_lineas y on y.empresa_id = n.empresa_id and y.comprobante_id = n.id
        where n.empresa_id = p_empresa and n.asociado_id = v.id and n.clase = 'nota_credito' and n.estado = 'autorizado' and y.origen_linea = x.origen_linea), 0)) order by x.linea)
      from public.facturacion_comprobantes_lineas x where x.empresa_id = p_empresa and x.comprobante_id = v.id),
    'asociado', (select jsonb_build_object('id', a.id, 'nombre', private.facturacion_nombre(a.clase, a.letra), 'numero', private.facturacion_numero(a.punto_venta, a.numero), 'fecha', a.fecha)
      from public.facturacion_comprobantes a where a.empresa_id = p_empresa and a.id = v.asociado_id),
    'notas', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'nombre', private.facturacion_nombre(n.clase, n.letra),
        'numero', private.facturacion_numero(n.punto_venta, n.numero), 'estado', n.estado, 'total', n.total) order by n.creado_en), '[]')
      from public.facturacion_comprobantes n where n.empresa_id = p_empresa and n.asociado_id = v.id and n.estado <> 'descartado'),
    -- Leyendas que lleva el PDF: Ley 27.743 (RG 5614) a consumidor final y la que ARCA pide en Factura A a monotributistas.
    'transparencia_fiscal', case when v.letra = 'B' then jsonb_build_object('iva_contenido', v.total_impuesto, 'otros_impuestos', 0) end,
    'leyenda_monotributo', v.letra = 'A' and v.receptor ->> 'condicion_iva' = 'monotributista');
end;
$function$;

-- ---------- Funciones vigentes: igual que antes, más la marca de la venta directa, los cargos y las notas ----------
drop function private.ventas_liberar_sobrante(uuid,uuid);
drop function public.post_sale(uuid,uuid,text,jsonb,uuid);
drop function public.post_sale_with_payment(uuid,uuid,text,jsonb,uuid,uuid,text,numeric,text,uuid);

CREATE OR REPLACE FUNCTION private.ventas_saldos(p_empresa uuid, p_cliente uuid DEFAULT NULL::uuid)
 RETURNS TABLE(venta_id uuid, numero bigint, cliente_id uuid, cliente_nombre text, autor_id uuid, pedido_id uuid, marca text, creado_en timestamp with time zone, vence_en date, a_cobrar numeric, aplicado numeric, pendiente numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select v.id, v.numero, v.cliente_id, v.cliente_nombre, v.autor_id, v.pedido_id, coalesce(p.marca, v.marca), v.creado_en,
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
  select (s.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, s.creado_en, case v.clase when 'cargo' then 'cargo' else 'venta' end, s.venta_id, s.numero,
      case v.clase when 'cargo' then v.nota else '' end, s.marca, s.vence_en, v.total_a_cobrar, 0
    from private.ventas_saldos(p_empresa, p_cliente) s join public.ventas v on v.empresa_id = p_empresa and v.id = s.venta_id
  union all
  select (j.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, j.creado_en, case when j.comprobante_id is null then j.tipo else 'nota_credito' end, v.id, v.numero, j.motivo, coalesce(p.marca, v.marca), null, 0, j.credito_a_cobrar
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

CREATE OR REPLACE FUNCTION private.ventas_liberar_sobrante(p_empresa uuid, p_venta uuid, p_autor uuid DEFAULT NULL::uuid)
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
      values (p_empresa, v.recibo_id, p_venta, -v_toma, 'devolucion', coalesce(p_autor, auth.uid()));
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
    'marca_requiere_autorizacion', v.marca_requiere_autorizacion, 'iva_sin_marca', v.iva_sin_marca, 'iva_con_factura', private.facturacion_suma_iva(p_empresa), 'descuento_maximo', v.descuento_maximo,
    'usa_marca', private.module_enabled(p_empresa, 'facturacion'), 'usa_stock', private.module_enabled(p_empresa, 'stock'),
    'puede_autorizar', private.puede_autorizar_ventas(p_empresa));
end;
$function$;

CREATE OR REPLACE FUNCTION public.post_sale(p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_mark text DEFAULT NULL::text)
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
  v_payload := jsonb_build_object('customer',p_customer,'note',btrim(p_note),'lines',p_lines)
    || case when p_mark is null then '{}'::jsonb else jsonb_build_object('mark',p_mark) end;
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
    cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,total_impuesto,impuestos_detalle,marca,vence_en)
  values(v_sale,p_company,v_number,p_request_id,v_payload,p_customer,
    v_customer.nombre,v_customer.identificacion_fiscal,btrim(p_note),v_total,auth.uid(),v_impuesto,v_impuestos,p_mark,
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

CREATE OR REPLACE FUNCTION public.post_sale_with_payment(p_company uuid, p_customer uuid, p_note text, p_lines jsonb, p_request_id uuid, p_payment_request_id uuid, p_payment_mode text, p_amount numeric, p_method text, p_account uuid, p_mark text DEFAULT NULL::text)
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
  v_sale:=public.post_sale(p_company,p_customer,p_note,p_lines,p_request_id,p_mark);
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
      (select count(*) from public.ventas s where s.empresa_id=p_company and s.clase='mercaderia' and (v_autor is null or s.autor_id=v_autor)));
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
        where s.empresa_id = p_company and s.clase = 'mercaderia' and (v_autor is null or s.autor_id=v_autor)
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

-- ---------- Acceso ----------
-- Todo se lee y se escribe por funciones: ni la aplicación ni el servidor tocan estas tablas directo.
do $$
declare v_tabla text; v_funcion regprocedure; v_nombre text;
begin
  foreach v_tabla in array array['public.facturacion_config', 'public.facturacion_puntos_venta', 'public.facturacion_comprobantes',
    'public.facturacion_comprobantes_lineas', 'private.facturacion_parametros'] loop
    execute format('alter table %s enable row level security', v_tabla);
    execute format('revoke all on table %s from public, anon, authenticated, service_role', v_tabla);
  end loop;
  for v_funcion, v_nombre in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
    and (p.proname like 'facturacion\_%' or p.proname in ('post_sale', 'post_sale_with_payment', 'ventas_liberar_sobrante')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
    if (select pronamespace from pg_proc where oid = v_funcion) = 'public'::regnamespace then
      -- Enviar y autorizar son solo del servidor: ningún usuario puede marcar algo como «Facturado».
      execute format('grant execute on function %s to %s', v_funcion,
        case when v_nombre in ('facturacion_iniciar_envio', 'facturacion_registrar_respuesta') then 'service_role' else 'authenticated' end);
    end if;
  end loop;
end $$;

commit;
