-- Deshacer 016. Se pierde el detalle por proceso; los totales por componente de cada fórmula quedan.
begin;
drop function if exists public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb);
drop table if exists public.produccion_formulas_procesos_lineas;
drop table if exists public.produccion_formulas_procesos;
alter table public.produccion_formulas drop column if exists usa_procesos;
commit;
