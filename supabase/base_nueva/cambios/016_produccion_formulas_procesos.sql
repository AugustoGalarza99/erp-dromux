-- 016 · Procesos internos dentro de una fórmula (opcional).
-- Una fórmula puede tener varios procesos (ej. «Preparación» y «Mezcla»), cada uno con sus
-- componentes, cantidades e instrucciones. El mismo material puede estar en más de un proceso.
-- Las líneas de `produccion_formulas_lineas` siguen siendo el TOTAL por componente (suma de los
-- procesos): órdenes, reservas, costos y fabricación no cambian. Sin procesos, todo funciona igual.
begin;

alter table public.produccion_formulas
  add column usa_procesos boolean not null default false;

create table public.produccion_formulas_procesos (
  id uuid not null default gen_random_uuid(),
  empresa_id uuid not null,
  producto_id uuid not null,
  orden integer not null check (orden between 1 and 20),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  instrucciones text not null default '' check (char_length(instrucciones) <= 2000),
  constraint produccion_formulas_procesos_pkey primary key (id),
  constraint produccion_formulas_procesos_empresa_id_id_key unique (empresa_id, id),
  constraint produccion_formulas_procesos_orden_key unique (empresa_id, producto_id, orden),
  constraint produccion_formulas_procesos_formula_fkey foreign key (empresa_id, producto_id)
    references public.produccion_formulas (empresa_id, producto_id) on delete cascade
);
create unique index produccion_formulas_procesos_nombre_idx
  on public.produccion_formulas_procesos (empresa_id, producto_id, lower(btrim(nombre)));
alter table public.produccion_formulas_procesos enable row level security;

create table public.produccion_formulas_procesos_lineas (
  empresa_id uuid not null,
  proceso_id uuid not null,
  componente_id uuid not null,
  orden integer not null check (orden >= 1),
  cantidad numeric(18,6) not null check (cantidad > 0),
  constraint produccion_formulas_procesos_lineas_pkey primary key (proceso_id, componente_id),
  constraint produccion_formulas_procesos_lineas_proceso_fkey foreign key (empresa_id, proceso_id)
    references public.produccion_formulas_procesos (empresa_id, id) on delete cascade,
  constraint produccion_formulas_procesos_lineas_componente_fkey foreign key (empresa_id, componente_id)
    references public.stock_items (empresa_id, id)
);
create index produccion_formulas_procesos_lineas_componente_idx
  on public.produccion_formulas_procesos_lineas (empresa_id, componente_id);
alter table public.produccion_formulas_procesos_lineas enable row level security;

create policy produccion_formulas_procesos_read on public.produccion_formulas_procesos
  as permissive for select to authenticated
  using ((select private.has_permission(empresa_id, 'produccion_formulas', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_ordenes', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_planificacion', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_disponibilidad', 'ver')));
create policy produccion_formulas_procesos_lineas_read on public.produccion_formulas_procesos_lineas
  as permissive for select to authenticated
  using ((select private.has_permission(empresa_id, 'produccion_formulas', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_ordenes', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_planificacion', 'ver'))
    or (select private.has_permission(empresa_id, 'produccion_disponibilidad', 'ver')));

revoke all on table public.produccion_formulas_procesos from public, anon, authenticated, service_role;
revoke all on table public.produccion_formulas_procesos_lineas from public, anon, authenticated, service_role;
grant truncate, references, trigger, maintain on table public.produccion_formulas_procesos to service_role;
grant truncate, references, trigger, maintain on table public.produccion_formulas_procesos_lineas to service_role;
grant select on table public.produccion_formulas_procesos to authenticated;
grant select on table public.produccion_formulas_procesos_lineas to authenticated;

comment on table public.produccion_formulas_procesos is 'Procesos internos de una fórmula (opcionales), con sus instrucciones.';
comment on table public.produccion_formulas_procesos_lineas is 'Componentes y cantidades de cada proceso de una fórmula.';

/*
 * Guarda una fórmula con o sin procesos en una sola transacción.
 *  - p_usa_procesos = false: usa p_lineas (como antes) y borra procesos previos.
 *  - p_usa_procesos = true: ignora p_lineas; p_procesos es
 *      [{nombre, instrucciones, lineas:[{componente_id, cantidad}]}]
 *    y el total por componente (suma de los procesos) se guarda como líneas de la fórmula.
 */
create or replace function public.produccion_guardar_formula_procesos(
  p_empresa uuid, p_producto uuid, p_cantidad_base numeric,
  p_usa_rendimiento boolean, p_factor_rendimiento numeric,
  p_usa_procesos boolean, p_lineas jsonb, p_procesos jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_proceso jsonb;
  v_linea jsonb;
  v_total jsonb;
  v_orden integer := 0;
  v_orden_linea integer;
  v_proceso_id uuid;
  v_nombre text;
  v_nombres text[] := '{}';
  v_componentes uuid[];
  v_componente uuid;
  v_cantidad numeric;
begin
  if auth.uid() is null or not private.has_permission(p_empresa,'produccion_formulas','editar') then
    raise exception 'Sin permiso para editar fórmulas' using errcode='42501';
  end if;
  if p_usa_procesos is null then raise exception 'Indicá si la fórmula lleva procesos'; end if;

  if not p_usa_procesos then
    perform public.save_production_formula_v2(p_empresa,p_producto,p_cantidad_base,p_lineas,
      p_usa_rendimiento,p_factor_rendimiento);
    delete from public.produccion_formulas_procesos where empresa_id=p_empresa and producto_id=p_producto;
    update public.produccion_formulas set usa_procesos=false where empresa_id=p_empresa and producto_id=p_producto;
    return;
  end if;

  if p_procesos is null or jsonb_typeof(p_procesos) <> 'array'
    or jsonb_array_length(p_procesos) not between 1 and 20 then
    raise exception 'Indicá entre 1 y 20 procesos';
  end if;
  for v_proceso in select value from jsonb_array_elements(p_procesos) loop
    v_nombre := lower(btrim(coalesce(v_proceso->>'nombre','')));
    if v_nombre = '' or char_length(v_nombre) > 80 then raise exception 'Cada proceso necesita un nombre (hasta 80 caracteres)'; end if;
    if v_nombre = any(v_nombres) then raise exception 'No repitas el nombre de un proceso'; end if;
    v_nombres := v_nombres || v_nombre;
    if char_length(coalesce(v_proceso->>'instrucciones','')) > 2000 then
      raise exception 'Las instrucciones de un proceso admiten hasta 2000 caracteres'; end if;
    if jsonb_typeof(v_proceso->'lineas') <> 'array' or jsonb_array_length(v_proceso->'lineas') not between 1 and 500 then
      raise exception 'Cada proceso necesita entre 1 y 500 componentes'; end if;
    v_componentes := '{}';
    for v_linea in select value from jsonb_array_elements(v_proceso->'lineas') loop
      v_componente := (v_linea->>'componente_id')::uuid;
      v_cantidad := (v_linea->>'cantidad')::numeric;
      if v_cantidad is null or v_cantidad <= 0 or v_cantidad >= 1000000000000
        or v_cantidad <> round(v_cantidad,6) then raise exception 'Cantidad de componente inválida'; end if;
      if v_componente = any(v_componentes) then raise exception 'No repitas un componente dentro del mismo proceso'; end if;
      v_componentes := v_componentes || v_componente;
    end loop;
  end loop;

  -- Total por componente; el guardado de la fórmula valida tipos, activos, ciclos y costos.
  select jsonb_agg(jsonb_build_object('component_id', t.componente, 'quantity', t.total))
    into v_total
    from (select (l.value->>'componente_id')::uuid as componente, sum((l.value->>'cantidad')::numeric) as total
      from jsonb_array_elements(p_procesos) p, jsonb_array_elements(p.value->'lineas') l
      group by 1) t;
  perform public.save_production_formula_v2(p_empresa,p_producto,p_cantidad_base,v_total,
    p_usa_rendimiento,p_factor_rendimiento);

  delete from public.produccion_formulas_procesos where empresa_id=p_empresa and producto_id=p_producto;
  for v_proceso in select value from jsonb_array_elements(p_procesos) loop
    v_orden := v_orden + 1;
    insert into public.produccion_formulas_procesos(empresa_id,producto_id,orden,nombre,instrucciones)
    values(p_empresa,p_producto,v_orden,btrim(v_proceso->>'nombre'),coalesce(v_proceso->>'instrucciones',''))
    returning id into v_proceso_id;
    v_orden_linea := 0;
    for v_linea in select value from jsonb_array_elements(v_proceso->'lineas') loop
      v_orden_linea := v_orden_linea + 1;
      insert into public.produccion_formulas_procesos_lineas(empresa_id,proceso_id,componente_id,orden,cantidad)
      values(p_empresa,v_proceso_id,(v_linea->>'componente_id')::uuid,v_orden_linea,(v_linea->>'cantidad')::numeric);
    end loop;
  end loop;
  update public.produccion_formulas set usa_procesos=true where empresa_id=p_empresa and producto_id=p_producto;
end;
$function$;

revoke all on function public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.produccion_guardar_formula_procesos(uuid,uuid,numeric,boolean,numeric,boolean,jsonb,jsonb)
  to authenticated;

commit;
