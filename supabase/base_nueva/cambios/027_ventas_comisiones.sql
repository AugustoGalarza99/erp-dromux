-- 027 · Ventas: comisiones de vendedores, gerentes y participaciones.
-- Al registrar una venta se guarda quién cobra comisión por ella y con qué porcentaje: cambiar después una regla, un equipo o una
--   opción no toca las ventas ya hechas. Las ventas anteriores a encender las comisiones no generan nada.
-- Lo ganado no se guarda: se calcula cada vez con los cobros y las devoluciones reales de la venta, siempre sobre el neto sin IVA.
-- Una liquidación paga la diferencia entre lo ganado hasta una fecha y lo ya liquidado. Por eso nada se paga dos veces, y un cobro
--   anulado o una devolución posterior se descuentan solos en la liquidación siguiente.
-- Todo empieza apagado en todas las empresas. Nada de lo que hoy se ve cambia.
begin;

-- ---------- Permisos ----------
update public.ajustes_permisos_catalogo set acciones = array['ver','editar','gestionar']::text[],
  ayuda = 'Ver la comisión propia y la del equipo. Editar: porcentajes, vendedores y gerentes. Gestionar: ver las de todos, liquidar y pagar.'
  where recurso = 'ventas_comisiones';
insert into public.ajustes_roles_permisos(empresa_id, rol_id, recurso, accion)
  select r.empresa_id, r.id, 'ventas_comisiones', 'gestionar' from public.ajustes_roles r where r.codigo = 'administrador' on conflict do nothing;

-- ---------- Datos nuevos ----------
alter table public.ventas_precios_config
  add column comisiones_activas boolean not null default false,
  -- cobrado: se gana a medida que el cliente paga · vendido: se gana al vender.
  add column comisiones_momento text not null default 'cobrado',
  add column comisiones_en_presupuesto boolean not null default true,
  -- Día del mes siguiente desde el que se paga lo liquidado. Es un recordatorio, no un bloqueo.
  add column comisiones_dia_pago integer,
  add constraint ventas_precios_config_comisiones_check check (comisiones_momento in ('cobrado', 'vendido') and comisiones_dia_pago between 1 and 28);

-- Personas que cobran comisión. Una misma persona puede vender y además ser gerente.
create table public.ventas_vendedores (
  empresa_id uuid not null,
  usuario_id uuid not null,
  vende boolean not null default false,
  gerente boolean not null default false,
  -- equipo: sobre lo que venden las personas a su cargo · empresa: sobre todas las ventas (por ejemplo, un dueño).
  alcance text not null default 'equipo',
  incluye_propias boolean not null default false,
  actualizado_en timestamptz not null default clock_timestamp(),
  actualizado_por uuid not null,
  constraint ventas_vendedores_pkey primary key (empresa_id, usuario_id),
  constraint ventas_vendedores_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_vendedores_usuario_fkey foreign key (usuario_id) references auth.users (id),
  constraint ventas_vendedores_alcance_check check (alcance in ('equipo', 'empresa'))
);

create table public.ventas_vendedores_equipos (
  empresa_id uuid not null,
  gerente_id uuid not null,
  vendedor_id uuid not null,
  constraint ventas_vendedores_equipos_pkey primary key (empresa_id, gerente_id, vendedor_id),
  constraint ventas_vendedores_equipos_gerente_fkey foreign key (empresa_id, gerente_id) references public.ventas_vendedores (empresa_id, usuario_id),
  constraint ventas_vendedores_equipos_vendedor_fkey foreign key (vendedor_id) references auth.users (id),
  constraint ventas_vendedores_equipos_distintos_check check (gerente_id <> vendedor_id)
);
create index ventas_vendedores_equipos_vendedor_idx on public.ventas_vendedores_equipos (empresa_id, vendedor_id);

-- Porcentajes con fecha. Solo se agregan: vale el último que ya empezó a regir. Sin porcentaje: desde esa fecha la regla no existe.
create table public.ventas_comisiones_porcentajes (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  papel text not null,
  persona_id uuid,
  lista_precio_id uuid,
  porcentaje numeric(5,2),
  vigente_desde date not null,
  orden bigint generated always as identity,
  autor_id uuid not null,
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_comisiones_porcentajes_pkey primary key (id),
  constraint ventas_comisiones_porcentajes_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_comisiones_porcentajes_persona_fkey foreign key (persona_id) references auth.users (id),
  constraint ventas_comisiones_porcentajes_lista_fkey foreign key (empresa_id, lista_precio_id) references public.ventas_listas_precios (empresa_id, id),
  constraint ventas_comisiones_porcentajes_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint ventas_comisiones_porcentajes_papel_check check (papel in ('vendedor', 'gerente') and (papel = 'vendedor' or persona_id is not null)),
  constraint ventas_comisiones_porcentajes_valor_check check (porcentaje between 0 and 100)
);
create index ventas_comisiones_porcentajes_idx on public.ventas_comisiones_porcentajes (empresa_id, papel, vigente_desde);

-- Una fila por venta que genera comisión: de quién es y cuándo se gana.
create table public.ventas_comisiones (
  empresa_id uuid not null,
  venta_id uuid not null,
  vendedor_id uuid,
  momento text not null,
  -- Cada cambio de vendedor: de quién, a quién, motivo, quién y cuándo.
  correcciones jsonb not null default '[]'::jsonb,
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_comisiones_pkey primary key (empresa_id, venta_id),
  constraint ventas_comisiones_venta_fkey foreign key (empresa_id, venta_id) references public.ventas (empresa_id, id),
  constraint ventas_comisiones_vendedor_fkey foreign key (vendedor_id) references auth.users (id),
  constraint ventas_comisiones_momento_check check (momento in ('cobrado', 'vendido')),
  constraint ventas_comisiones_correcciones_check check (jsonb_typeof(correcciones) = 'array')
);
create index ventas_comisiones_vendedor_idx on public.ventas_comisiones (empresa_id, vendedor_id);

-- Quién cobra por cada venta y el porcentaje que valía ese día, según la lista usada en cada producto.
create table public.ventas_comisiones_partes (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  venta_id uuid not null,
  persona_id uuid not null,
  papel text not null,
  lista_precio_id uuid,
  porcentaje numeric(5,2) not null,
  constraint ventas_comisiones_partes_pkey primary key (id),
  constraint ventas_comisiones_partes_unica_key unique nulls not distinct (empresa_id, venta_id, persona_id, papel, lista_precio_id),
  constraint ventas_comisiones_partes_venta_fkey foreign key (empresa_id, venta_id) references public.ventas_comisiones (empresa_id, venta_id),
  constraint ventas_comisiones_partes_persona_fkey foreign key (persona_id) references auth.users (id),
  constraint ventas_comisiones_partes_lista_fkey foreign key (empresa_id, lista_precio_id) references public.ventas_listas_precios (empresa_id, id),
  constraint ventas_comisiones_partes_papel_check check (papel in ('vendedor', 'gerente', 'participacion')),
  constraint ventas_comisiones_partes_porcentaje_check check (porcentaje > 0 and porcentaje <= 100)
);
create index ventas_comisiones_partes_persona_idx on public.ventas_comisiones_partes (empresa_id, persona_id, venta_id);

create table public.ventas_comisiones_liquidaciones (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  numero bigint not null,
  solicitud_id uuid not null,
  persona_id uuid not null,
  persona_nombre text not null,
  -- Desde es informativo: el día siguiente a la liquidación anterior.
  desde date,
  hasta date not null,
  pagar_desde date,
  importe numeric(18,2) not null,
  autor_id uuid not null,
  autor_nombre text not null default '',
  creado_en timestamptz not null default clock_timestamp(),
  anulada_en timestamptz,
  anulada_por uuid,
  anulada_por_nombre text,
  motivo_anulacion text,
  constraint ventas_comisiones_liquidaciones_pkey primary key (id),
  constraint ventas_comisiones_liquidaciones_empresa_id_key unique (empresa_id, id),
  constraint ventas_comisiones_liquidaciones_numero_key unique (empresa_id, numero),
  constraint ventas_comisiones_liquidaciones_solicitud_key unique (empresa_id, solicitud_id, persona_id),
  constraint ventas_comisiones_liquidaciones_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_comisiones_liquidaciones_persona_fkey foreign key (persona_id) references auth.users (id),
  constraint ventas_comisiones_liquidaciones_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint ventas_comisiones_liquidaciones_anulada_por_fkey foreign key (anulada_por) references auth.users (id),
  constraint ventas_comisiones_liquidaciones_importe_check check (importe > 0),
  constraint ventas_comisiones_liquidaciones_anulacion_check check (num_nonnulls(anulada_en, anulada_por, motivo_anulacion) in (0, 3)
    and length(btrim(motivo_anulacion)) between 5 and 300)
);
create index ventas_comisiones_liquidaciones_persona_idx on public.ventas_comisiones_liquidaciones (empresa_id, persona_id, hasta);

-- El detalle por venta, tal como se liquidó. Un importe negativo descuenta algo pagado antes de más.
create table public.ventas_comisiones_liquidaciones_lineas (
  empresa_id uuid not null,
  liquidacion_id uuid not null,
  venta_id uuid not null,
  papel text not null,
  venta_neto numeric(18,2) not null,
  base numeric(18,2) not null,
  porcentaje numeric(5,2),
  importe numeric(18,2) not null,
  constraint ventas_comisiones_liquidaciones_lineas_pkey primary key (empresa_id, liquidacion_id, venta_id, papel),
  constraint ventas_comisiones_liquidaciones_lineas_liquidacion_fkey foreign key (empresa_id, liquidacion_id)
    references public.ventas_comisiones_liquidaciones (empresa_id, id),
  constraint ventas_comisiones_liquidaciones_lineas_venta_fkey foreign key (empresa_id, venta_id) references public.ventas (empresa_id, id),
  constraint ventas_comisiones_liquidaciones_lineas_papel_check check (papel in ('vendedor', 'gerente', 'participacion')),
  constraint ventas_comisiones_liquidaciones_lineas_importe_check check (importe <> 0)
);
create index ventas_comisiones_liquidaciones_lineas_venta_idx on public.ventas_comisiones_liquidaciones_lineas (empresa_id, venta_id);

create table public.ventas_comisiones_pagos (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  liquidacion_id uuid not null,
  solicitud_id uuid not null,
  fecha date not null,
  medio_pago text not null,
  importe numeric(18,2) not null,
  nota text not null default '',
  cuenta_id uuid,
  movimiento_finanzas_id uuid,
  autor_id uuid not null,
  autor_nombre text not null default '',
  creado_en timestamptz not null default clock_timestamp(),
  anulado_en timestamptz,
  anulado_por uuid,
  anulado_por_nombre text,
  motivo_anulacion text,
  movimiento_anulacion_id uuid,
  constraint ventas_comisiones_pagos_pkey primary key (id),
  constraint ventas_comisiones_pagos_solicitud_key unique (empresa_id, solicitud_id),
  constraint ventas_comisiones_pagos_liquidacion_fkey foreign key (empresa_id, liquidacion_id)
    references public.ventas_comisiones_liquidaciones (empresa_id, id),
  constraint ventas_comisiones_pagos_cuenta_fkey foreign key (empresa_id, cuenta_id) references public.finanzas_cuentas (empresa_id, id),
  constraint ventas_comisiones_pagos_movimiento_fkey foreign key (empresa_id, movimiento_finanzas_id) references public.finanzas_movimientos (empresa_id, id),
  constraint ventas_comisiones_pagos_devuelto_fkey foreign key (empresa_id, movimiento_anulacion_id) references public.finanzas_movimientos (empresa_id, id),
  constraint ventas_comisiones_pagos_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint ventas_comisiones_pagos_anulado_por_fkey foreign key (anulado_por) references auth.users (id),
  constraint ventas_comisiones_pagos_medio_check check (medio_pago in ('efectivo', 'transferencia', 'otro')),
  constraint ventas_comisiones_pagos_importe_check check (importe > 0),
  constraint ventas_comisiones_pagos_nota_check check (length(nota) <= 300),
  constraint ventas_comisiones_pagos_cuenta_check check ((cuenta_id is null) = (movimiento_finanzas_id is null)),
  constraint ventas_comisiones_pagos_anulacion_check check (num_nonnulls(anulado_en, anulado_por, motivo_anulacion) in (0, 3)
    and length(btrim(motivo_anulacion)) between 5 and 300 and (movimiento_anulacion_id is null or anulado_en is not null))
);
-- Última barrera: una liquidación tiene un solo pago vigente.
create unique index ventas_comisiones_pagos_vigente_key on public.ventas_comisiones_pagos (empresa_id, liquidacion_id) where anulado_en is null;

-- ---------- Protección del historial ----------
create function private.ventas_comision_protegida()
returns trigger language plpgsql set search_path to ''
as $function$
declare v_libres text[] := case tg_table_name
  when 'ventas_comisiones_liquidaciones' then array['anulada_en', 'anulada_por', 'anulada_por_nombre', 'motivo_anulacion']
  when 'ventas_comisiones_pagos' then array['anulado_en', 'anulado_por', 'anulado_por_nombre', 'motivo_anulacion', 'movimiento_anulacion_id']
  else '{}'::text[] end;
begin
  if tg_op = 'DELETE' or (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres)
    or coalesce(to_jsonb(old) ->> 'anulada_en', to_jsonb(old) ->> 'anulado_en') is not null then
    raise exception 'El historial de comisiones no se modifica ni se borra: anulá y volvé a hacer'; end if;
  return new;
end;
$function$;
create trigger ventas_comisiones_porcentajes_protegido before update or delete on public.ventas_comisiones_porcentajes
  for each row execute function private.ventas_comision_protegida();
create trigger ventas_comisiones_liquidaciones_protegido before update or delete on public.ventas_comisiones_liquidaciones
  for each row execute function private.ventas_comision_protegida();
create trigger ventas_comisiones_liquidaciones_lineas_protegido before update or delete on public.ventas_comisiones_liquidaciones_lineas
  for each row execute function private.ventas_comision_protegida();
create trigger ventas_comisiones_pagos_protegido before update or delete on public.ventas_comisiones_pagos
  for each row execute function private.ventas_comision_protegida();

-- ---------- Quién ve qué ----------
-- Ve las comisiones de todos quien las configura o las liquida. El resto, la suya; un gerente, además, lo que vende su equipo.
create function private.ventas_comisiones_de_todos(p_empresa uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar') or private.has_permission(p_empresa, 'ventas_comisiones', 'editar')
$function$;

create function private.ventas_comisiones_a_cargo(p_empresa uuid, p_persona uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select exists (select 1 from public.ventas_vendedores g join public.ventas_vendedores_equipos e on e.empresa_id = g.empresa_id and e.gerente_id = g.usuario_id
    where g.empresa_id = p_empresa and g.usuario_id = (select auth.uid()) and g.gerente and g.alcance = 'equipo' and e.vendedor_id = p_persona)
$function$;

-- ---------- Qué le corresponde a cada venta ----------
-- El porcentaje más específico que rige ese día: persona y lista, persona, lista, general. Para un gerente, solo los propios.
create function private.ventas_comision_porcentaje(p_empresa uuid, p_papel text, p_persona uuid, p_lista uuid, p_fecha date)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select x.porcentaje from (
    select distinct on (n.nivel) n.nivel, r.porcentaje from public.ventas_comisiones_porcentajes r
    cross join lateral (select case when r.persona_id is not null and r.lista_precio_id is not null then 1
      when r.persona_id is not null then 2 when r.lista_precio_id is not null then 3 else 4 end as nivel) n
    where r.empresa_id = p_empresa and r.papel = p_papel and r.vigente_desde <= p_fecha
      and (r.persona_id is null or r.persona_id = p_persona) and (r.lista_precio_id is null or r.lista_precio_id = p_lista)
    order by n.nivel, r.vigente_desde desc, r.orden desc) x
  where x.porcentaje is not null order by x.nivel limit 1
$function$;

-- Guarda quién cobra por una venta. Con p_solo_vendedor rehace el vendedor y sus gerentes, sin tocar las participaciones.
create function private.ventas_anotar_partes(p_empresa uuid, p_venta uuid, p_vendedor uuid, p_solo_vendedor boolean)
returns void language sql security definer set search_path to ''
as $function$
  insert into public.ventas_comisiones_partes(empresa_id, venta_id, persona_id, papel, lista_precio_id, porcentaje)
  select p_empresa, p_venta, q.persona_id, q.papel, l.lista_precio_id, t.porcentaje
  from public.ventas v
  cross join lateral (select distinct x.lista_precio_id from public.ventas_lineas x where x.empresa_id = p_empresa and x.venta_id = p_venta) l
  cross join lateral (
    select p_vendedor as persona_id, 'vendedor' as papel where p_vendedor is not null
    union all
    select g.usuario_id, case g.alcance when 'empresa' then 'participacion' else 'gerente' end
    from public.ventas_vendedores g
    join public.empresas_usuarios m on m.empresa_id = g.empresa_id and m.usuario_id = g.usuario_id and m.activo
    where g.empresa_id = p_empresa and g.gerente and case g.alcance when 'empresa' then not p_solo_vendedor
      else (g.incluye_propias and g.usuario_id = p_vendedor) or exists (select 1 from public.ventas_vendedores_equipos e
        where e.empresa_id = p_empresa and e.gerente_id = g.usuario_id and e.vendedor_id = p_vendedor) end) q
  cross join lateral (select private.ventas_comision_porcentaje(p_empresa, case q.papel when 'vendedor' then 'vendedor' else 'gerente' end,
    q.persona_id, l.lista_precio_id, (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date) as porcentaje) t
  where v.empresa_id = p_empresa and v.id = p_venta and t.porcentaje > 0
$function$;

-- La venta es de quien figura en ella si está cargado como vendedor; si no (la registró la administración), del vendedor del cliente.
-- Se ejecuta al final de la operación, cuando ya están todos los productos.
create function private.ventas_anotar_comision()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_momento text; v_vendedor uuid;
begin
  select f.comisiones_momento into v_momento from public.ventas_precios_config f where f.empresa_id = new.empresa_id and f.comisiones_activas
    and (f.comisiones_en_presupuesto or coalesce(new.marca, (select p.marca from public.ventas_pedidos p
      where p.empresa_id = new.empresa_id and p.id = new.pedido_id), '') <> 'presupuesto');
  if not found then return null; end if;
  select s.usuario_id into v_vendedor from public.ventas_vendedores s
    join public.empresas_usuarios m on m.empresa_id = s.empresa_id and m.usuario_id = s.usuario_id and m.activo
    where s.empresa_id = new.empresa_id and s.vende and s.usuario_id in (new.autor_id,
      (select c.vendedor_id from public.ventas_clientes c where c.empresa_id = new.empresa_id and c.id = new.cliente_id))
    order by s.usuario_id = new.autor_id desc limit 1;
  insert into public.ventas_comisiones(empresa_id, venta_id, vendedor_id, momento) values (new.empresa_id, new.id, v_vendedor, v_momento)
    on conflict do nothing;
  if found then perform private.ventas_anotar_partes(new.empresa_id, new.id, v_vendedor, false); end if;
  return null;
end;
$function$;
create constraint trigger ventas_anotar_comision after insert on public.ventas deferrable initially deferred
  for each row when (new.clase = 'mercaderia') execute function private.ventas_anotar_comision();

-- ---------- Cálculo ----------
-- Lo ganado hasta una fecha, por venta, persona y papel. Es el único cálculo de comisiones.
--   neto: lo vendido sin IVA menos devoluciones y bonificaciones · cobrado: la parte de ese neto que ya cuenta para la comisión.
--   Un recibo anulado no cuenta nunca. Un cobro vale por la fecha del recibo; una seña o un saldo a favor, por el día en que se usó.
--   Cada consulta se planifica con sus datos (force_custom_plan): con miles de ventas, el plan genérico tardaba cien veces más.
--   Se redondea una sola vez, sobre lo acumulado: cobrando en partes, la suma da los mismos centavos que cobrando todo junto.
create function private.ventas_comisiones_ganadas(p_empresa uuid, p_hasta date, p_persona uuid default null, p_venta uuid default null)
returns table(venta_id uuid, persona_id uuid, papel text, neto numeric, cobrado numeric, porcentaje numeric, comision numeric, ganada numeric)
language plpgsql stable security definer set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
#variable_conflict use_column
begin
  return query
  with elegidas as materialized (
    select c.venta_id, c.momento, v.total, v.total_a_cobrar from public.ventas_comisiones c
    join public.ventas v on v.empresa_id = c.empresa_id and v.id = c.venta_id
    where c.empresa_id = p_empresa and (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date <= p_hasta
      and (p_venta is null or c.venta_id = p_venta)
      and (p_persona is null or exists (select 1 from public.ventas_comisiones_partes p where p.empresa_id = p_empresa
        and p.persona_id = p_persona and p.venta_id = c.venta_id))
  ), ajustes as materialized (
    select j.id, j.venta_id, j.credito_total, j.credito_a_cobrar from public.ventas_ajustes j join elegidas e on e.venta_id = j.venta_id
    where j.empresa_id = p_empresa and (j.creado_en at time zone 'America/Argentina/Buenos_Aires')::date <= p_hasta
  ), devueltas as (
    select a.venta_id, x.venta_linea, sum(x.credito_importe) as credito from ajustes a
    join public.ventas_ajustes_lineas x on x.empresa_id = p_empresa and x.ajuste_id = a.id group by a.venta_id, x.venta_linea
  ), creditos as (
    select a.venta_id, sum(a.credito_total) as neto, sum(a.credito_a_cobrar) as a_cobrar from ajustes a group by a.venta_id
  ), aplicado as (
    select a.venta_id, sum(a.importe) as importe from public.ventas_aplicaciones a join elegidas e on e.venta_id = a.venta_id
    join public.ventas_recibos r on r.empresa_id = a.empresa_id and r.id = a.recibo_id
    where a.empresa_id = p_empresa and r.anulado_en is null
      and case a.origen when 'cobro' then r.fecha else (a.creado_en at time zone 'America/Argentina/Buenos_Aires')::date end <= p_hasta
    group by a.venta_id
  ), renglones as (
    select l.venta_id, coalesce(l.lista_precio_id, '00000000-0000-0000-0000-000000000000') as lista, sum(l.total_linea - coalesce(d.credito, 0)) as neto
    from public.ventas_lineas l join elegidas e on e.venta_id = l.venta_id
    left join devueltas d on d.venta_id = l.venta_id and d.venta_linea = l.linea
    where l.empresa_id = p_empresa group by 1, 2
  ), totales as (
    select x.venta_id, sum(x.neto) as neto, count(*) as listas from renglones x group by x.venta_id
  ), situacion as (
    select e.venta_id, e.momento, greatest(e.total - coalesce(c.neto, 0), 0) as neto, e.total_a_cobrar - coalesce(c.a_cobrar, 0) as a_cobrar,
      greatest(coalesce(a.importe, 0), 0) as aplicado, r.neto as neto_renglones
    from elegidas e left join creditos c on c.venta_id = e.venta_id left join aplicado a on a.venta_id = e.venta_id
    join totales r on r.venta_id = e.venta_id
  ), partes as (
    select p.venta_id, p.persona_id, p.papel, sum(r.neto * p.porcentaje) / 100 as comision,
      -- Con porcentajes distintos según el producto no hay uno solo para mostrar.
      case when min(p.porcentaje) = max(p.porcentaje) and count(*) = min(t.listas) then min(p.porcentaje) end as porcentaje
    from public.ventas_comisiones_partes p join renglones r on r.venta_id = p.venta_id
      and r.lista = coalesce(p.lista_precio_id, '00000000-0000-0000-0000-000000000000')
    join totales t on t.venta_id = p.venta_id
    where p.empresa_id = p_empresa and (p_persona is null or p.persona_id = p_persona) group by p.venta_id, p.persona_id, p.papel
  )
  -- Primero se multiplica y al final se divide, una sola vez: así no se pierden centavos.
  select s.venta_id, p.persona_id, p.papel, s.neto,
    case when s.momento = 'vendido' then s.neto when s.a_cobrar <= 0 then 0 else round(s.neto * least(s.aplicado, s.a_cobrar) / s.a_cobrar, 2) end,
    p.porcentaje,
    case when s.neto_renglones <= 0 then 0 else round(p.comision * s.neto / s.neto_renglones, 2) end,
    case when s.neto_renglones <= 0 then 0 when s.momento = 'vendido' then round(p.comision * s.neto / s.neto_renglones, 2)
      when s.a_cobrar <= 0 then 0 else round(p.comision * s.neto * least(s.aplicado, s.a_cobrar) / (s.neto_renglones * s.a_cobrar), 2) end
  from situacion s join partes p on p.venta_id = s.venta_id;
end;
$function$;

-- Lo ganado menos lo ya liquidado. Incluye lo liquidado de ventas que después cambiaron de vendedor: queda en contra.
create function private.ventas_comisiones_saldos(p_empresa uuid, p_hasta date, p_persona uuid default null)
returns table(venta_id uuid, persona_id uuid, papel text, neto numeric, cobrado numeric, porcentaje numeric, comision numeric, ganada numeric,
  liquidada numeric, base numeric, por_liquidar numeric)
language plpgsql stable security definer set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
#variable_conflict use_column
begin
  return query
  select coalesce(g.venta_id, l.venta_id), coalesce(g.persona_id, l.persona_id), coalesce(g.papel, l.papel), coalesce(g.neto, 0), coalesce(g.cobrado, 0), g.porcentaje, coalesce(g.comision, 0), coalesce(g.ganada, 0),
    coalesce(l.importe, 0), coalesce(g.cobrado, 0) - coalesce(l.base, 0), coalesce(g.ganada, 0) - coalesce(l.importe, 0)
  from private.ventas_comisiones_ganadas(p_empresa, p_hasta, p_persona) g
  full join (select x.venta_id, q.persona_id, x.papel, sum(x.base) as base, sum(x.importe) as importe
    from public.ventas_comisiones_liquidaciones q
    join public.ventas_comisiones_liquidaciones_lineas x on x.empresa_id = q.empresa_id and x.liquidacion_id = q.id
    where q.empresa_id = p_empresa and q.anulada_en is null and (p_persona is null or q.persona_id = p_persona)
    group by x.venta_id, q.persona_id, x.papel) l
    on l.venta_id = g.venta_id and l.persona_id = g.persona_id and l.papel = g.papel;
end;
$function$;

-- Lo de cada persona pasa de a una: dos liquidaciones o pagos a la vez se ordenan solos.
create function private.ventas_tomar_comisiones(p_empresa uuid, p_persona uuid)
returns void language sql security definer set search_path to ''
as $function$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comisiones:' || p_empresa::text || ':' || p_persona::text, 0))
$function$;

-- ---------- Configuración ----------
create function public.ventas_opciones_comisiones(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.ventas_comisiones_de_todos(p_empresa) then
    raise exception 'Sin permiso para ver la configuración de comisiones' using errcode = '42501'; end if;
  return (select jsonb_build_object('activas', coalesce(f.comisiones_activas, false), 'momento', coalesce(f.comisiones_momento, 'cobrado'),
      'en_presupuesto', coalesce(f.comisiones_en_presupuesto, true), 'dia_pago', f.comisiones_dia_pago,
      'con_finanzas', private.module_enabled(p_empresa, 'finanzas'))
    from (select 1) u left join public.ventas_precios_config f on f.empresa_id = p_empresa)
  || jsonb_build_object(
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('persona_id', x.usuario_id, 'nombre', x.nombre, 'activa', x.activa,
        'vende', coalesce(s.vende, false), 'gerente', coalesce(s.gerente, false), 'alcance', coalesce(s.alcance, 'equipo'),
        'incluye_propias', coalesce(s.incluye_propias, false),
        'equipo', (select coalesce(jsonb_agg(e.vendedor_id order by e.vendedor_id), '[]') from public.ventas_vendedores_equipos e
          where e.empresa_id = p_empresa and e.gerente_id = x.usuario_id)) order by x.activa desc, x.nombre, x.usuario_id), '[]')
      from (select u.usuario_id, private.nombre_de_usuario(p_empresa, u.usuario_id) as nombre, bool_or(u.activa) as activa
        from (select m.usuario_id, m.activo as activa from public.empresas_usuarios m where m.empresa_id = p_empresa
          union all select v.usuario_id, false from public.ventas_vendedores v where v.empresa_id = p_empresa) u group by u.usuario_id) x
      left join public.ventas_vendedores s on s.empresa_id = p_empresa and s.usuario_id = x.usuario_id
      where x.activa or s.usuario_id is not null),
    'listas', (select coalesce(jsonb_agg(jsonb_build_object('lista_id', l.id, 'nombre', l.nombre) order by l.nombre, l.id), '[]')
      from public.ventas_listas_precios l where l.empresa_id = p_empresa and not l.archivado),
    'porcentajes', (select coalesce(jsonb_agg(jsonb_build_object('papel', r.papel, 'persona_id', r.persona_id, 'lista_id', r.lista_precio_id,
        'porcentaje', r.porcentaje, 'vigente_desde', r.vigente_desde)), '[]')
      from (select distinct on (p.papel, p.persona_id, p.lista_precio_id) p.* from public.ventas_comisiones_porcentajes p
        where p.empresa_id = p_empresa and p.vigente_desde <= v_hoy order by p.papel, p.persona_id, p.lista_precio_id, p.vigente_desde desc, p.orden desc) r
      where r.porcentaje is not null),
    -- Cambios que todavía no empezaron a regir. Un porcentaje vacío quita la regla.
    'programados', (select coalesce(jsonb_agg(jsonb_build_object('papel', r.papel, 'persona_id', r.persona_id, 'lista_id', r.lista_precio_id,
        'porcentaje', r.porcentaje, 'vigente_desde', r.vigente_desde) order by r.vigente_desde, r.orden), '[]')
      from (select distinct on (p.papel, p.persona_id, p.lista_precio_id, p.vigente_desde) p.* from public.ventas_comisiones_porcentajes p
        where p.empresa_id = p_empresa and p.vigente_desde > v_hoy order by p.papel, p.persona_id, p.lista_precio_id, p.vigente_desde, p.orden desc) r));
end;
$function$;

create function public.ventas_guardar_opciones_comisiones(p_empresa uuid, p_datos jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_dia numeric := private.leer_numero(p_datos, 'dia_pago', 'el día de pago');
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'editar') then
    raise exception 'Sin permiso para configurar comisiones' using errcode = '42501'; end if;
  if jsonb_typeof(p_datos -> 'activas') is distinct from 'boolean' or jsonb_typeof(p_datos -> 'en_presupuesto') is distinct from 'boolean'
    or coalesce(p_datos ->> 'momento', '') not in ('cobrado', 'vendido') then raise exception 'Revisá las opciones de comisiones'; end if;
  if v_dia is not null and (v_dia not between 1 and 28 or v_dia <> trunc(v_dia)) then raise exception 'El día de pago va del 1 al 28'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  insert into public.ventas_precios_config(empresa_id, comisiones_activas, comisiones_momento, comisiones_en_presupuesto, comisiones_dia_pago, actualizado_por)
    values (p_empresa, (p_datos ->> 'activas')::boolean, p_datos ->> 'momento', (p_datos ->> 'en_presupuesto')::boolean, v_dia, auth.uid())
  on conflict (empresa_id) do update set comisiones_activas = excluded.comisiones_activas, comisiones_momento = excluded.comisiones_momento,
    comisiones_en_presupuesto = excluded.comisiones_en_presupuesto, comisiones_dia_pago = excluded.comisiones_dia_pago,
    actualizado_por = excluded.actualizado_por, actualizado_en = clock_timestamp();
end;
$function$;

-- Prende o apaga a una persona como vendedor o gerente, y define su equipo. Apagarla no toca lo que ya ganó.
create function public.ventas_guardar_vendedor(p_empresa uuid, p_persona uuid, p_datos jsonb)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_equipo uuid[]; v_prendida boolean;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'editar') then
    raise exception 'Sin permiso para configurar comisiones' using errcode = '42501'; end if;
  if jsonb_typeof(p_datos -> 'vende') is distinct from 'boolean' or jsonb_typeof(p_datos -> 'gerente') is distinct from 'boolean'
    or jsonb_typeof(p_datos -> 'incluye_propias') is distinct from 'boolean' or coalesce(p_datos ->> 'alcance', '') not in ('equipo', 'empresa')
    or jsonb_typeof(p_datos -> 'equipo') is distinct from 'array' or jsonb_array_length(p_datos -> 'equipo') > 500 then
    raise exception 'Revisá los datos de la persona'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select coalesce(array_agg(distinct private.leer_uuid(jsonb_build_object('id', x.value), 'id', 'el equipo')), '{}') into v_equipo
    from jsonb_array_elements(p_datos -> 'equipo') x;
  v_prendida := (p_datos ->> 'vende')::boolean or (p_datos ->> 'gerente')::boolean;
  if not exists (select 1 from public.empresas_usuarios m where m.empresa_id = p_empresa and m.usuario_id = p_persona and (m.activo or not v_prendida)) then
    raise exception 'Esa persona no es un usuario activo de la empresa'; end if;
  if p_persona = any (v_equipo) then raise exception 'Una persona no integra su propio equipo: usá «incluye sus propias ventas»'; end if;
  if exists (select 1 from unnest(v_equipo) q(id) where not exists (select 1 from public.empresas_usuarios m
      where m.empresa_id = p_empresa and m.usuario_id = q.id)) then raise exception 'En el equipo hay alguien que no es de la empresa'; end if;
  insert into public.ventas_vendedores(empresa_id, usuario_id, vende, gerente, alcance, incluye_propias, actualizado_por)
    values (p_empresa, p_persona, (p_datos ->> 'vende')::boolean, (p_datos ->> 'gerente')::boolean, p_datos ->> 'alcance',
      (p_datos ->> 'incluye_propias')::boolean, auth.uid())
  on conflict (empresa_id, usuario_id) do update set vende = excluded.vende, gerente = excluded.gerente, alcance = excluded.alcance,
    incluye_propias = excluded.incluye_propias, actualizado_por = excluded.actualizado_por, actualizado_en = clock_timestamp();
  delete from public.ventas_vendedores_equipos where empresa_id = p_empresa and gerente_id = p_persona and vendedor_id <> all (v_equipo);
  insert into public.ventas_vendedores_equipos(empresa_id, gerente_id, vendedor_id) select p_empresa, p_persona, q.id from unnest(v_equipo) q(id)
    on conflict do nothing;
end;
$function$;

-- Guarda varios porcentajes juntos. Rigen desde hoy o desde una fecha futura: nunca cambian ventas ya hechas.
create function public.ventas_guardar_porcentajes(p_empresa uuid, p_porcentajes jsonb)
returns integer language plpgsql security definer set search_path to ''
as $function$
declare v_dato jsonb; v_papel text; v_persona uuid; v_lista uuid; v_valor numeric; v_desde date; v_actual numeric; v_cambios integer := 0;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'editar') then
    raise exception 'Sin permiso para configurar comisiones' using errcode = '42501'; end if;
  if jsonb_typeof(p_porcentajes) is distinct from 'array' or jsonb_array_length(p_porcentajes) not between 1 and 1000 then
    raise exception 'Indicá qué porcentajes cambian (hasta 1000 por vez)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('comisiones-porcentajes:' || p_empresa::text, 0));
  for v_dato in select value from jsonb_array_elements(p_porcentajes) loop
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá los porcentajes'; end if;
    v_papel := v_dato ->> 'papel';
    v_persona := private.leer_uuid(v_dato, 'persona_id', 'la persona');
    v_lista := private.leer_uuid(v_dato, 'lista_id', 'la lista');
    v_valor := private.leer_numero(v_dato, 'porcentaje', 'el porcentaje');
    if coalesce(v_dato ->> 'vigente_desde', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Indicá desde qué fecha rige cada porcentaje'; end if;
    v_desde := (v_dato ->> 'vigente_desde')::date;
    if v_papel is null or v_papel not in ('vendedor', 'gerente') or (v_papel = 'gerente' and v_persona is null) then raise exception 'Revisá a quién corresponde cada porcentaje'; end if;
    if v_valor is not null and (v_valor not between 0 and 100 or v_valor <> round(v_valor, 2)) then
      raise exception 'Un porcentaje va de 0 a 100, con hasta dos decimales'; end if;
    if v_desde < v_hoy or v_desde > v_hoy + 730 then raise exception 'Un porcentaje rige desde hoy o desde una fecha futura: las ventas hechas conservan el suyo'; end if;
    if v_persona is not null and not exists (select 1 from public.ventas_vendedores s where s.empresa_id = p_empresa and s.usuario_id = v_persona) then
      raise exception 'Primero cargá a esa persona como vendedor o gerente'; end if;
    if v_lista is not null and not exists (select 1 from public.ventas_listas_precios l where l.empresa_id = p_empresa and l.id = v_lista) then
      raise exception 'Lista de precios inexistente'; end if;
    -- Repetir lo que ya rige no agrega nada: un doble clic no ensucia el historial.
    select r.porcentaje into v_actual from public.ventas_comisiones_porcentajes r where r.empresa_id = p_empresa and r.papel = v_papel
      and r.persona_id is not distinct from v_persona and r.lista_precio_id is not distinct from v_lista and r.vigente_desde <= v_desde
      order by r.vigente_desde desc, r.orden desc limit 1;
    continue when v_actual is not distinct from v_valor;
    insert into public.ventas_comisiones_porcentajes(empresa_id, papel, persona_id, lista_precio_id, porcentaje, vigente_desde, autor_id)
      values (p_empresa, v_papel, v_persona, v_lista, v_valor, v_desde, auth.uid());
    v_cambios := v_cambios + 1;
  end loop;
  return v_cambios;
end;
$function$;

-- Corrige de quién es una venta, o le da comisión a una que no la tenía. Usa los porcentajes que regían el día de la venta y el
-- equipo de hoy. Si ya se había liquidado a otra persona, a esa persona se le descuenta en su próxima liquidación.
create function public.ventas_corregir_comision(p_empresa uuid, p_venta uuid, p_vendedor uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.ventas_comisiones%rowtype; v_nueva boolean; v_momento text; v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar') then
    raise exception 'Sin permiso para corregir comisiones' using errcode = '42501'; end if;
  if length(v_motivo) not between 5 and 300 then raise exception 'Indicá un motivo de al menos cinco caracteres'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  if not exists (select 1 from public.ventas s where s.empresa_id = p_empresa and s.id = p_venta and s.clase = 'mercaderia') then
    raise exception 'Venta inexistente'; end if;
  if p_vendedor is not null and not exists (select 1 from public.ventas_vendedores s where s.empresa_id = p_empresa and s.usuario_id = p_vendedor and s.vende) then
    raise exception 'Esa persona no está cargada como vendedor'; end if;
  select f.comisiones_momento into v_momento from public.ventas_precios_config f where f.empresa_id = p_empresa and f.comisiones_activas;
  if not found then raise exception 'Las comisiones están apagadas'; end if;
  insert into public.ventas_comisiones(empresa_id, venta_id, momento) values (p_empresa, p_venta, v_momento) on conflict do nothing;
  v_nueva := found;
  select * into v from public.ventas_comisiones where empresa_id = p_empresa and venta_id = p_venta for update;
  if not v_nueva and v.vendedor_id is not distinct from p_vendedor then raise exception 'La venta ya figura así'; end if;
  update public.ventas_comisiones set vendedor_id = p_vendedor, correcciones = correcciones || jsonb_build_object('antes', v.vendedor_id,
      'despues', p_vendedor, 'motivo', v_motivo, 'autor_id', auth.uid(), 'autor', private.nombre_de_usuario(p_empresa, auth.uid()), 'fecha', clock_timestamp())
    where empresa_id = p_empresa and venta_id = p_venta;
  delete from public.ventas_comisiones_partes where empresa_id = p_empresa and venta_id = p_venta and papel <> 'participacion';
  perform private.ventas_anotar_partes(p_empresa, p_venta, p_vendedor, not v_nueva);
  if p_vendedor is not null and not exists (select 1 from public.ventas_comisiones_partes where empresa_id = p_empresa and venta_id = p_venta
      and papel = 'vendedor') then raise exception 'El día de esa venta no regía ningún porcentaje para esa persona'; end if;
end;
$function$;

-- ---------- Liquidar y pagar ----------
-- p_personas: [{persona_id, importe}] con lo que se vio en pantalla. Si algo cambió desde entonces, no se liquida nada.
create function public.ventas_liquidar_comisiones(p_empresa uuid, p_hasta date, p_personas jsonb, p_solicitud uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
  -- Siempre en el mismo orden: dos personas liquidando a la vez no se traban.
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

-- Anular devuelve todo su detalle a «por liquidar». Si está pagada, primero se anula el pago.
create function public.ventas_anular_liquidacion(p_empresa uuid, p_liquidacion uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.ventas_comisiones_liquidaciones%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar') then
    raise exception 'Sin permiso para anular liquidaciones' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_motivo, ''))) not between 5 and 300 then raise exception 'Indicá un motivo de al menos cinco caracteres'; end if;
  select * into v from public.ventas_comisiones_liquidaciones where empresa_id = p_empresa and id = p_liquidacion;
  if not found then raise exception 'Liquidación inexistente'; end if;
  perform private.ventas_tomar_comisiones(p_empresa, v.persona_id);
  select * into v from public.ventas_comisiones_liquidaciones where empresa_id = p_empresa and id = p_liquidacion for update;
  if v.anulada_en is not null then raise exception 'Esta liquidación ya fue anulada'; end if;
  if exists (select 1 from public.ventas_comisiones_pagos g where g.empresa_id = p_empresa and g.liquidacion_id = p_liquidacion and g.anulado_en is null) then
    raise exception 'Esta liquidación está pagada: anulá primero el pago'; end if;
  update public.ventas_comisiones_liquidaciones set anulada_en = clock_timestamp(), anulada_por = auth.uid(),
    anulada_por_nombre = private.nombre_de_usuario(p_empresa, auth.uid()), motivo_anulacion = btrim(p_motivo)
    where empresa_id = p_empresa and id = p_liquidacion;
end;
$function$;

-- Con el módulo Finanzas la plata sale de una cuenta; sin él, el pago solo queda anotado.
create function public.ventas_pagar_liquidacion(p_empresa uuid, p_liquidacion uuid, p_datos jsonb, p_solicitud uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v public.ventas_comisiones_liquidaciones%rowtype; v_previo public.ventas_comisiones_pagos%rowtype; v_id uuid := gen_random_uuid(); v_movimiento uuid;
  v_cuenta uuid := private.leer_uuid(p_datos, 'cuenta_id', 'la cuenta'); v_medio text := p_datos ->> 'medio_pago'; v_nota text := btrim(coalesce(p_datos ->> 'nota', ''));
  v_fecha date; v_finanzas boolean := private.module_enabled(p_empresa, 'finanzas'); v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'gestionar')
    or (v_finanzas and not (private.has_permission(p_empresa, 'finanzas', 'crear') and private.has_permission(p_empresa, 'finanzas', 'ver'))) then
    raise exception 'Sin permiso para pagar comisiones' using errcode = '42501'; end if;
  if coalesce(p_datos ->> 'fecha', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Indicá la fecha del pago'; end if;
  v_fecha := (p_datos ->> 'fecha')::date;
  if p_solicitud is null or v_fecha > v_hoy or v_fecha < v_hoy - 730 or length(v_nota) > 300 or v_medio is null
    or v_medio not in ('efectivo', 'transferencia', 'otro') then raise exception 'Revisá la fecha y el medio del pago'; end if;
  if v_finanzas is distinct from (v_cuenta is not null) then raise exception 'Elegí de qué cuenta sale el dinero'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select * into v from public.ventas_comisiones_liquidaciones where empresa_id = p_empresa and id = p_liquidacion;
  if not found then raise exception 'Liquidación inexistente'; end if;
  perform private.ventas_tomar_comisiones(p_empresa, v.persona_id);
  select * into v_previo from public.ventas_comisiones_pagos where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.liquidacion_id <> p_liquidacion or v_previo.fecha <> v_fecha or v_previo.medio_pago <> v_medio
      or v_previo.cuenta_id is distinct from v_cuenta or v_previo.nota <> v_nota then raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_previo.id;
  end if;
  select * into v from public.ventas_comisiones_liquidaciones where empresa_id = p_empresa and id = p_liquidacion for update;
  if v.anulada_en is not null then raise exception 'Esta liquidación está anulada'; end if;
  if exists (select 1 from public.ventas_comisiones_pagos g where g.empresa_id = p_empresa and g.liquidacion_id = p_liquidacion and g.anulado_en is null) then
    raise exception 'Esta liquidación ya está pagada'; end if;
  if v_cuenta is not null then
    if not exists (select 1 from public.finanzas_cuentas a where a.empresa_id = p_empresa and a.id = v_cuenta and a.activo
        and (v_medio <> 'efectivo' or a.tipo = 'caja')) then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
    v_movimiento := public.post_treasury_entry(p_empresa, v_cuenta, 'egreso', v.importe, null,
      left('Comisiones de ' || v.persona_nombre || ' · liquidación Nº ' || v.numero, 240), v_fecha, p_solicitud, null);
  end if;
  insert into public.ventas_comisiones_pagos(id, empresa_id, liquidacion_id, solicitud_id, fecha, medio_pago, importe, nota, cuenta_id, movimiento_finanzas_id, autor_id, autor_nombre)
    values (v_id, p_empresa, p_liquidacion, p_solicitud, v_fecha, v_medio, v.importe, v_nota, v_cuenta, v_movimiento, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid()));
  return v_id;
end;
$function$;

-- Deshace un pago cargado por error. Si había salido de una cuenta, vuelve a entrar en la misma, con fecha de hoy.
create function public.ventas_anular_pago_liquidacion(p_empresa uuid, p_liquidacion uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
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
  if v_pago.cuenta_id is not null then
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

-- ---------- Consultas para las pantallas ----------
-- Una fila por persona: lo ganado, lo liquidado, lo que falta liquidar y lo que falta cobrar del cliente.
-- De su equipo, un gerente ve solo la comisión por ventas: no lo que esas personas cobran por otros papeles ni sus pagos.
create function public.ventas_resumen_comisiones(p_empresa uuid, p_hasta date default null, p_busqueda text default '', p_pagina integer default 0, p_tamano integer default 50)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_hasta date := least(coalesce(p_hasta, v_hoy), v_hoy);
  v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 50), 1), 200);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 50), 1), 200);
  v_todos boolean := private.ventas_comisiones_de_todos(p_empresa); v_yo uuid := auth.uid();
begin
  if v_yo is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver') then
    raise exception 'Sin permiso para ver comisiones' using errcode = '42501'; end if;
  if length(v_texto) > 100 then raise exception 'Búsqueda demasiado larga'; end if;
  return (
    with visibles as materialized (
      select u.id, u.id = v_yo or v_todos as completa, private.nombre_de_usuario(p_empresa, u.id) as nombre
      from (select s.usuario_id as id from public.ventas_vendedores s where s.empresa_id = p_empresa
        union select p.persona_id from public.ventas_comisiones_partes p where p.empresa_id = p_empresa
        union select q.persona_id from public.ventas_comisiones_liquidaciones q where q.empresa_id = p_empresa) u
      where v_todos or u.id = v_yo or private.ventas_comisiones_a_cargo(p_empresa, u.id)
    ), ultimas as (
      select q.persona_id, max(q.hasta) as hasta, sum(q.importe) filter (where not exists (select 1 from public.ventas_comisiones_pagos g
        where g.empresa_id = q.empresa_id and g.liquidacion_id = q.id and g.anulado_en is null)) as sin_pagar
      from public.ventas_comisiones_liquidaciones q where q.empresa_id = p_empresa and q.anulada_en is null group by q.persona_id
    ), sumas as (
      select s.persona_id, sum(s.ganada) as ganada, sum(s.liquidada) as liquidada, sum(s.por_liquidar) as por_liquidar, sum(s.comision - s.ganada) as por_cobrar,
        count(*) filter (where s.por_liquidar <> 0) as ventas
      from private.ventas_comisiones_saldos(p_empresa, v_hasta, case when v_todos or exists (select 1 from visibles where id <> v_yo) then null else v_yo end) s
      join visibles x on x.id = s.persona_id where x.completa or s.papel = 'vendedor' group by s.persona_id
    ), filas as (
      select x.id, x.nombre, x.completa, coalesce(s.ganada, 0) as ganada, coalesce(s.liquidada, 0) as liquidada,
        -- Si ya se liquidó hasta una fecha posterior, a esta fecha no hay nada que liquidar.
        coalesce(u.hasta > v_hasta, false) as ya_liquidada, case when u.hasta > v_hasta then 0 else coalesce(s.por_liquidar, 0) end as por_liquidar,
        coalesce(s.por_cobrar, 0) as por_cobrar, coalesce(s.ventas, 0) as ventas, coalesce(u.sin_pagar, 0) as sin_pagar, u.hasta as ultima_hasta
      from visibles x left join sumas s on s.persona_id = x.id left join ultimas u on u.persona_id = x.id
      where v_texto = '' or position(v_texto in lower(x.nombre)) > 0
    )
    select jsonb_build_object('hasta', v_hasta, 've_todas', v_todos, 'total_filas', (select count(*) from filas),
      'resumen', (select jsonb_build_object('por_liquidar', coalesce(sum(greatest(por_liquidar, 0)), 0), 'en_contra', coalesce(sum(least(por_liquidar, 0)), 0),
        'sin_pagar', coalesce(sum(sin_pagar) filter (where completa), 0), 'por_cobrar', coalesce(sum(por_cobrar), 0)) from filas),
      'sin_vendedor', case when v_todos then (select count(*) from public.ventas_comisiones c where c.empresa_id = p_empresa and c.vendedor_id is null) end,
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('persona_id', x.id, 'nombre', x.nombre, 'completa', x.completa, 'ganada', x.ganada,
          'liquidada', x.liquidada, 'por_liquidar', x.por_liquidar, 'por_cobrar', x.por_cobrar, 'ventas', x.ventas, 'ya_liquidada', x.ya_liquidada,
          'sin_pagar', case when x.completa then x.sin_pagar end, 'ultima_hasta', case when x.completa then x.ultima_hasta end) order by x.n), '[]')
        from (select f.*, row_number() over (order by f.por_liquidar <> 0 desc, f.sin_pagar > 0 desc, f.nombre, f.id) as n from filas f
          order by n limit v_tamano offset v_salto) x)));
end;
$function$;

-- Las ventas de una persona con su comisión: lo pendiente de liquidar primero.
create function public.ventas_detalle_comisiones(p_empresa uuid, p_persona uuid, p_hasta date default null, p_filtro text default 'por_liquidar',
  p_busqueda text default '', p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_hasta date := least(coalesce(p_hasta, v_hoy), v_hoy);
  v_texto text := lower(btrim(coalesce(p_busqueda, ''))); v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 200);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 200);
  v_completa boolean := p_persona = auth.uid() or private.ventas_comisiones_de_todos(p_empresa);
begin
  if auth.uid() is null or p_persona is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver')
    or not (v_completa or private.ventas_comisiones_a_cargo(p_empresa, p_persona)) then
    raise exception 'Sin permiso para ver estas comisiones' using errcode = '42501'; end if;
  if p_filtro is null or p_filtro not in ('por_liquidar', 'por_cobrar', 'todas') or length(v_texto) > 100 then raise exception 'Filtro inválido'; end if;
  return (
    with filas as materialized (
      select s.*, v.numero, v.cliente_nombre, coalesce(v.marca, p.marca) as marca, (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date as fecha
      from private.ventas_comisiones_saldos(p_empresa, v_hasta, p_persona) s join public.ventas v on v.empresa_id = p_empresa and v.id = s.venta_id
      left join public.ventas_pedidos p on p.empresa_id = v.empresa_id and p.id = v.pedido_id
      where (v_completa or s.papel = 'vendedor') and (v_texto = '' or position(v_texto in lower(v.cliente_nombre)) > 0 or v.numero::text = v_texto)
        and case p_filtro when 'por_liquidar' then s.por_liquidar <> 0 when 'por_cobrar' then s.comision > s.ganada else true end
    )
    select jsonb_build_object('hasta', v_hasta, 'nombre', private.nombre_de_usuario(p_empresa, p_persona), 'total_filas', (select count(*) from filas),
      'por_liquidar', (select coalesce(sum(por_liquidar), 0) from filas),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('venta_id', x.venta_id, 'numero', x.numero, 'fecha', x.fecha, 'cliente', x.cliente_nombre,
          'marca', x.marca, 'papel', x.papel, 'neto', x.neto, 'cobrado', x.cobrado, 'porcentaje', x.porcentaje, 'comision', x.comision, 'ganada', x.ganada,
          'liquidada', x.liquidada, 'por_liquidar', x.por_liquidar) order by x.n), '[]')
        from (select f.*, row_number() over (order by f.por_liquidar <> 0 desc, f.numero desc, f.papel) as n from filas f
          order by n limit v_tamano offset v_salto) x)));
end;
$function$;

-- De quién es una venta y quiénes cobran por ella. Sin permiso sobre todas, cada persona ve solo su renglón.
create function public.ventas_comision_de_venta(p_empresa uuid, p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_todos boolean := private.ventas_comisiones_de_todos(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver') then
    raise exception 'Sin permiso para ver comisiones' using errcode = '42501'; end if;
  return (select jsonb_build_object('venta_id', c.venta_id, 'momento', c.momento,
      'partes', (select coalesce(jsonb_agg(jsonb_build_object('persona_id', g.persona_id, 'nombre', private.nombre_de_usuario(p_empresa, g.persona_id),
          'papel', g.papel, 'neto', g.neto, 'cobrado', g.cobrado, 'porcentaje', g.porcentaje, 'comision', g.comision, 'ganada', g.ganada)
          order by array_position(array['vendedor', 'gerente', 'participacion'], g.papel), g.persona_id), '[]')
        from private.ventas_comisiones_ganadas(p_empresa, (now() at time zone 'America/Argentina/Buenos_Aires')::date, null, p_venta) g
        where v_todos or g.persona_id = auth.uid()))
    || case when v_todos then jsonb_build_object('vendedor_id', c.vendedor_id, 'vendedor', case when c.vendedor_id is not null
      then private.nombre_de_usuario(p_empresa, c.vendedor_id) end, 'correcciones', c.correcciones) else '{}' end
    from public.ventas_comisiones c where c.empresa_id = p_empresa and c.venta_id = p_venta
      and (v_todos or exists (select 1 from public.ventas_comisiones_partes p where p.empresa_id = p_empresa and p.venta_id = p_venta and p.persona_id = auth.uid())));
end;
$function$;

create function public.ventas_pagina_liquidaciones(p_empresa uuid, p_persona uuid default null, p_estado text default 'todas', p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_tamano integer := least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_salto bigint := least(greatest(coalesce(p_pagina, 0), 0), 100000)::bigint * least(greatest(coalesce(p_tamano, 25), 1), 100);
  v_todos boolean := private.ventas_comisiones_de_todos(p_empresa);
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver') then
    raise exception 'Sin permiso para ver comisiones' using errcode = '42501'; end if;
  if p_estado is null or p_estado not in ('todas', 'sin_pagar', 'pagada', 'anulada') then raise exception 'Filtro inválido'; end if;
  return (
    with filas as materialized (
      select q.*, g.fecha as pagada_el, case when q.anulada_en is not null then 'anulada' when g.id is not null then 'pagada' else 'sin_pagar' end as estado
      from public.ventas_comisiones_liquidaciones q
      left join public.ventas_comisiones_pagos g on g.empresa_id = q.empresa_id and g.liquidacion_id = q.id and g.anulado_en is null
      where q.empresa_id = p_empresa and (v_todos or q.persona_id = auth.uid()) and (p_persona is null or q.persona_id = p_persona)
    ), elegidas as (select * from filas where p_estado = 'todas' or estado = p_estado)
    select jsonb_build_object('total_filas', (select count(*) from elegidas),
      'sin_pagar', (select coalesce(sum(importe) filter (where estado = 'sin_pagar'), 0) from filas),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('liquidacion_id', x.id, 'numero', x.numero, 'persona_id', x.persona_id, 'nombre', x.persona_nombre,
          'desde', x.desde, 'hasta', x.hasta, 'pagar_desde', x.pagar_desde, 'importe', x.importe, 'estado', x.estado, 'pagada_el', x.pagada_el) order by x.n), '[]')
        from (select e.*, row_number() over (order by e.estado = 'sin_pagar' desc, e.numero desc) as n from elegidas e order by n limit v_tamano offset v_salto) x)));
end;
$function$;

-- Todo lo necesario para la pantalla y el PDF de una liquidación, tal como se hizo.
create function public.ventas_detalle_liquidacion(p_empresa uuid, p_liquidacion uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.ventas_comisiones_liquidaciones%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_comisiones', 'ver') then
    raise exception 'Sin permiso para ver comisiones' using errcode = '42501'; end if;
  select * into v from public.ventas_comisiones_liquidaciones q where q.empresa_id = p_empresa and q.id = p_liquidacion
    and (q.persona_id = auth.uid() or private.ventas_comisiones_de_todos(p_empresa));
  if not found then raise exception 'Liquidación inexistente'; end if;
  return jsonb_build_object('liquidacion_id', v.id, 'numero', v.numero, 'persona_id', v.persona_id, 'nombre', v.persona_nombre, 'desde', v.desde,
    'hasta', v.hasta, 'pagar_desde', v.pagar_desde, 'importe', v.importe, 'hecha_por', v.autor_nombre, 'creado_en', v.creado_en,
    'anulada_en', v.anulada_en, 'anulada_por', v.anulada_por_nombre, 'motivo_anulacion', v.motivo_anulacion,
    'pagos', (select coalesce(jsonb_agg(jsonb_build_object('fecha', g.fecha, 'medio_pago', g.medio_pago, 'importe', g.importe, 'nota', g.nota,
        'cuenta', a.nombre, 'hecho_por', g.autor_nombre, 'anulado_en', g.anulado_en, 'motivo_anulacion', g.motivo_anulacion) order by g.creado_en), '[]')
      from public.ventas_comisiones_pagos g left join public.finanzas_cuentas a on a.empresa_id = g.empresa_id and a.id = g.cuenta_id
      where g.empresa_id = p_empresa and g.liquidacion_id = v.id),
    'lineas', (select coalesce(jsonb_agg(jsonb_build_object('venta_id', l.venta_id, 'numero', s.numero,
        'fecha', (s.creado_en at time zone 'America/Argentina/Buenos_Aires')::date, 'cliente', s.cliente_nombre, 'marca', coalesce(s.marca, p.marca),
        'papel', l.papel, 'venta_neto', l.venta_neto, 'base', l.base, 'porcentaje', l.porcentaje, 'importe', l.importe) order by s.numero, l.papel), '[]')
      from public.ventas_comisiones_liquidaciones_lineas l join public.ventas s on s.empresa_id = l.empresa_id and s.id = l.venta_id
      left join public.ventas_pedidos p on p.empresa_id = s.empresa_id and p.id = s.pedido_id
      where l.empresa_id = p_empresa and l.liquidacion_id = v.id));
end;
$function$;

-- ---------- Acceso ----------
-- Todo se lee y se escribe por funciones: la aplicación no toca estas tablas directo.
do $$
declare v_tabla text; v_funcion regprocedure;
begin
  foreach v_tabla in array array['ventas_vendedores', 'ventas_vendedores_equipos', 'ventas_comisiones', 'ventas_comisiones_partes',
    'ventas_comisiones_porcentajes', 'ventas_comisiones_liquidaciones', 'ventas_comisiones_liquidaciones_lineas', 'ventas_comisiones_pagos'] loop
    execute format('alter table public.%I enable row level security', v_tabla);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', v_tabla);
  end loop;
  for v_funcion in select p.oid from pg_proc p where
    (p.pronamespace = 'public'::regnamespace and p.proname in ('ventas_opciones_comisiones', 'ventas_guardar_opciones_comisiones', 'ventas_guardar_vendedor',
      'ventas_guardar_porcentajes', 'ventas_corregir_comision', 'ventas_liquidar_comisiones', 'ventas_anular_liquidacion', 'ventas_pagar_liquidacion',
      'ventas_anular_pago_liquidacion', 'ventas_resumen_comisiones', 'ventas_detalle_comisiones', 'ventas_comision_de_venta',
      'ventas_pagina_liquidaciones', 'ventas_detalle_liquidacion'))
    or (p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_comision_protegida', 'ventas_comisiones_de_todos', 'ventas_comisiones_a_cargo',
      'ventas_comision_porcentaje', 'ventas_anotar_partes', 'ventas_anotar_comision', 'ventas_comisiones_ganadas', 'ventas_comisiones_saldos',
      'ventas_tomar_comisiones')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
    if (select pronamespace from pg_proc where oid = v_funcion) = 'public'::regnamespace then
      execute format('grant execute on function %s to authenticated', v_funcion);
    end if;
  end loop;
end $$;

commit;
