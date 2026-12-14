-- Deshace 017. Se niega si ya hay envasados: borraría la trazabilidad de movimientos de stock.
begin;

do $$ begin
  if exists (select 1 from public.produccion_envasados) then
    raise exception 'Hay envasados registrados: no se puede deshacer 017 sin perder su historial';
  end if;
end $$;

drop function public.produccion_envasados_pagina(uuid, uuid, integer);
drop function public.stock_familias_presentacion(uuid, text, integer);
drop function public.produccion_presentaciones_de(uuid, uuid);
drop function public.produccion_anular_envasado(uuid, uuid, text);
drop function public.produccion_envasar(uuid, uuid, uuid, uuid, uuid, text, jsonb, numeric, text, uuid);
drop function public.produccion_crear_presentaciones(uuid, uuid, uuid[]);
drop function public.produccion_asignar_envase_vacio(uuid, uuid, uuid);
drop trigger produccion_tipos_envase_proteger on public.produccion_tipos_envase;
drop function private.produccion_proteger_tipo_envase();

-- Los productos creados como presentación se conservan; solo se pierde el vínculo con el granel.
drop table public.produccion_envasados_lineas;
drop table public.produccion_envasados;
drop table public.produccion_presentaciones;
alter table public.produccion_tipos_envase drop column item_envase_id;
alter table public.produccion_tipos_envase drop constraint produccion_tipos_envase_empresa_id_017_key;

commit;
