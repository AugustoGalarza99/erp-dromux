-- Deshacer 027. Quita las comisiones: personas, porcentajes, liquidaciones y pagos.
-- Se niega si alguna venta ya guardó su comisión o hay liquidaciones: se perderían. Las opciones y porcentajes cargados sí se pierden.
begin;

do $$ begin
  if exists (select 1 from public.ventas_comisiones) or exists (select 1 from public.ventas_comisiones_liquidaciones) then
    raise exception 'Hay ventas con comisión o liquidaciones: no se puede deshacer sin perderlas'; end if;
end $$;

drop trigger ventas_anotar_comision on public.ventas;
drop function public.ventas_opciones_comisiones(uuid);
drop function public.ventas_guardar_opciones_comisiones(uuid, jsonb);
drop function public.ventas_guardar_vendedor(uuid, uuid, jsonb);
drop function public.ventas_guardar_porcentajes(uuid, jsonb);
drop function public.ventas_corregir_comision(uuid, uuid, uuid, text);
drop function public.ventas_liquidar_comisiones(uuid, date, jsonb, uuid);
drop function public.ventas_anular_liquidacion(uuid, uuid, text);
drop function public.ventas_pagar_liquidacion(uuid, uuid, jsonb, uuid);
drop function public.ventas_anular_pago_liquidacion(uuid, uuid, text);
drop function public.ventas_resumen_comisiones(uuid, date, text, integer, integer);
drop function public.ventas_detalle_comisiones(uuid, uuid, date, text, text, integer, integer);
drop function public.ventas_comision_de_venta(uuid, uuid);
drop function public.ventas_pagina_liquidaciones(uuid, uuid, text, integer, integer);
drop function public.ventas_detalle_liquidacion(uuid, uuid);
drop function private.ventas_comisiones_saldos(uuid, date, uuid);
drop function private.ventas_comisiones_ganadas(uuid, date, uuid, uuid);
drop function private.ventas_tomar_comisiones(uuid, uuid);
drop function private.ventas_anotar_comision();
drop function private.ventas_anotar_partes(uuid, uuid, uuid, boolean);
drop function private.ventas_comision_porcentaje(uuid, text, uuid, uuid, date);
drop function private.ventas_comisiones_a_cargo(uuid, uuid);
drop function private.ventas_comisiones_de_todos(uuid);
drop table public.ventas_comisiones_pagos;
drop table public.ventas_comisiones_liquidaciones_lineas;
drop table public.ventas_comisiones_liquidaciones;
drop table public.ventas_comisiones_partes;
drop table public.ventas_comisiones;
drop table public.ventas_comisiones_porcentajes;
drop table public.ventas_vendedores_equipos;
drop table public.ventas_vendedores;
drop function private.ventas_comision_protegida();
alter table public.ventas_precios_config
  drop constraint ventas_precios_config_comisiones_check,
  drop column comisiones_activas, drop column comisiones_momento, drop column comisiones_en_presupuesto, drop column comisiones_dia_pago;

delete from public.ajustes_roles_permisos where recurso = 'ventas_comisiones' and accion = 'gestionar';
update public.ajustes_permisos_catalogo set acciones = array['ver','editar']::text[],
  ayuda = 'Preparado para la pantalla de comisiones, que todavía no está disponible.' where recurso = 'ventas_comisiones';

commit;
