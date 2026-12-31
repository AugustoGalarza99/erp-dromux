-- Deshacer 029. Quita las dos consultas. No se pierde ningún dato.
begin;
drop function public.facturacion_libro_iva(uuid, date, date);
drop function public.ventas_estadisticas(uuid, date, date);
commit;
