-- 024 · Ventas: total a cobrar, cuenta corriente y cobranzas.
-- Total a cobrar: una venta marcada Presupuesto se cobra sin IVA; una con factura, con IVA. Sin marca (empresa sin
--   Facturación o venta directa) decide la opción «iva_sin_marca», apagada como hasta hoy. `ventas.total` sigue siendo el neto.
-- Recibo: un cobro con uno o varios medios que cubre una o varias ventas; lo que sobra queda a favor o como seña de un pedido.
--   Cada medio sigue siendo una fila de `ventas_cobros`, así que los saldos de caja se calculan igual que antes.
-- `ventas_aplicaciones` anota a qué fue cada peso de cada recibo. De ahí sale todo: lo pagado de una venta es la suma de
--   sus aplicaciones y lo que queda a favor es lo del recibo sin aplicar. Solo se agregan renglones, nunca se corrigen.
-- Los cobros anteriores pasan a tener su recibo; ningún importe ni saldo cambia.
begin;

-- ---------- Datos nuevos ----------
alter table public.ventas_precios_config add column iva_sin_marca boolean not null default false;

alter table public.ventas
  add column vence_en date,
  add column total_impuesto numeric(18,2) not null default 0,
  add column impuestos_detalle jsonb not null default '[]'::jsonb,
  add column total_a_cobrar numeric(18,2) generated always as (total + total_impuesto) stored,
  add constraint ventas_impuesto_check check (total_impuesto >= 0 and jsonb_typeof(impuestos_detalle) = 'array');
create index ventas_cliente_idx on public.ventas (empresa_id, cliente_id, creado_en);

alter table public.ventas_ajustes
  add column credito_impuesto numeric(18,2) not null default 0,
  add column impuestos_detalle jsonb not null default '[]'::jsonb,
  add column credito_a_cobrar numeric(18,2) generated always as (credito_total + credito_impuesto) stored,
  add constraint ventas_ajustes_impuesto_check check (credito_impuesto >= 0 and jsonb_typeof(impuestos_detalle) = 'array');
create index ventas_ajustes_venta_idx on public.ventas_ajustes (empresa_id, venta_id);

-- El pedido guarda si se cobra con IVA: cambiar la opción después no lo toca.
alter table public.ventas_pedidos
  add column suma_iva boolean not null default false,
  add column total_a_cobrar numeric(18,2) not null default 0;
alter table public.ventas_pedidos disable trigger ventas_pedidos_protegido;
update public.ventas_pedidos set suma_iva = coalesce(marca = 'con_factura', false),
  total_a_cobrar = total_neto + case when marca = 'con_factura' then total_impuesto else 0 end;
alter table public.ventas_pedidos enable trigger ventas_pedidos_protegido;
alter table public.ventas_pedidos alter column total_a_cobrar drop default,
  add constraint ventas_pedidos_a_cobrar_check check (total_a_cobrar = total_neto + case when suma_iva then total_impuesto else 0 end);

create table public.ventas_recibos (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  numero bigint not null,
  solicitud_id uuid not null,
  solicitud_datos jsonb not null,
  cliente_id uuid not null,
  cliente_nombre text not null,
  cliente_identificacion_fiscal text not null default '',
  -- Seña: lo que no se aplicó a una venta queda guardado para este pedido mientras esté abierto.
  pedido_id uuid,
  fecha date not null,
  importe numeric(18,2) not null,
  nota text not null default '',
  autor_id uuid not null,
  autor_nombre text not null default '',
  creado_en timestamptz not null default clock_timestamp(),
  anulado_en timestamptz,
  anulado_por uuid,
  anulado_por_nombre text,
  motivo_anulacion text,
  constraint ventas_recibos_pkey primary key (id),
  constraint ventas_recibos_empresa_id_key unique (empresa_id, id),
  constraint ventas_recibos_numero_key unique (empresa_id, numero),
  constraint ventas_recibos_solicitud_key unique (empresa_id, solicitud_id),
  constraint ventas_recibos_empresa_fkey foreign key (empresa_id) references public.empresas (id),
  constraint ventas_recibos_cliente_fkey foreign key (empresa_id, cliente_id) references public.ventas_clientes (empresa_id, id),
  constraint ventas_recibos_pedido_fkey foreign key (empresa_id, pedido_id) references public.ventas_pedidos (empresa_id, id),
  constraint ventas_recibos_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint ventas_recibos_anulado_por_fkey foreign key (anulado_por) references auth.users (id),
  constraint ventas_recibos_importe_check check (importe > 0),
  constraint ventas_recibos_nota_check check (length(nota) <= 500),
  constraint ventas_recibos_anulacion_check check (num_nonnulls(anulado_en, anulado_por, motivo_anulacion) in (0, 3)
    and length(btrim(motivo_anulacion)) between 5 and 300)
);
create index ventas_recibos_cliente_idx on public.ventas_recibos (empresa_id, cliente_id, fecha);
create index ventas_recibos_pedido_idx on public.ventas_recibos (empresa_id, pedido_id) where pedido_id is not null;

-- Cada medio de un recibo. venta_id queda solo cuando el recibo entero paga una única venta con un único medio.
alter table public.ventas_cobros
  add column recibo_id uuid,
  add column proveedor_id uuid,
  alter column venta_id drop not null,
  drop constraint ventas_cobros_medio_pago_check,
  add constraint ventas_cobros_medio_pago_check check (medio_pago in
    ('efectivo', 'transferencia', 'tarjeta', 'cheque', 'pago_a_tercero', 'otro')),
  add constraint ventas_cobros_recibo_fkey foreign key (empresa_id, recibo_id) references public.ventas_recibos (empresa_id, id),
  add constraint ventas_cobros_proveedor_fkey foreign key (empresa_id, proveedor_id) references public.compras_proveedores (empresa_id, id),
  add constraint ventas_cobros_proveedor_check check (proveedor_id is null or medio_pago = 'pago_a_tercero');
create index ventas_cobros_recibo_idx on public.ventas_cobros (empresa_id, recibo_id);
alter table public.ventas_cobros_reversiones alter column venta_id drop not null;

-- Dinero devuelto: ahora puede ser de la cuenta del cliente (sin venta) y sin caja si la empresa no tiene Finanzas.
alter table public.ventas_reintegros
  add column cliente_id uuid,
  add column medio_pago text,
  alter column venta_id drop not null,
  alter column cuenta_id drop not null,
  alter column movimiento_finanzas_id drop not null,
  add constraint ventas_reintegros_empresa_id_key unique (empresa_id, id),
  add constraint ventas_reintegros_cliente_fkey foreign key (empresa_id, cliente_id) references public.ventas_clientes (empresa_id, id),
  add constraint ventas_reintegros_medio_check check (medio_pago in ('efectivo', 'transferencia', 'otro')),
  add constraint ventas_reintegros_cuenta_check check ((cuenta_id is null) = (movimiento_finanzas_id is null));

create table public.ventas_aplicaciones (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  recibo_id uuid not null,
  venta_id uuid,
  reintegro_id uuid,
  importe numeric(18,2) not null,
  -- cobro: al hacer el recibo · sena: al entregar el pedido · a_favor: usado después · devolucion: lo que la venta
  -- ya no necesita y vuelve a quedar a favor · anulacion: se anuló el recibo · reintegro: se le devolvió al cliente.
  origen text not null,
  solicitud_id uuid,
  autor_id uuid not null,
  creado_en timestamptz not null default clock_timestamp(),
  constraint ventas_aplicaciones_pkey primary key (id),
  constraint ventas_aplicaciones_recibo_fkey foreign key (empresa_id, recibo_id) references public.ventas_recibos (empresa_id, id),
  constraint ventas_aplicaciones_venta_fkey foreign key (empresa_id, venta_id) references public.ventas (empresa_id, id),
  constraint ventas_aplicaciones_reintegro_fkey foreign key (empresa_id, reintegro_id) references public.ventas_reintegros (empresa_id, id),
  constraint ventas_aplicaciones_autor_fkey foreign key (autor_id) references auth.users (id),
  constraint ventas_aplicaciones_destino_check check (num_nonnulls(venta_id, reintegro_id) = 1
    and (origen = 'reintegro') = (reintegro_id is not null)),
  constraint ventas_aplicaciones_signo_check check (case when origen in ('devolucion', 'anulacion') then importe < 0 else importe > 0 end),
  constraint ventas_aplicaciones_origen_check check (origen in ('cobro', 'sena', 'a_favor', 'devolucion', 'anulacion', 'reintegro'))
);
create index ventas_aplicaciones_venta_idx on public.ventas_aplicaciones (empresa_id, venta_id) include (importe) where venta_id is not null;
create index ventas_aplicaciones_recibo_idx on public.ventas_aplicaciones (empresa_id, recibo_id) include (importe);
create index ventas_aplicaciones_solicitud_idx on public.ventas_aplicaciones (empresa_id, solicitud_id) where solicitud_id is not null;

-- Registro definitivo de cheques recibidos. Finanzas completa después su recorrido (depósito, entrega, rechazo).
create table public.finanzas_cheques (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  cobro_id uuid not null,
  electronico boolean not null default false,
  banco text not null default '',
  numero text not null default '',
  librador text not null default '',
  librador_identificacion text not null default '',
  fecha_emision date,
  fecha_cobro date,
  importe numeric(18,2) not null,
  estado text not null default 'en_cartera',
  creado_en timestamptz not null default clock_timestamp(),
  constraint finanzas_cheques_pkey primary key (id),
  constraint finanzas_cheques_empresa_id_key unique (empresa_id, id),
  constraint finanzas_cheques_cobro_key unique (empresa_id, cobro_id),
  constraint finanzas_cheques_cobro_fkey foreign key (empresa_id, cobro_id) references public.ventas_cobros (empresa_id, id),
  constraint finanzas_cheques_importe_check check (importe > 0),
  constraint finanzas_cheques_textos_check check (length(banco) <= 80 and length(numero) <= 40 and length(librador) <= 160
    and length(librador_identificacion) <= 30),
  constraint finanzas_cheques_fechas_check check (fecha_cobro >= fecha_emision),
  constraint finanzas_cheques_estado_check check (estado in ('en_cartera', 'cobrado', 'anulado'))
);
-- El mismo cheque no se recibe dos veces, salvo que se haya anulado el recibo.
create unique index finanzas_cheques_repetido_key on public.finanzas_cheques
  (empresa_id, lower(banco), lower(numero), librador_identificacion) where estado <> 'anulado' and banco <> '' and numero <> '';

-- ---------- Los cobros anteriores, con su recibo ----------
-- Los controles viejos por venta se reemplazan por el de las aplicaciones.
drop trigger guard_sale_payment_net on public.ventas_cobros;
drop trigger guard_reversal_after_refund on public.ventas_cobros_reversiones;
drop function private.guard_sale_payment_net();
drop function private.guard_reversal_after_refund();

insert into public.ventas_recibos(empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
  cliente_identificacion_fiscal, fecha, importe, nota, autor_id, autor_nombre, creado_en, anulado_en, anulado_por, anulado_por_nombre, motivo_anulacion)
select c.empresa_id, row_number() over (partition by c.empresa_id order by c.creado_en, c.id), c.solicitud_id,
  jsonb_build_object('cobro_anterior', c.id), v.cliente_id, v.cliente_nombre, v.cliente_identificacion_fiscal, c.fecha_pago, c.importe,
  c.nota, c.autor_id, private.nombre_de_usuario(c.empresa_id, c.autor_id), c.creado_en, r.creado_en, r.autor_id,
  case when r.id is not null then private.nombre_de_usuario(c.empresa_id, r.autor_id) end, r.motivo
from public.ventas_cobros c join public.ventas v on v.empresa_id = c.empresa_id and v.id = c.venta_id
left join public.ventas_cobros_reversiones r on r.empresa_id = c.empresa_id and r.cobro_id = c.id;
insert into public.empresas_numeradores(empresa_id, documento, proximo_numero)
  select empresa_id, 'recibo', max(numero) + 1 from public.ventas_recibos group by empresa_id;
alter table public.ventas_cobros disable trigger sale_payments_immutable;
update public.ventas_cobros c set recibo_id = r.id from public.ventas_recibos r
  where r.empresa_id = c.empresa_id and r.solicitud_id = c.solicitud_id;
alter table public.ventas_cobros enable trigger sale_payments_immutable;
alter table public.ventas_cobros alter column recibo_id set not null;
alter table public.ventas_reintegros disable trigger sale_refunds_immutable;
update public.ventas_reintegros g set cliente_id = v.cliente_id from public.ventas v where v.empresa_id = g.empresa_id and v.id = g.venta_id;
alter table public.ventas_reintegros enable trigger sale_refunds_immutable;
alter table public.ventas_reintegros alter column cliente_id set not null;

insert into public.finanzas_cheques(empresa_id, cobro_id, numero, importe, estado, creado_en)
select c.empresa_id, c.id, left(c.referencia, 40), c.importe, case when r.id is not null then 'anulado'
    when exists (select 1 from public.finanzas_cobros_cuentas f where f.empresa_id = c.empresa_id and f.cobro_id = c.id) then 'cobrado'
    else 'en_cartera' end, c.creado_en
from public.ventas_cobros c left join public.ventas_cobros_reversiones r on r.empresa_id = c.empresa_id and r.cobro_id = c.id
where c.medio_pago = 'cheque';

insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id, creado_en)
  select c.empresa_id, c.recibo_id, c.venta_id, c.importe, 'cobro', c.autor_id, c.creado_en from public.ventas_cobros c;
insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id, creado_en)
  select c.empresa_id, c.recibo_id, c.venta_id, -c.importe, 'anulacion', r.autor_id, r.creado_en
  from public.ventas_cobros c join public.ventas_cobros_reversiones r on r.empresa_id = c.empresa_id and r.cobro_id = c.id;
-- Lo pagado de más por una devolución queda a favor; lo ya devuelto al cliente se descuenta de ahí.
do $$
declare v_venta record; v_recibo record; v_reintegro record; v_resta numeric; v_toma numeric;
begin
  for v_venta in
    select v.empresa_id, v.id, v.autor_id, (select coalesce(sum(a.importe), 0) from public.ventas_aplicaciones a where a.empresa_id = v.empresa_id and a.venta_id = v.id)
      - greatest(0, v.total - (select coalesce(sum(j.credito_total), 0) from public.ventas_ajustes j where j.empresa_id = v.empresa_id and j.venta_id = v.id)) as sobra
    from public.ventas v
  loop
    v_resta := v_venta.sobra;
    for v_recibo in select r.id, r.importe from public.ventas_recibos r join public.ventas_cobros c on c.empresa_id = r.empresa_id and c.recibo_id = r.id
      where r.empresa_id = v_venta.empresa_id and c.venta_id = v_venta.id and r.anulado_en is null order by r.numero desc loop
      exit when v_resta <= 0;
      v_toma := least(v_resta, v_recibo.importe);
      insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, autor_id)
        values (v_venta.empresa_id, v_recibo.id, v_venta.id, -v_toma, 'devolucion', v_venta.autor_id);
      v_resta := v_resta - v_toma;
    end loop;
    for v_reintegro in select g.* from public.ventas_reintegros g where g.empresa_id = v_venta.empresa_id and g.venta_id = v_venta.id order by g.creado_en loop
      v_resta := v_reintegro.importe;
      for v_recibo in select r.id, r.importe - (select sum(a.importe) from public.ventas_aplicaciones a where a.empresa_id = r.empresa_id and a.recibo_id = r.id) as libre
        from public.ventas_recibos r join public.ventas_cobros c on c.empresa_id = r.empresa_id and c.recibo_id = r.id
        where r.empresa_id = v_venta.empresa_id and c.venta_id = v_venta.id and r.anulado_en is null order by r.numero loop
        exit when v_resta <= 0;
        v_toma := least(v_resta, v_recibo.libre);
        if v_toma > 0 then
          insert into public.ventas_aplicaciones(empresa_id, recibo_id, reintegro_id, importe, origen, autor_id, creado_en)
            values (v_venta.empresa_id, v_recibo.id, v_reintegro.id, v_toma, 'reintegro', v_reintegro.autor_id, v_reintegro.creado_en);
          v_resta := v_resta - v_toma;
        end if;
      end loop;
      if v_resta > 0 then raise exception 'Una devolución de dinero anterior supera lo cobrado: revisar la venta %', v_venta.id; end if;
    end loop;
  end loop;
end $$;

-- ---------- Piezas internas ----------

-- Toda operación de dinero de un cliente pasa de a una: dos cobros, devoluciones o entregas a la vez se ordenan solos.
-- Siempre se toma antes que el pedido y que el turno de stock.
create function private.ventas_tomar_cuenta(p_empresa uuid, p_cliente uuid)
returns void language sql security definer set search_path to ''
as $function$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cuenta:' || p_empresa::text || ':' || p_cliente::text, 0))
$function$;

-- Lo que falta cobrar de una venta: total a cobrar menos devoluciones menos lo aplicado.
create function private.ventas_pendiente(p_empresa uuid, p_venta uuid)
returns numeric language sql stable security definer set search_path to ''
as $function$
  select v.total_a_cobrar
    - (select coalesce(sum(j.credito_a_cobrar), 0) from public.ventas_ajustes j where j.empresa_id = v.empresa_id and j.venta_id = v.id)
    - (select coalesce(sum(a.importe), 0) from public.ventas_aplicaciones a where a.empresa_id = v.empresa_id and a.venta_id = v.id)
  from public.ventas v where v.empresa_id = p_empresa and v.id = p_venta
$function$;

-- Cada venta con lo que se cobra, lo pagado, lo pendiente y su vencimiento. Es el único cálculo de saldos por venta.
create function private.ventas_saldos(p_empresa uuid, p_cliente uuid default null)
returns table(venta_id uuid, numero bigint, cliente_id uuid, cliente_nombre text, autor_id uuid, pedido_id uuid, marca text,
  creado_en timestamptz, vence_en date, a_cobrar numeric, aplicado numeric, pendiente numeric)
language sql stable security definer set search_path to ''
as $function$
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

-- Lo que queda sin usar de cada recibo. Reservado: es seña de un pedido que todavía está abierto.
create function private.ventas_recibos_disponibles(p_empresa uuid, p_cliente uuid default null)
returns table(recibo_id uuid, numero bigint, cliente_id uuid, cliente_nombre text, fecha date, pedido_id uuid, disponible numeric, reservado boolean)
language sql stable security definer set search_path to ''
as $function$
  select r.id, r.numero, r.cliente_id, r.cliente_nombre, r.fecha, r.pedido_id, r.importe - a.usado, coalesce(p.estado in ('por_autorizar', 'confirmado'), false)
  from public.ventas_recibos r
  left join public.ventas_pedidos p on p.empresa_id = r.empresa_id and p.id = r.pedido_id
  cross join lateral (select coalesce(sum(x.importe), 0) as usado from public.ventas_aplicaciones x
    where x.empresa_id = r.empresa_id and x.recibo_id = r.id) a
  where r.empresa_id = p_empresa and (p_cliente is null or r.cliente_id = p_cliente) and r.anulado_en is null and r.importe > a.usado
$function$;

-- Última barrera: ningún camino puede aplicar más que el recibo ni cobrar más que la venta.
create function private.ventas_aplicacion_controlada()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_recibo public.ventas_recibos%rowtype; v_usado numeric; v_cliente uuid; v_pagado numeric;
begin
  select * into v_recibo from public.ventas_recibos where empresa_id = new.empresa_id and id = new.recibo_id;
  select sum(importe) into v_usado from public.ventas_aplicaciones where empresa_id = new.empresa_id and recibo_id = new.recibo_id;
  if v_usado < 0 or v_usado > v_recibo.importe then raise exception 'El recibo Nº % no tiene ese saldo disponible', v_recibo.numero; end if;
  if v_recibo.anulado_en is not null then raise exception 'El recibo Nº % está anulado', v_recibo.numero; end if;
  if new.venta_id is not null then
    select cliente_id into v_cliente from public.ventas where empresa_id = new.empresa_id and id = new.venta_id;
    select sum(importe) into v_pagado from public.ventas_aplicaciones where empresa_id = new.empresa_id and venta_id = new.venta_id;
    if v_pagado < 0 or (new.importe > 0 and private.ventas_pendiente(new.empresa_id, new.venta_id) < 0) then
      raise exception 'El cobro supera el saldo pendiente de la venta'; end if;
  else
    select cliente_id into v_cliente from public.ventas_reintegros where empresa_id = new.empresa_id and id = new.reintegro_id;
  end if;
  if v_cliente is distinct from v_recibo.cliente_id then raise exception 'La venta y el recibo son de clientes distintos'; end if;
  return null;
end;
$function$;

-- Un recibo solo puede pasar a anulado y un cheque solo cambia de estado; nada se borra.
create function private.ventas_recibo_protegido()
returns trigger language plpgsql set search_path to ''
as $function$
declare v_libres text[] := case tg_table_name when 'ventas_recibos'
  then array['anulado_en', 'anulado_por', 'anulado_por_nombre', 'motivo_anulacion'] else array['estado'] end;
begin
  if tg_op = 'DELETE' then raise exception 'Un recibo o un cheque no se borra: anulá el recibo'; end if;
  if (to_jsonb(new) - v_libres) is distinct from (to_jsonb(old) - v_libres) then
    raise exception 'Un recibo o un cheque no se modifica: anulá el recibo y hacé otro'; end if;
  if to_jsonb(old) ->> 'anulado_en' is not null or to_jsonb(old) ->> 'estado' = 'anulado' then raise exception 'Ese recibo ya fue anulado'; end if;
  return new;
end;
$function$;

-- Un cheque entra en una caja o banco recién cuando se cobra.
create function private.finanzas_cheque_cobrado()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  update public.finanzas_cheques set estado = 'cobrado' where empresa_id = new.empresa_id and cobro_id = new.cobro_id and estado = 'en_cartera';
  return null;
end;
$function$;

create trigger ventas_aplicaciones_controlada after insert on public.ventas_aplicaciones
  for each row execute function private.ventas_aplicacion_controlada();
create trigger ventas_aplicaciones_protegida before delete or update on public.ventas_aplicaciones
  for each row execute function private.reject_stock_history_mutation();
create trigger ventas_recibos_protegido before delete or update on public.ventas_recibos
  for each row execute function private.ventas_recibo_protegido();
create trigger finanzas_cheques_protegido before delete or update on public.finanzas_cheques
  for each row execute function private.ventas_recibo_protegido();
create trigger finanzas_cheque_cobrado after insert on public.finanzas_cobros_cuentas
  for each row execute function private.finanzas_cheque_cobrado();

-- Quien ve las ventas de todos, o es el vendedor asignado al cliente, ve la cuenta entera. Los demás, solo sus ventas.
create function private.ventas_cuenta_completa(p_empresa uuid, p_cliente uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select private.has_permission(p_empresa, 'ventas_de_todos', 'ver') or exists (select 1 from public.ventas_clientes c
    where c.empresa_id = p_empresa and c.id = p_cliente and c.vendedor_id = (select auth.uid()))
$function$;

-- Guarda un recibo ya revisado: sus medios, a qué ventas va y lo que queda a favor. Lo usan todos los caminos de cobro.
create function private.ventas_guardar_recibo(p_empresa uuid, p_cliente uuid, p_pedido uuid, p_fecha date, p_nota text,
  p_medios jsonb, p_aplicaciones jsonb, p_solicitud uuid, p_envio jsonb)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_recibo uuid := gen_random_uuid(); v_numero bigint; v_total numeric; v_dato jsonb; v_cobro uuid; v_venta uuid; v_medio text;
begin
  perform private.ventas_tomar_cuenta(p_empresa, p_cliente);
  select sum((m ->> 'importe')::numeric) into v_total from jsonb_array_elements(p_medios) m;
  if jsonb_array_length(p_medios) = 1 and jsonb_array_length(p_aplicaciones) = 1 and (p_aplicaciones -> 0 ->> 'importe')::numeric = v_total then
    v_venta := (p_aplicaciones -> 0 ->> 'venta_id')::uuid; end if;
  insert into public.empresas_numeradores(empresa_id, documento) values (p_empresa, 'recibo') on conflict do nothing;
  update public.empresas_numeradores set proximo_numero = proximo_numero + 1
    where empresa_id = p_empresa and documento = 'recibo' returning proximo_numero - 1 into v_numero;
  insert into public.ventas_recibos(id, empresa_id, numero, solicitud_id, solicitud_datos, cliente_id, cliente_nombre,
    cliente_identificacion_fiscal, pedido_id, fecha, importe, nota, autor_id, autor_nombre)
  select v_recibo, p_empresa, v_numero, p_solicitud, p_envio, c.id, c.nombre, c.identificacion_fiscal, p_pedido, p_fecha, v_total,
    p_nota, auth.uid(), private.nombre_de_usuario(p_empresa, auth.uid())
  from public.ventas_clientes c where c.empresa_id = p_empresa and c.id = p_cliente;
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

-- Usa lo disponible de los recibos, del más viejo al más nuevo, para pagar una venta. Devuelve lo que alcanzó a aplicar.
create function private.ventas_usar_disponible(p_empresa uuid, p_cliente uuid, p_venta uuid, p_importe numeric, p_origen text,
  p_pedido uuid default null, p_solicitud uuid default null)
returns numeric language plpgsql security definer set search_path to ''
as $function$
declare v record; v_resta numeric := p_importe; v_toma numeric;
begin
  for v in select d.* from private.ventas_recibos_disponibles(p_empresa, p_cliente) d
    where case when p_pedido is not null then d.pedido_id = p_pedido else not d.reservado end order by d.fecha, d.numero loop
    exit when v_resta <= 0;
    v_toma := least(v_resta, v.disponible);
    insert into public.ventas_aplicaciones(empresa_id, recibo_id, venta_id, importe, origen, solicitud_id, autor_id)
      values (p_empresa, v.recibo_id, p_venta, v_toma, p_origen, p_solicitud, auth.uid());
    v_resta := v_resta - v_toma;
  end loop;
  return p_importe - v_resta;
end;
$function$;

-- Después de una devolución: lo que la venta ya no necesita vuelve a quedar a favor, empezando por el último recibo.
create function private.ventas_liberar_sobrante(p_empresa uuid, p_venta uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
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

create function private.ventas_deshacer_recibo(p_empresa uuid, p_recibo uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v public.ventas_recibos%rowtype;
begin
  select * into v from public.ventas_recibos where empresa_id = p_empresa and id = p_recibo;
  perform private.ventas_tomar_cuenta(p_empresa, v.cliente_id);
  select * into v from public.ventas_recibos where empresa_id = p_empresa and id = p_recibo for update;
  if v.anulado_en is not null then raise exception 'Este cobro ya fue anulado'; end if;
  -- Si entró en una caja o banco, anularlo cambia ese saldo.
  if not private.has_permission(p_empresa, 'finanzas', 'editar') and exists (select 1 from public.finanzas_cobros_cuentas f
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

-- Todo lo que sube (debe) o baja (haber) la cuenta de un cliente.
create function private.ventas_movimientos_cuenta(p_empresa uuid, p_cliente uuid)
returns table(fecha date, orden timestamptz, tipo text, documento_id uuid, numero bigint, detalle text, marca text, vence_en date, debe numeric, haber numeric)
language sql stable security definer set search_path to ''
as $function$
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

-- Devuelve dinero al cliente tomándolo de lo que tiene a favor. Con venta, solo de lo que esa venta dejó a favor.
create function private.ventas_guardar_reintegro(p_empresa uuid, p_cliente uuid, p_venta uuid, p_cuenta uuid, p_medio text,
  p_importe numeric, p_motivo text, p_solicitud uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v record; v_id uuid := gen_random_uuid(); v_movimiento uuid; v_resta numeric := p_importe; v_toma numeric;
begin
  if p_cuenta is not null then
    v_movimiento := public.post_treasury_entry(p_empresa, p_cuenta, 'egreso', p_importe, null,
      case when p_venta is null then 'Devolución de dinero a cliente' else 'Reintegro venta ' || p_venta::text end,
      (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_solicitud, null);
  end if;
  insert into public.ventas_reintegros(id, empresa_id, cliente_id, venta_id, solicitud_id, cuenta_id, movimiento_finanzas_id, medio_pago, importe, motivo, autor_id)
  values (v_id, p_empresa, p_cliente, p_venta, p_solicitud, p_cuenta, v_movimiento, p_medio, p_importe, btrim(p_motivo), auth.uid());
  for v in select d.* from private.ventas_recibos_disponibles(p_empresa, p_cliente) d where not d.reservado
    and (p_venta is null or exists (select 1 from public.ventas_aplicaciones a where a.empresa_id = p_empresa
      and a.recibo_id = d.recibo_id and a.venta_id = p_venta and a.origen = 'devolucion')) order by d.fecha, d.numero loop
    exit when v_resta <= 0;
    v_toma := least(v_resta, v.disponible);
    insert into public.ventas_aplicaciones(empresa_id, recibo_id, reintegro_id, importe, origen, autor_id)
      values (p_empresa, v.recibo_id, v_id, v_toma, 'reintegro', auth.uid());
    v_resta := v_resta - v_toma;
  end loop;
  if v_resta > 0 then raise exception 'El reintegro supera el crédito disponible'; end if;
  return v_id;
end;
$function$;

-- Lo que el cliente debe hoy (ventas menos cobros más dinero devuelto) y lo pedido que falta entregar, tal como se va a cobrar.
create or replace function private.ventas_deuda(p_empresa uuid, p_cliente uuid)
returns table(deuda numeric, en_pedidos numeric)
language sql stable security definer set search_path to ''
as $function$
  select
    (select coalesce(sum(s.pendiente), 0) from private.ventas_saldos(p_empresa, p_cliente) s)
      - (select coalesce(sum(d.disponible), 0) from private.ventas_recibos_disponibles(p_empresa, p_cliente) d),
    (select coalesce(sum(round(l.cantidad_pendiente * l.precio_unitario * case when p.suma_iva then 1 + l.impuesto_porcentaje / 100 else 1 end, 2)), 0)
      from public.ventas_pedidos p join public.ventas_pedidos_lineas l on l.empresa_id = p.empresa_id and l.pedido_id = p.id
      where p.empresa_id = p_empresa and p.cliente_id = p_cliente and p.estado = 'confirmado')
$function$;

-- ---------- Cobranzas ----------
create function public.ventas_registrar_recibo(p_empresa uuid, p_datos jsonb, p_solicitud uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_previo public.ventas_recibos%rowtype; v_cliente uuid; v_pedido uuid; v_fecha date; v_nota text; v_dato jsonb; v_id uuid;
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date; v_importe numeric; v_medio text; v_referencia text;
  v_cuenta uuid; v_proveedor uuid; v_cheque jsonb; v_medios jsonb := '[]'::jsonb; v_aplicaciones jsonb := '[]'::jsonb;
  v_total numeric := 0; v_aplicado numeric := 0; v_venta uuid; v_pendiente numeric; v_numero bigint; v_a_favor numeric;
  v_completa boolean; v_emision date; v_cobro date;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'crear')
    or not private.has_permission(p_empresa, 'ventas_cobranzas', 'ver') then
    raise exception 'Sin permiso para registrar cobros' using errcode = '42501'; end if;
  if p_solicitud is null or jsonb_typeof(p_datos) is distinct from 'object' or jsonb_typeof(p_datos -> 'medios') is distinct from 'array'
    or jsonb_array_length(p_datos -> 'medios') not between 1 and 20 or jsonb_typeof(coalesce(p_datos -> 'aplicaciones', '[]')) <> 'array'
    or jsonb_array_length(coalesce(p_datos -> 'aplicaciones', '[]')) > 200 then
    raise exception 'Revisá los medios de pago (hasta 20) y las ventas que se cobran (hasta 200)'; end if;
  perform 1 from public.empresas where id = p_empresa and activo for share;
  if not found then raise exception 'La empresa no está activa'; end if;
  select c.id into v_cliente from public.ventas_clientes c where c.empresa_id = p_empresa
    and c.id = private.leer_uuid(p_datos, 'cliente_id', 'el cliente') and private.ventas_de_persona_visible(p_empresa, c.vendedor_id);
  if not found then raise exception 'Cliente inexistente'; end if;
  -- Desde acá, de a un cobro por cliente. Un doble clic o un reintento devuelve el mismo recibo.
  perform private.ventas_tomar_cuenta(p_empresa, v_cliente);
  select * into v_previo from public.ventas_recibos where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.solicitud_datos <> p_datos then raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return jsonb_build_object('recibo_id', v_previo.id, 'numero', v_previo.numero);
  end if;
  v_completa := private.ventas_cuenta_completa(p_empresa, v_cliente);
  begin
    v_fecha := coalesce(nullif(p_datos ->> 'fecha', '')::date, v_hoy);
  exception when others then raise exception 'Revisá la fecha del cobro';
  end;
  if v_fecha > v_hoy or v_fecha < v_hoy - 730 then raise exception 'La fecha del cobro no puede ser futura ni de hace más de dos años'; end if;
  v_nota := btrim(coalesce(p_datos ->> 'nota', ''));
  if length(v_nota) > 500 then raise exception 'Las observaciones son demasiado largas'; end if;
  v_pedido := private.leer_uuid(p_datos, 'pedido_id', 'el pedido');
  if v_pedido is not null then
    perform 1 from public.ventas_pedidos p where p.empresa_id = p_empresa and p.id = v_pedido and p.cliente_id = v_cliente
      and p.estado in ('por_autorizar', 'confirmado') and (v_completa or private.ventas_pedido_visible(p_empresa, p.autor_id, p.vendedor_id)) for share;
    if not found then raise exception 'La seña tiene que ser de un pedido abierto de este cliente'; end if;
  end if;

  for v_dato in select value from jsonb_array_elements(p_datos -> 'medios') loop
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá los medios de pago'; end if;
    v_medio := v_dato ->> 'medio_pago'; v_referencia := btrim(coalesce(v_dato ->> 'referencia', ''));
    v_importe := private.leer_numero(v_dato, 'importe', 'el importe del cobro');
    if v_medio is null or v_medio not in ('efectivo', 'transferencia', 'tarjeta', 'cheque', 'pago_a_tercero', 'otro') then
      raise exception 'Elegí el medio de pago'; end if;
    if v_importe is null or v_importe <= 0 or v_importe >= 1000000000000000 or v_importe <> round(v_importe, 2) then
      raise exception 'Revisá el importe del cobro'; end if;
    if length(v_referencia) > 100 then raise exception 'La referencia es demasiado larga'; end if;
    v_cuenta := private.leer_uuid(v_dato, 'cuenta_id', 'la cuenta'); v_proveedor := null; v_cheque := null;
    if v_cuenta is not null then
      if v_medio in ('cheque', 'pago_a_tercero') then
        raise exception 'Un cheque o un pago a un tercero no entra en una caja al recibirlo'; end if;
      if not private.has_permission(p_empresa, 'finanzas', 'crear') then
        raise exception 'Sin permiso para registrar cobros en una cuenta' using errcode = '42501'; end if;
      perform 1 from public.finanzas_cuentas a where a.empresa_id = p_empresa and a.id = v_cuenta and a.activo and (v_medio <> 'efectivo' or a.tipo = 'caja');
      if not found then raise exception 'Elegí una cuenta activa compatible con el medio de pago'; end if;
    end if;
    if v_medio = 'pago_a_tercero' then
      v_proveedor := private.leer_uuid(v_dato, 'proveedor_id', 'el proveedor');
      if v_proveedor is not null and not exists (select 1 from public.compras_proveedores where empresa_id = p_empresa and id = v_proveedor) then
        raise exception 'Proveedor inexistente'; end if;
      if length(v_referencia) < 3 then raise exception 'Escribí a quién le pagó el cliente y el comprobante'; end if;
    elsif v_medio = 'cheque' then
      v_cheque := v_dato -> 'cheque';
      begin
        v_emision := nullif(v_cheque ->> 'fecha_emision', '')::date; v_cobro := nullif(v_cheque ->> 'fecha_cobro', '')::date;
      exception when others then raise exception 'Revisá las fechas del cheque';
      end;
      if length(btrim(coalesce(v_cheque ->> 'banco', ''))) not between 2 and 80 or length(btrim(coalesce(v_cheque ->> 'numero', ''))) not between 1 and 40
        or v_cobro is null then raise exception 'Del cheque hacen falta banco, número y fecha de cobro'; end if;
      if v_cobro < coalesce(v_emision, v_cobro) or v_cobro not between v_hoy - 730 and v_hoy + 730 then raise exception 'Revisá las fechas del cheque'; end if;
      if length(btrim(coalesce(v_cheque ->> 'librador', ''))) > 160 or length(btrim(coalesce(v_cheque ->> 'librador_identificacion', ''))) > 30
        or jsonb_typeof(coalesce(v_cheque -> 'electronico', 'false')) <> 'boolean' then raise exception 'Revisá los datos del cheque'; end if;
      v_cheque := jsonb_build_object('banco', btrim(v_cheque ->> 'banco'), 'numero', btrim(v_cheque ->> 'numero'),
        'librador', btrim(coalesce(v_cheque ->> 'librador', '')),
        'librador_identificacion', regexp_replace(coalesce(v_cheque ->> 'librador_identificacion', ''), '[^[:alnum:]]', '', 'g'),
        'electronico', coalesce((v_cheque ->> 'electronico')::boolean, false), 'fecha_emision', v_emision, 'fecha_cobro', v_cobro);
    end if;
    v_total := v_total + v_importe;
    v_medios := v_medios || jsonb_build_array(jsonb_build_object('medio_pago', v_medio, 'importe', v_importe, 'referencia', v_referencia,
      'cuenta_id', v_cuenta, 'proveedor_id', v_proveedor, 'cheque', v_cheque));
  end loop;

  for v_dato in select value from jsonb_array_elements(coalesce(p_datos -> 'aplicaciones', '[]')) loop
    if jsonb_typeof(v_dato) <> 'object' then raise exception 'Revisá las ventas que se cobran'; end if;
    v_venta := private.leer_uuid(v_dato, 'venta_id', 'la venta');
    v_importe := private.leer_numero(v_dato, 'importe', 'el importe de cada venta');
    if v_importe is null or v_importe <= 0 or v_importe <> round(v_importe, 2) then raise exception 'Revisá el importe de cada venta'; end if;
    select v.numero into v_numero from public.ventas v where v.empresa_id = p_empresa and v.id = v_venta and v.cliente_id = v_cliente
      and (v_completa or v.autor_id = auth.uid());
    if not found then raise exception 'Hay una venta que no es de este cliente'; end if;
    if v_aplicaciones @> jsonb_build_array(jsonb_build_object('venta_id', v_venta)) then raise exception 'La venta Nº % está repetida', v_numero; end if;
    v_pendiente := private.ventas_pendiente(p_empresa, v_venta);
    if v_importe > v_pendiente then raise exception 'De la venta Nº % quedan $ % por cobrar', v_numero, v_pendiente; end if;
    v_aplicado := v_aplicado + v_importe;
    v_aplicaciones := v_aplicaciones || jsonb_build_array(jsonb_build_object('venta_id', v_venta, 'importe', v_importe));
  end loop;
  if v_aplicado > v_total then raise exception 'Lo aplicado a las ventas supera lo cobrado'; end if;
  -- Lo que sobra se confirma aparte: así un error de tipeo no queda como saldo a favor sin que nadie lo note.
  v_a_favor := coalesce(private.leer_numero(p_datos, 'a_favor', 'lo que queda a favor'), 0);
  if v_a_favor <> v_total - v_aplicado then
    raise exception 'Quedan $ % sin aplicar: confirmá que van como seña o a favor del cliente', v_total - v_aplicado; end if;
  if v_pedido is not null and v_a_favor = 0 then raise exception 'No queda dinero para la seña del pedido'; end if;

  v_id := private.ventas_guardar_recibo(p_empresa, v_cliente, v_pedido, v_fecha, v_nota, v_medios, v_aplicaciones, p_solicitud, p_datos);
  return (select jsonb_build_object('recibo_id', r.id, 'numero', r.numero) from public.ventas_recibos r where r.empresa_id = p_empresa and r.id = v_id);
end;
$function$;

create function public.ventas_anular_recibo(p_empresa uuid, p_recibo uuid, p_motivo text)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'gestionar') then
    raise exception 'Sin permiso para anular cobros' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_motivo, ''))) not between 5 and 300 then
    raise exception 'Indicá un motivo de anulación de al menos cinco caracteres'; end if;
  perform 1 from public.ventas_recibos r where r.empresa_id = p_empresa and r.id = p_recibo
    and private.ventas_cuenta_completa(p_empresa, r.cliente_id);
  if not found then raise exception 'Recibo inexistente'; end if;
  perform private.ventas_deshacer_recibo(p_empresa, p_recibo, p_motivo);
end;
$function$;

-- Paga ventas pendientes con lo que el cliente ya tiene a favor. No usa señas de pedidos abiertos.
create function public.ventas_aplicar_a_favor(p_empresa uuid, p_cliente uuid, p_aplicaciones jsonb, p_solicitud uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_dato jsonb; v_venta uuid; v_importe numeric; v_pendiente numeric; v_numero bigint;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'crear')
    or not private.ventas_cuenta_completa(p_empresa, p_cliente) then
    raise exception 'Sin permiso para usar el saldo a favor' using errcode = '42501'; end if;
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

-- Con el módulo Finanzas, la plata sale de una cuenta; sin él, solo queda anotada.
create function public.ventas_devolver_dinero(p_empresa uuid, p_cliente uuid, p_datos jsonb, p_solicitud uuid)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_previo public.ventas_reintegros%rowtype; v_importe numeric := private.leer_numero(p_datos, 'importe', 'el importe');
  v_cuenta uuid := private.leer_uuid(p_datos, 'cuenta_id', 'la cuenta'); v_medio text := p_datos ->> 'medio_pago';
  v_motivo text := btrim(coalesce(p_datos ->> 'motivo', '')); v_finanzas boolean := private.module_enabled(p_empresa, 'finanzas');
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'gestionar')
    or not private.ventas_cuenta_completa(p_empresa, p_cliente)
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
  perform private.ventas_tomar_cuenta(p_empresa, p_cliente);
  select * into v_previo from public.ventas_reintegros where empresa_id = p_empresa and solicitud_id = p_solicitud;
  if found then
    if v_previo.autor_id <> auth.uid() or v_previo.cliente_id <> p_cliente or v_previo.venta_id is not null or v_previo.importe <> v_importe
      or v_previo.cuenta_id is distinct from v_cuenta or v_previo.medio_pago is distinct from v_medio or v_previo.motivo <> v_motivo then
      raise exception 'Esta solicitud ya se utilizó con otros datos'; end if;
    return v_previo.id;
  end if;
  return private.ventas_guardar_reintegro(p_empresa, p_cliente, null, v_cuenta, v_medio, v_importe, v_motivo, p_solicitud);
end;
$function$;

-- ---------- Consultas para las pantallas ----------
-- Clientes con saldo: lo vencido primero.
create function public.ventas_pagina_deudores(p_empresa uuid, p_busqueda text default '', p_filtro text default 'todos',
  p_marca text default null, p_vendedor uuid default null, p_pagina integer default 0, p_tamano integer default 25)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
      select c.id, c.nombre, c.identificacion_fiscal, c.telefono, c.vendedor_id, coalesce(d.pendiente, 0) as pendiente, coalesce(d.vencido, 0) as vencido,
        coalesce(d.ventas, 0) as ventas, d.vence_primero, coalesce(f.a_favor, 0) as a_favor, coalesce(f.senas, 0) as senas
      from public.ventas_clientes c left join deudas d on d.cliente_id = c.id left join favor f on f.cliente_id = c.id
      where c.empresa_id = p_empresa and (d.cliente_id is not null or f.cliente_id is not null)
        and (v_texto = '' or position(v_texto in lower(c.nombre)) > 0 or position(v_texto in lower(c.identificacion_fiscal)) > 0
          or exists (select 1 from ventas_visibles s where s.cliente_id = c.id and s.numero::text = v_texto))
        and case p_filtro when 'vencidos' then coalesce(d.vencido, 0) > 0 when 'por_vencer' then coalesce(d.pendiente, 0) > coalesce(d.vencido, 0)
          when 'a_favor' then coalesce(f.a_favor, 0) > 0 else true end
    )
    select jsonb_build_object('total_filas', (select count(*) from filas),
      'resumen', (select jsonb_build_object('pendiente', coalesce(sum(pendiente), 0), 'vencido', coalesce(sum(vencido), 0),
        'a_favor', coalesce(sum(a_favor), 0), 'senas', coalesce(sum(senas), 0)) from filas),
      'por_marca', (select coalesce(jsonb_agg(jsonb_build_object('marca', m.marca, 'pendiente', m.pendiente) order by m.marca), '[]')
        from (select coalesce(s.marca, 'sin_marca') as marca, sum(s.pendiente) as pendiente from ventas_visibles s
          where s.cliente_id in (select id from filas) group by 1) m),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', x.id, 'nombre', x.nombre, 'identificacion', x.identificacion_fiscal,
          'telefono', x.telefono, 'vendedor_id', x.vendedor_id, 'saldo', x.pendiente - x.a_favor, 'pendiente', x.pendiente, 'vencido', x.vencido,
          'a_favor', x.a_favor, 'senas', x.senas, 'ventas', x.ventas, 'vence_primero', x.vence_primero,
          'dias_vencido', greatest(0, v_hoy - x.vence_primero)) order by x.n), '[]')
        from (select f.*, row_number() over (order by f.vencido > 0 desc, f.pendiente > 0 desc, f.vence_primero nulls last, f.nombre, f.id) as n
          from filas f order by n limit v_tamano offset v_salto) x)));
end;
$function$;

-- La cuenta de un cliente: qué debe, qué tiene a favor, cómo viene pagando y todos sus movimientos con el saldo.
create function public.ventas_cuenta_cliente(p_empresa uuid, p_cliente uuid, p_desde date default null, p_hasta date default null, p_pagina integer default 0)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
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
      'ventas_pendientes', count(*), 'pendientes', coalesce((select jsonb_agg(jsonb_build_object('venta_id', x.venta_id, 'numero', x.numero, 'pedido_id', x.pedido_id,
        'marca', x.marca, 'creado_en', x.creado_en, 'vence_en', x.vence_en, 'vencida', x.vencida, 'a_cobrar', x.a_cobrar, 'pagado', x.aplicado,
        'pendiente', x.pendiente) order by x.vence_en, x.numero) from (select * from saldos order by vence_en, numero limit 200) x), '[]'))
    into v from saldos s;
  v := v || jsonb_build_object('cliente', jsonb_build_object('id', v_cliente.id, 'nombre', v_cliente.nombre, 'identificacion', v_cliente.identificacion_fiscal,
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

create function public.ventas_detalle_recibo(p_empresa uuid, p_recibo uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.ventas_recibos%rowtype; v_finanzas boolean := private.has_permission(p_empresa, 'finanzas', 'ver');
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'ventas_cobranzas', 'ver') then
    raise exception 'Sin permiso para ver cobros a clientes' using errcode = '42501'; end if;
  select * into v from public.ventas_recibos r where r.empresa_id = p_empresa and r.id = p_recibo
    and (r.autor_id = auth.uid() or private.ventas_cuenta_completa(p_empresa, r.cliente_id));
  if not found then raise exception 'Recibo inexistente'; end if;
  return (to_jsonb(v) - 'solicitud_id' - 'solicitud_datos' - 'empresa_id') || jsonb_build_object(
    'pedido_numero', (select numero from public.ventas_pedidos where empresa_id = p_empresa and id = v.pedido_id),
    'medios', (select jsonb_agg(jsonb_build_object('cobro_id', c.id, 'medio_pago', c.medio_pago, 'importe', c.importe, 'referencia', c.referencia,
        'proveedor_id', c.proveedor_id, 'cuenta', case when v_finanzas then (select k.nombre from public.finanzas_cobros_cuentas f
          join public.finanzas_cuentas k on k.empresa_id = f.empresa_id and k.id = f.cuenta_id where f.empresa_id = c.empresa_id and f.cobro_id = c.id) end,
        'cheque', (select to_jsonb(q) - 'empresa_id' - 'cobro_id' - 'importe' - 'creado_en' from public.finanzas_cheques q
          where q.empresa_id = c.empresa_id and q.cobro_id = c.id)) order by c.creado_en, c.id)
      from public.ventas_cobros c where c.empresa_id = p_empresa and c.recibo_id = p_recibo),
    -- Anulado, muestra lo que cubría; vigente, lo que hoy paga de cada venta.
    'ventas', (select coalesce(jsonb_agg(jsonb_build_object('venta_id', x.venta_id, 'numero', s.numero, 'importe', x.importe) order by s.numero), '[]')
      from (select a.venta_id, sum(a.importe) as importe from public.ventas_aplicaciones a where a.empresa_id = p_empresa and a.recibo_id = p_recibo
        and a.venta_id is not null and a.origen <> 'anulacion' group by a.venta_id having sum(a.importe) > 0) x
      join public.ventas s on s.empresa_id = p_empresa and s.id = x.venta_id),
    'devuelto_al_cliente', (select coalesce(sum(importe), 0) from public.ventas_aplicaciones where empresa_id = p_empresa and recibo_id = p_recibo and origen = 'reintegro'),
    'a_favor', coalesce((select d.disponible from private.ventas_recibos_disponibles(p_empresa, v.cliente_id) d where d.recibo_id = p_recibo), 0));
end;
$function$;

-- ---------- Opciones de la empresa ----------

drop function private.ventas_configuracion(uuid);
CREATE OR REPLACE FUNCTION private.ventas_configuracion(p_empresa uuid)
 RETURNS TABLE(descuento_maximo numeric, permite_fuera_de_lista boolean, reserva_stock boolean, plazo_dias integer, anticipo_porcentaje numeric, marca_requiere_autorizacion boolean, iva_sin_marca boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(c.descuento_maximo_porcentaje, 0), coalesce(c.permite_fuera_de_lista, true),
    coalesce(c.reserva_stock, true), coalesce(c.plazo_dias_habitual, 0),
    coalesce(c.anticipo_habitual_porcentaje, 0), coalesce(c.marca_requiere_autorizacion, false), coalesce(c.iva_sin_marca, false)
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
    'marca_requiere_autorizacion', v.marca_requiere_autorizacion, 'iva_sin_marca', v.iva_sin_marca, 'descuento_maximo', v.descuento_maximo,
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
  foreach v_clave in array array['permite_fuera_de_lista', 'reserva_stock', 'marca_requiere_autorizacion', 'iva_sin_marca'] loop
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
    iva_sin_marca = coalesce((p_opciones ->> 'iva_sin_marca')::boolean, v.iva_sin_marca),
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

-- ---------- Pedidos: total a cobrar y límite ----------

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
    total_impuesto, total, impuestos_detalle, suma_iva, total_a_cobrar, autor_id, autor_nombre)
  values (v_id, p_empresa, v_numero, p_solicitud, p_datos, v_estado, (v ->> 'cliente_id')::uuid, v ->> 'cliente_nombre',
    v ->> 'cliente_identificacion_fiscal', v ->> 'cliente_condicion_iva', v ->> 'direccion_entrega', v_vendedor,
    case when v_vendedor is null then '' else private.nombre_de_usuario(p_empresa, v_vendedor) end, v_cot,
    (v ->> 'lista_precio_id')::uuid, v ->> 'marca', (v ->> 'plazo_dias')::numeric, (v ->> 'anticipo_porcentaje')::numeric,
    (v ->> 'fecha_entrega')::date, v ->> 'nota', v -> 'motivos', (v ->> 'total_neto')::numeric,
    (v ->> 'total_impuesto')::numeric, (v ->> 'total')::numeric, v -> 'impuestos_detalle',
    (v ->> 'suma_iva')::boolean, (v ->> 'total_a_cobrar')::numeric, auth.uid(), v_nombre);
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
    if v_deuda.deuda + v_deuda.en_pedidos + v.total_a_cobrar > v_limite then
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

drop function public.ventas_pagina_pedidos(uuid, text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.ventas_pagina_pedidos(p_empresa uuid, p_busqueda text DEFAULT ''::text, p_filtro text DEFAULT 'abiertos'::text, p_pagina integer DEFAULT 0, p_tamano integer DEFAULT 25)
 RETURNS TABLE(id uuid, numero bigint, cliente_nombre text, vendedor_nombre text, estado text, marca text, fecha_entrega date, total_neto numeric, total numeric, renglones bigint, renglones_con_falta bigint, en_fabricacion boolean, motivos_autorizacion jsonb, creado_en timestamp with time zone, total_filas bigint, con_entregas boolean, total_a_cobrar numeric)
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
    exists (select 1 from public.ventas_pedidos_lineas l where l.empresa_id = p.empresa_id and l.pedido_id = p.id and l.cantidad_entregada > 0),
    p.total_a_cobrar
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

-- ---------- Ventas y entregas: IVA, vencimiento y señas ----------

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

-- ---------- Cobros por venta: mismos pedidos de siempre, ahora con recibo ----------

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
  if (select count(*) from public.ventas_cobros where empresa_id=p_company and recibo_id=v_payment.recibo_id)>1 then
    raise exception 'Este cobro es parte de un recibo con varios medios: anulá el recibo completo'; end if;
  perform private.ventas_deshacer_recibo(p_company,v_payment.recibo_id,p_reason);
  select id into v_id from public.ventas_cobros_reversiones where empresa_id=p_company and cobro_id=p_payment;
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
  -- Pagado incluye lo que una devolución dejó a favor, hasta que se devuelve o se usa en otra venta.
  return query
  select s.a_cobrar,s.aplicado+l.liberado,l.devuelto,greatest(0,least(l.liberado-l.devuelto,l.libre))
  from private.ventas_saldos(p_company,(select v.cliente_id from public.ventas v where v.empresa_id=p_company and v.id=p_sale)) s
  cross join lateral (select
    coalesce((select -sum(a.importe) from public.ventas_aplicaciones a
      join public.ventas_recibos r on r.empresa_id=a.empresa_id and r.id=a.recibo_id and r.anulado_en is null
      where a.empresa_id=p_company and a.venta_id=p_sale and a.origen='devolucion'),0) liberado,
    coalesce((select sum(f.importe) from public.ventas_reintegros f where f.empresa_id=p_company and f.venta_id=p_sale),0) devuelto,
    coalesce((select sum(d.disponible) from private.ventas_recibos_disponibles(p_company,s.cliente_id) d where not d.reservado
      and exists(select 1 from public.ventas_aplicaciones a where a.empresa_id=p_company and a.recibo_id=d.recibo_id
        and a.venta_id=p_sale and a.origen='devolucion')),0) libre) l
  where s.venta_id=p_sale and (v_autor is null or s.autor_id=v_autor);
end;
$function$;

CREATE OR REPLACE FUNCTION public.refund_sale_credit(p_company uuid, p_sale uuid, p_account uuid, p_amount numeric, p_reason text, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_existing public.ventas_reintegros%rowtype; v_available numeric; v_customer uuid;
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','crear')
    or not private.has_permission(p_company,'finanzas','ver')
    or not private.has_permission(p_company,'ventas_cobranzas','gestionar') then
    raise exception 'Sin permiso para registrar devoluciones de dinero' using errcode='42501'; end if;
  if p_sale is null or p_account is null or p_request_id is null or p_amount is null
    or p_amount<=0 or p_amount<>round(p_amount,2)
    or length(btrim(coalesce(p_reason,''))) not between 5 and 240 then
    raise exception 'Indicá cuenta, importe y motivo del reintegro'; end if;
  select cliente_id into v_customer from public.ventas where empresa_id=p_company and id=p_sale;
  perform private.ventas_tomar_cuenta(p_company,v_customer);
  select * into v_existing from public.ventas_reintegros
    where empresa_id=p_company and solicitud_id=p_request_id;
  if found then
    if v_existing.autor_id<>auth.uid() or v_existing.venta_id is distinct from p_sale
      or v_existing.cuenta_id is distinct from p_account or v_existing.importe<>p_amount
      or v_existing.motivo<>btrim(p_reason) then
      raise exception 'Esta solicitud ya se usó con otros datos'; end if;
    return v_existing.id;
  end if;
  select b.credit_due into v_available from public.sale_credit_balance(p_company,p_sale) b;
  if v_available is null or p_amount>v_available then
    raise exception 'El reintegro supera el crédito disponible'; end if;
  return private.ventas_guardar_reintegro(p_company,v_customer,p_sale,p_account,null,p_amount,p_reason,p_request_id);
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
  return query
  select s.venta_id,s.numero,s.cliente_nombre,s.a_cobrar,s.aplicado,s.pendiente,s.creado_en,count(*) over()
  from private.ventas_saldos(p_company) s
  where (v_autor is null or s.autor_id=v_autor) and (btrim(coalesce(p_search,''))=''
    or s.cliente_nombre ilike '%'||btrim(p_search)||'%'
    or s.numero::text ilike '%'||btrim(p_search)||'%')
  order by s.creado_en desc,s.venta_id desc
  limit 25 offset p_page*25;
end;
$function$;

-- ---------- Caja y bancos y tableros ----------

CREATE OR REPLACE FUNCTION public.assign_sale_payment_account(p_company uuid, p_payment uuid, p_account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.has_permission(p_company,'finanzas','editar') then
    raise exception 'Sin permiso para asignar cobros' using errcode='42501'; end if;
  perform 1 from public.ventas_cobros where empresa_id=p_company and id=p_payment and medio_pago<>'pago_a_tercero';
  if not found then raise exception 'Cobro inexistente o que no pasa por la caja'; end if;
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
      case when s.id is not null then 'Venta Nº '||s.numero::text||' · '||s.cliente_nombre
        else 'Recibo Nº '||rc.numero::text||' · '||rc.cliente_nombre end,
      sp.fecha_pago,sp.creado_en
    from public.finanzas_cobros_cuentas psa
    join public.ventas_cobros sp on sp.empresa_id=psa.empresa_id and sp.id=psa.cobro_id
    join public.ventas_recibos rc on rc.empresa_id=sp.empresa_id and rc.id=sp.recibo_id
    left join public.ventas s on s.empresa_id=sp.empresa_id and s.id=sp.venta_id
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
      || case when p_con_importes then jsonb_build_object('total', v.total, 'total_a_cobrar', v.total_a_cobrar,
        'devuelto_total', (select coalesce(sum(a.credito_total), 0) from public.ventas_ajustes a
          where a.empresa_id = v.empresa_id and a.venta_id = v.id),
        'devuelto_a_cobrar', (select coalesce(sum(a.credito_a_cobrar), 0) from public.ventas_ajustes a
          where a.empresa_id = v.empresa_id and a.venta_id = v.id)) else '{}'::jsonb end
    order by v.numero desc), '[]'::jsonb)
  from public.ventas v
  left join lateral (select r.* from public.stock_remitos r where r.empresa_id = v.empresa_id and r.venta_id = v.id
    order by r.numero desc limit 1) d on true
  where v.empresa_id = p_empresa and v.pedido_id = p_pedido
$function$;


-- ---------- Acceso a los datos ----------
create policy ventas_recibos_read on public.ventas_recibos for select to authenticated using (
  (select private.has_permission(empresa_id, 'finanzas', 'ver'))
  or ((select private.has_permission(empresa_id, 'ventas_cobranzas', 'ver')) and (autor_id = (select auth.uid())
    or (select private.has_permission(empresa_id, 'ventas_de_todos', 'ver'))
    or exists (select 1 from public.ventas_clientes c where c.empresa_id = ventas_recibos.empresa_id and c.id = ventas_recibos.cliente_id
      and c.vendedor_id = (select auth.uid())))));
drop policy ventas_cobros_read on public.ventas_cobros;
create policy ventas_cobros_read on public.ventas_cobros for select to authenticated using (
  (select private.has_permission(empresa_id, 'finanzas', 'ver'))
  or ((select private.has_permission(empresa_id, 'ventas_cobranzas', 'ver')) and (
    exists (select 1 from public.ventas v where v.empresa_id = ventas_cobros.empresa_id and v.id = ventas_cobros.venta_id)
    or exists (select 1 from public.ventas_recibos r where r.empresa_id = ventas_cobros.empresa_id and r.id = ventas_cobros.recibo_id))));
drop policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones;
create policy ventas_cobros_reversiones_read on public.ventas_cobros_reversiones for select to authenticated using (
  (select private.has_permission(empresa_id, 'finanzas', 'ver'))
  or ((select private.has_permission(empresa_id, 'ventas_cobranzas', 'ver')) and exists (select 1 from public.ventas_cobros c
    where c.empresa_id = ventas_cobros_reversiones.empresa_id and c.id = ventas_cobros_reversiones.cobro_id)));

-- Las aplicaciones y los cheques se leen solo por las funciones de cobranzas.
do $$
declare v_tabla text; v_funcion regprocedure;
begin
  foreach v_tabla in array array['ventas_recibos', 'ventas_aplicaciones', 'finanzas_cheques'] loop
    execute format('alter table public.%I enable row level security', v_tabla);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', v_tabla);
    execute format('grant truncate, references, trigger, maintain on table public.%I to service_role', v_tabla);
  end loop;
  grant select (id, empresa_id, numero, cliente_id, cliente_nombre, cliente_identificacion_fiscal, pedido_id, fecha, importe, nota, autor_id,
    autor_nombre, creado_en, anulado_en, anulado_por, anulado_por_nombre, motivo_anulacion) on public.ventas_recibos to authenticated;
  for v_funcion in select p.oid from pg_proc p
    where (p.pronamespace = 'public'::regnamespace and p.proname in ('ventas_registrar_recibo', 'ventas_anular_recibo', 'ventas_aplicar_a_favor',
        'ventas_devolver_dinero', 'ventas_pagina_deudores', 'ventas_cuenta_cliente', 'ventas_detalle_recibo', 'ventas_pagina_pedidos'))
      or (p.pronamespace = 'private'::regnamespace and p.proname in ('ventas_tomar_cuenta', 'ventas_pendiente', 'ventas_saldos',
        'ventas_recibos_disponibles', 'ventas_aplicacion_controlada', 'ventas_recibo_protegido', 'finanzas_cheque_cobrado', 'ventas_cuenta_completa',
        'ventas_guardar_recibo', 'ventas_usar_disponible', 'ventas_liberar_sobrante', 'ventas_deshacer_recibo', 'ventas_movimientos_cuenta',
        'ventas_guardar_reintegro', 'ventas_configuracion')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', v_funcion);
    if (select pronamespace from pg_proc where oid = v_funcion) = 'public'::regnamespace then
      execute format('grant execute on function %s to authenticated', v_funcion);
    end if;
  end loop;
end $$;

-- Control final: si un solo saldo no cuadra, no se aplica nada.
do $$
begin
  if exists (select 1 from public.empresas e cross join lateral private.ventas_saldos(e.id) s where s.pendiente < 0 or s.aplicado < 0)
    or exists (select 1 from public.ventas_clientes c where (select d.deuda from private.ventas_deuda(c.empresa_id, c.id) d)
      <> (select coalesce(sum(m.debe - m.haber), 0) from private.ventas_movimientos_cuenta(c.empresa_id, c.id) m)) then
    raise exception 'Los saldos anteriores no cuadran: no se aplicó ningún cambio'; end if;
end $$;

commit;
