-- 026 · Facturación: lo que necesita la conexión con ARCA en modo de prueba.
-- Reintentos: cada envío se anota antes de salir. Si uno anterior quedó sin respuesta hace menos de 10 minutos, un rechazo o un
--   «no lo recibí» todavía no es definitivo: el primero podría llegar tarde. Hasta entonces el comprobante sigue esperando.
-- Pase de ARCA: es uno solo para todas las empresas (D-020), dura unas 12 horas y ARCA no entrega otro mientras siga vigente. Por eso
--   se guarda acá, al alcance del servidor únicamente. La clave y el certificado no están en la base.
-- H-V11: con Facturación activa no se vende «con factura» sin decir antes la condición de IVA de la empresa.
begin;

-- ---------- Datos nuevos ----------
alter table public.facturacion_comprobantes
  add column intento_en timestamptz,
  add column intento_previo_en timestamptz;
-- Un CAE es de un solo comprobante, también si dos empresas del sistema usan el mismo CUIT.
create unique index facturacion_comprobantes_cae_key on public.facturacion_comprobantes (entorno, cae) where cae is not null;

create table private.facturacion_accesos (
  entorno text not null,
  token text,
  firma text,
  vence_en timestamptz,
  -- Quién está pidiendo un pase ahora: los demás esperan. También impide insistir antes de un minuto, como exige ARCA.
  pedido_en timestamptz,
  constraint facturacion_accesos_pkey primary key (entorno),
  constraint facturacion_accesos_entorno_check check (entorno in ('prueba', 'real')),
  constraint facturacion_accesos_completo_check check (num_nonnulls(token, firma, vence_en) in (0, 3))
);

-- ---------- Un comprobante solo avanza de estado: ahora también anota sus intentos ----------
create or replace function private.facturacion_comprobante_protegido()
returns trigger language plpgsql set search_path to ''
as $function$
declare
  v_intentos text[] := array['intento_en', 'intento_previo_en'];
  v_libres text[] := array['estado', 'numero', 'fecha', 'cae', 'cae_vence', 'respuesta', 'enviado_en', 'resuelto_en', 'cargo_id', 'aviso_cuenta', 'descartado_por']
    || v_intentos;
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
    -- Mientras espera, solo se anotan los intentos.
    if old.estado = 'enviado' and (to_jsonb(new) - v_intentos) is not distinct from (to_jsonb(old) - v_intentos) then return new; end if;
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

-- ---------- Para la persona: ¿puede mandar este comprobante a ARCA? ----------
-- La conexión la llama con la sesión de quien apretó el botón, antes de usar los permisos del servidor.
create function public.facturacion_puede_enviar(p_empresa uuid, p_comprobante uuid)
returns text language plpgsql stable security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver') then
    raise exception 'Sin permiso para facturar' using errcode = '42501'; end if;
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante
    and private.facturacion_visible(p_empresa, vendedor_id, autor_id);
  if not found then raise exception 'Comprobante inexistente'; end if;
  if not private.has_permission(p_empresa, 'facturacion', case when v.clase = 'factura' then 'crear' else 'gestionar' end) then
    raise exception 'Sin permiso para enviar este comprobante' using errcode = '42501'; end if;
  return v.estado;
end;
$function$;

-- ---------- Solo para el servidor ----------

-- A dónde va el comprobante y si hay otro del mismo punto y tipo que resolver primero.
create function public.facturacion_para_enviar(p_empresa uuid, p_comprobante uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype;
begin
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if not exists (select 1 from public.empresas where id = p_empresa and activo) or not private.module_enabled(p_empresa, 'facturacion') then
    raise exception 'La empresa no tiene Facturación activa'; end if;
  return jsonb_build_object('estado', v.estado, 'entorno', v.entorno, 'cuit', v.emisor ->> 'cuit', 'punto_venta', v.punto_venta,
    'codigo_arca', v.codigo_arca, 'numero', v.numero, 'cae', v.cae, 'cae_vence', v.cae_vence, 'aviso_cuenta', v.aviso_cuenta, 'respuesta', v.respuesta,
    'esperando', (select c.id from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.entorno = v.entorno
      and c.punto_venta = v.punto_venta and c.codigo_arca = v.codigo_arca and c.estado = 'enviado' and c.id <> v.id));
end;
$function$;

-- Igual que en 025, más una regla: si ARCA no aceptó la fecha (tiene uno más nuevo, hecho en otro sistema), sale con la de hoy.
create or replace function public.facturacion_iniciar_envio(p_empresa uuid, p_comprobante uuid, p_numero bigint)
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
    v_fecha := case when coalesce((v.respuesta ->> 'usar_fecha_de_hoy')::boolean, false) then greatest(v_hoy, v_ultimo.fecha)
      when v.fecha between v_hoy - 5 and v_hoy and v.fecha >= coalesce(v_ultimo.fecha, v.fecha) then v.fecha else greatest(v_hoy, v_ultimo.fecha) end;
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

-- Se llama justo antes de cada envío. Si no se pudo anotar, no se envía.
create function public.facturacion_anotar_intento(p_empresa uuid, p_comprobante uuid, p_numero bigint)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update public.facturacion_comprobantes set intento_previo_en = intento_en, intento_en = clock_timestamp()
    where empresa_id = p_empresa and id = p_comprobante and estado = 'enviado' and numero = p_numero;
  if not found then raise exception 'Ese comprobante ya no espera una respuesta'; end if;
end;
$function$;

-- Único camino a «Facturado». resultado: autorizado (con CAE), rechazado, o no_enviado (ARCA confirmó que nunca lo recibió).
-- numero_ajeno: ARCA mostró que ese número es de otro comprobante; el nuestro ya no puede entrar con él.
create or replace function public.facturacion_registrar_respuesta(p_empresa uuid, p_comprobante uuid, p_respuesta jsonb)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v public.facturacion_comprobantes%rowtype; v_resultado text := p_respuesta ->> 'resultado'; v_vence date;
  v_ajeno boolean := coalesce((p_respuesta ->> 'numero_ajeno')::boolean, false);
begin
  if v_resultado is null or v_resultado not in ('autorizado', 'rechazado', 'no_enviado') then raise exception 'Respuesta de ARCA sin resultado'; end if;
  perform private.ventas_tomar_cuenta(p_empresa, (select cliente_id from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante));
  select * into v from public.facturacion_comprobantes where empresa_id = p_empresa and id = p_comprobante for update;
  if not found then raise exception 'Comprobante inexistente'; end if;
  if v.estado = 'autorizado' and v_resultado = 'autorizado' and v.cae = p_respuesta ->> 'cae' then
    return jsonb_build_object('estado', v.estado, 'aviso_cuenta', v.aviso_cuenta); end if;
  if v.estado <> 'enviado' then raise exception 'Ese comprobante no espera una respuesta: está %', v.estado; end if;
  if p_respuesta ->> 'numero' is distinct from v.numero::text then raise exception 'La respuesta es de otro número de comprobante'; end if;
  if v_resultado = 'autorizado' then
    v_vence := (p_respuesta ->> 'cae_vence')::date;
    if coalesce(p_respuesta ->> 'cae', '') !~ '^[0-9]{14}$' or v_vence is null then raise exception 'La autorización vino sin CAE o sin su vencimiento'; end if;
    -- Dos empresas del sistema con el mismo CUIT: ese CAE ya es de la otra, así que el nuestro no entró.
    if exists (select 1 from public.facturacion_comprobantes c where c.entorno = v.entorno and c.cae = p_respuesta ->> 'cae') then
      v_resultado := 'no_enviado'; v_ajeno := true; end if;
  end if;
  if v_resultado <> 'autorizado' and not v_ajeno and v.intento_previo_en > clock_timestamp() - interval '10 minutes' then
    return jsonb_build_object('estado', 'enviado', 'esperar', true); end if;
  if v_resultado = 'no_enviado' then
    update public.facturacion_comprobantes set estado = 'pendiente', numero = null, enviado_en = null, intento_en = null, intento_previo_en = null,
      respuesta = p_respuesta where empresa_id = p_empresa and id = p_comprobante;
    return jsonb_build_object('estado', 'pendiente');
  elsif v_resultado = 'rechazado' then
    update public.facturacion_comprobantes set estado = 'rechazado', respuesta = p_respuesta, resuelto_en = clock_timestamp()
      where empresa_id = p_empresa and id = p_comprobante;
    return jsonb_build_object('estado', 'rechazado');
  end if;
  update public.facturacion_comprobantes set estado = 'autorizado', cae = p_respuesta ->> 'cae', cae_vence = v_vence, respuesta = p_respuesta,
    resuelto_en = clock_timestamp() where empresa_id = p_empresa and id = p_comprobante;
  -- El CAE queda guardado aunque la cuenta del cliente no se pueda actualizar en el momento.
  return jsonb_build_object('estado', 'autorizado', 'aviso_cuenta', private.facturacion_pasar_a_cuenta(p_empresa, p_comprobante));
end;
$function$;

-- listo: trae el pase vigente · pedir: a quien llama le toca pedirlo a ARCA · esperar: otro lo pidió hace menos de un minuto.
create function public.facturacion_tomar_acceso(p_entorno text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v private.facturacion_accesos%rowtype;
begin
  insert into private.facturacion_accesos(entorno) values (p_entorno) on conflict do nothing;
  select * into v from private.facturacion_accesos where entorno = p_entorno for update;
  if v.vence_en > clock_timestamp() + interval '5 minutes' then
    return jsonb_build_object('estado', 'listo', 'token', v.token, 'firma', v.firma); end if;
  if v.pedido_en > clock_timestamp() - interval '1 minute' then return jsonb_build_object('estado', 'esperar'); end if;
  update private.facturacion_accesos set pedido_en = clock_timestamp() where entorno = p_entorno;
  return jsonb_build_object('estado', 'pedir');
end;
$function$;

create function public.facturacion_guardar_acceso(p_entorno text, p_token text, p_firma text, p_vence timestamptz)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(p_token, '') = '' or coalesce(p_firma, '') = '' or p_vence is null or p_vence <= clock_timestamp() then
    raise exception 'El pase de ARCA vino incompleto o vencido'; end if;
  update private.facturacion_accesos set token = p_token, firma = p_firma, vence_en = p_vence, pedido_en = null where entorno = p_entorno;
  if not found then raise exception 'Nadie pidió un pase para ese entorno'; end if;
end;
$function$;

-- ---------- H-V11 ----------
create function private.facturacion_exigir_condicion()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if private.module_enabled(new.empresa_id, 'facturacion') and not exists (select 1 from public.facturacion_config c
      where c.empresa_id = new.empresa_id and c.condicion_iva is not null) then
    raise exception 'Antes de vender con factura, cargá en Facturación la condición de IVA de la empresa: de eso depende si se suma el IVA'; end if;
  return new;
end;
$function$;
create trigger ventas_exigir_condicion before insert on public.ventas
  for each row when (new.marca = 'con_factura') execute function private.facturacion_exigir_condicion();
create trigger ventas_pedidos_exigir_condicion before insert on public.ventas_pedidos
  for each row when (new.marca = 'con_factura') execute function private.facturacion_exigir_condicion();

-- ---------- Acceso ----------
alter table private.facturacion_accesos enable row level security;
revoke all on table private.facturacion_accesos from public, anon, authenticated, service_role;
revoke all on function private.facturacion_exigir_condicion() from public, anon, authenticated, service_role;
revoke all on function public.facturacion_puede_enviar(uuid,uuid), public.facturacion_para_enviar(uuid,uuid),
  public.facturacion_anotar_intento(uuid,uuid,bigint), public.facturacion_tomar_acceso(text),
  public.facturacion_guardar_acceso(text,text,text,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.facturacion_puede_enviar(uuid,uuid) to authenticated;
grant execute on function public.facturacion_para_enviar(uuid,uuid), public.facturacion_anotar_intento(uuid,uuid,bigint),
  public.facturacion_tomar_acceso(text), public.facturacion_guardar_acceso(text,text,text,timestamptz) to service_role;

commit;
