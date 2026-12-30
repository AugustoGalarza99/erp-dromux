-- Deshace 026. Se niega si hay un comprobante esperando a ARCA: primero hay que saber qué pasó con él.
-- Después de deshacer, la conexión con ARCA deja de funcionar: no envía nada y avisa.
begin;

do $$ begin
  if exists (select 1 from public.facturacion_comprobantes where estado = 'enviado') then
    raise exception 'Hay comprobantes esperando respuesta de ARCA: resolvelos antes; no se puede deshacer'; end if;
end $$;

drop trigger ventas_exigir_condicion on public.ventas;
drop trigger ventas_pedidos_exigir_condicion on public.ventas_pedidos;
drop function private.facturacion_exigir_condicion();
drop function public.facturacion_puede_enviar(uuid,uuid);
drop function public.facturacion_para_enviar(uuid,uuid);
drop function public.facturacion_anotar_intento(uuid,uuid,bigint);
drop function public.facturacion_tomar_acceso(text);
drop function public.facturacion_guardar_acceso(text,text,text,timestamptz);
drop table private.facturacion_accesos;
drop index public.facturacion_comprobantes_cae_key;

-- Las tres funciones vuelven a su versión de 025.
create or replace function private.facturacion_comprobante_protegido()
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

create or replace function public.facturacion_registrar_respuesta(p_empresa uuid, p_comprobante uuid, p_respuesta jsonb)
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

alter table public.facturacion_comprobantes drop column intento_en, drop column intento_previo_en;

commit;
