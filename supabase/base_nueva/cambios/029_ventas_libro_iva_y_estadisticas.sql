-- 029 · Libro IVA Ventas y estadísticas de ventas. Solo lectura: dos funciones nuevas, sin tablas ni datos modificados.
-- Libro IVA: comprobantes autorizados del entorno vigente, por fecha del comprobante. Las notas de crédito restan.
-- Estadísticas: importes netos (sin IVA), menos devoluciones y anulaciones, por fecha de la venta. Igual criterio que Reportes › Por período.
-- Ninguna de las dos devuelve costos.
begin;

create function public.facturacion_libro_iva(p_empresa uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_entorno text;
begin
  -- El libro tiene que estar completo: pide ver Facturación y las ventas de todos.
  if auth.uid() is null or not private.has_permission(p_empresa, 'facturacion', 'ver')
    or not private.has_permission(p_empresa, 'ventas_de_todos', 'ver') then
    raise exception 'Para el Libro IVA hace falta ver Facturación y las ventas de todos' using errcode = '42501'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 366 then
    raise exception 'Elegí un período de hasta un año'; end if;
  v_entorno := private.facturacion_entorno(p_empresa);
  return (with filas as (
      select c.*, case when c.clase = 'nota_credito' then -1 else 1 end as signo
      from public.facturacion_comprobantes c
      where c.empresa_id = p_empresa and c.entorno = v_entorno and c.estado = 'autorizado' and c.fecha between p_desde and p_hasta),
    alicuotas as (
      select d.porcentaje, sum(f.signo * d.base) as base, sum(f.signo * d.impuesto) as impuesto
      from filas f cross join lateral jsonb_to_recordset(f.impuestos_detalle) d(porcentaje numeric, base numeric, impuesto numeric)
      group by d.porcentaje)
    select jsonb_build_object(
      'entorno', v_entorno,
      'sin_resolver', (select count(*) from public.facturacion_comprobantes c where c.empresa_id = p_empresa and c.entorno = v_entorno
        and c.estado in ('pendiente', 'enviado') and c.fecha between p_desde and p_hasta),
      'totales', (select jsonb_build_object('cantidad', count(*), 'neto_gravado', coalesce(sum(signo * neto_gravado), 0),
        'exento', coalesce(sum(signo * exento), 0), 'no_gravado', coalesce(sum(signo * no_gravado), 0),
        'total_impuesto', coalesce(sum(signo * total_impuesto), 0), 'total', coalesce(sum(signo * total), 0)) from filas),
      'alicuotas', (select coalesce(jsonb_agg(jsonb_build_object('porcentaje', a.porcentaje, 'base', a.base, 'impuesto', a.impuesto)
        order by a.porcentaje), '[]'::jsonb) from alicuotas a),
      'filas', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', f.id, 'fecha', f.fecha, 'clase', f.clase, 'letra', f.letra, 'codigo_arca', f.codigo_arca,
          'nombre', private.facturacion_nombre(f.clase, f.letra), 'numero', private.facturacion_numero(f.punto_venta, f.numero),
          'cliente_nombre', f.receptor ->> 'nombre', 'condicion_iva', f.receptor ->> 'condicion_iva',
          'documento_codigo', (f.receptor ->> 'documento_codigo')::integer, 'documento', f.receptor ->> 'documento',
          'neto_gravado', f.signo * f.neto_gravado, 'exento', f.signo * f.exento, 'no_gravado', f.signo * f.no_gravado,
          'total_impuesto', f.signo * f.total_impuesto, 'total', f.signo * f.total, 'cae', f.cae, 'cae_vence', f.cae_vence,
          'alicuotas', (select coalesce(jsonb_agg(jsonb_build_object('porcentaje', d.porcentaje, 'base', f.signo * d.base,
              'impuesto', f.signo * d.impuesto) order by d.porcentaje), '[]'::jsonb)
            from jsonb_to_recordset(f.impuestos_detalle) d(porcentaje numeric, base numeric, impuesto numeric)))
        order by f.fecha, f.codigo_arca, f.punto_venta, f.numero), '[]'::jsonb) from filas f)));
end;
$function$;

create function public.ventas_estadisticas(p_empresa uuid, p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_autor uuid; v_antes_desde date; v_antes_hasta date; v_inicio timestamptz; v_corte timestamptz; v_fin timestamptz;
  v_marcas boolean; v_pedidos uuid[]; v_ventas uuid[]; v_situaciones jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not private.has_permission(p_empresa, 'reportes', 'ver')
    or not private.has_permission(p_empresa, 'ventas_pedidos', 'ver') then
    raise exception 'Sin permiso para ver las estadísticas de ventas' using errcode = '42501'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 366 then
    raise exception 'Elegí un período de hasta un año'; end if;

  -- Con qué se compara: si el período está dentro de un mes y empieza el 1, con los mismos días del mes anterior.
  if p_desde = date_trunc('month', p_desde)::date and date_trunc('month', p_hasta) = date_trunc('month', p_desde) then
    v_antes_desde := (p_desde - interval '1 month')::date;
    v_antes_hasta := case when p_hasta = (p_desde + interval '1 month')::date - 1 then p_desde - 1
      else least(v_antes_desde + (p_hasta - p_desde), p_desde - 1) end;
  else
    v_antes_desde := p_desde - (p_hasta - p_desde + 1);
    v_antes_hasta := p_desde - 1;
  end if;
  v_inicio := p_desde::timestamp at time zone 'America/Argentina/Buenos_Aires';
  v_fin := (p_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';
  v_corte := (v_antes_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires';

  v_autor := private.autor_de_ventas_visible(p_empresa);
  v_marcas := private.module_enabled(p_empresa, 'facturacion');

  -- Facturado, por facturar o Presupuesto: la misma cuenta que usan las demás pantallas. Solo para el período elegido.
  if v_marcas then
    select coalesce(array_agg(distinct s.pedido_id) filter (where s.pedido_id is not null), '{}'),
      coalesce(array_agg(s.id) filter (where s.pedido_id is null and s.clase = 'mercaderia'), '{}')
      into v_pedidos, v_ventas
      from public.ventas s where s.empresa_id = p_empresa and (v_autor is null or s.autor_id = v_autor)
        and s.creado_en >= v_inicio and s.creado_en < v_fin;
    select coalesce(jsonb_object_agg(x.origen_id, x.situacion), '{}'::jsonb) into v_situaciones
      from private.facturacion_situaciones(p_empresa, v_pedidos, v_ventas) x;
  end if;

  return (with v as materialized (
      select s.id, s.clase, s.cliente_id, s.mostrador, s.autor_id, s.pedido_id, s.creado_en >= v_inicio as actual,
        s.total - coalesce((select sum(a.credito_total) from public.ventas_ajustes a where a.empresa_id = s.empresa_id and a.venta_id = s.id), 0) as neto
      from public.ventas s
      where s.empresa_id = p_empresa and (v_autor is null or s.autor_id = v_autor)
        and ((s.creado_en >= v_inicio and s.creado_en < v_fin)
          or (s.creado_en >= (v_antes_desde::timestamp at time zone 'America/Argentina/Buenos_Aires') and s.creado_en < v_corte))),
    l as materialized (
      select v.actual, v.id as venta_id, x.item_id, x.item_codigo, x.item_nombre, x.unidad_simbolo, x.lista_precio_id,
        x.cantidad - coalesce(d.cantidad, 0) as cantidad, x.total_linea - coalesce(d.credito, 0) as neto
      from v
      join public.ventas_lineas x on x.empresa_id = p_empresa and x.venta_id = v.id
      left join lateral (select sum(al.cantidad) as cantidad, sum(al.credito_importe) as credito from public.ventas_ajustes_lineas al
        where al.empresa_id = x.empresa_id and al.venta_id = x.venta_id and al.venta_linea = x.linea) d on true),
    clientes as (
      select case when v.mostrador then null else v.cliente_id end as id,
        coalesce(sum(v.neto) filter (where v.actual), 0) as neto, coalesce(sum(v.neto) filter (where not v.actual), 0) as antes,
        count(*) filter (where v.actual and v.clase = 'mercaderia') as ventas
      from v group by 1),
    vendedores as (
      select v.autor_id as id,
        coalesce(sum(v.neto) filter (where v.actual), 0) as neto, coalesce(sum(v.neto) filter (where not v.actual), 0) as antes,
        count(*) filter (where v.actual and v.clase = 'mercaderia') as ventas
      from v group by 1),
    productos as (
      select l.item_id, case when l.item_id is null then l.item_nombre end as suelto, l.unidad_simbolo as unidad,
        max(l.item_nombre) as nombre, max(l.item_codigo) as codigo,
        coalesce(sum(l.neto) filter (where l.actual), 0) as neto, coalesce(sum(l.neto) filter (where not l.actual), 0) as antes,
        coalesce(sum(l.cantidad) filter (where l.actual), 0) as cantidad
      from l group by 1, 2, 3),
    listas as (
      select l.lista_precio_id as id,
        coalesce(sum(l.neto) filter (where l.actual), 0) as neto, coalesce(sum(l.neto) filter (where not l.actual), 0) as antes,
        count(distinct l.venta_id) filter (where l.actual) as ventas
      from l group by 1),
    marcas as (
      select case when v.clase = 'cargo' then 'facturado'
          else coalesce(v_situaciones ->> coalesce(v.pedido_id, v.id)::text, 'sin_marca') end as situacion,
        sum(v.neto) as neto, count(*) filter (where v.clase = 'mercaderia') as ventas
      from v where v.actual and v_marcas group by 1)
    select jsonb_build_object(
      'antes_desde', v_antes_desde, 'antes_hasta', v_antes_hasta, 'solo_propias', v_autor is not null, 'usa_marca', v_marcas,
      'total', (select jsonb_build_object('neto', coalesce(sum(neto) filter (where actual), 0),
        'antes', coalesce(sum(neto) filter (where not actual), 0),
        'ventas', count(*) filter (where actual and clase = 'mercaderia'),
        'ventas_antes', count(*) filter (where not actual and clase = 'mercaderia')) from v),
      -- Bonificaciones, intereses y otros importes que no son de un producto.
      'sin_producto', (select coalesce(sum(neto), 0) from v where actual) - (select coalesce(sum(neto), 0) from l where actual),
      'por_cliente', (select coalesce(jsonb_agg(jsonb_build_object('clave', coalesce(g.id::text, 'mostrador'),
          'nombre', coalesce(c.nombre, 'Sin cliente cargado'), 'neto', g.neto, 'antes', g.antes, 'ventas', g.ventas)
          order by g.neto desc, g.antes desc, c.nombre), '[]'::jsonb)
        from clientes g left join public.ventas_clientes c on c.empresa_id = p_empresa and c.id = g.id
        where g.neto <> 0 or g.antes <> 0 or g.ventas > 0),
      'por_vendedor', (select coalesce(jsonb_agg(jsonb_build_object('clave', g.id, 'nombre', private.nombre_de_usuario(p_empresa, g.id),
          'neto', g.neto, 'antes', g.antes, 'ventas', g.ventas) order by g.neto desc, g.antes desc, g.id), '[]'::jsonb)
        from vendedores g where g.neto <> 0 or g.antes <> 0 or g.ventas > 0),
      'por_producto', (select coalesce(jsonb_agg(jsonb_build_object('clave', coalesce(g.item_id::text, 'suelto:' || g.suelto) || ':' || g.unidad,
          'nombre', g.nombre, 'codigo', g.codigo, 'unidad', g.unidad, 'cantidad', g.cantidad, 'neto', g.neto, 'antes', g.antes)
          order by g.neto desc, g.antes desc, g.nombre), '[]'::jsonb)
        from productos g where g.neto <> 0 or g.antes <> 0 or g.cantidad <> 0),
      'por_lista', (select coalesce(jsonb_agg(jsonb_build_object('clave', coalesce(g.id::text, 'sin_lista'),
          'nombre', coalesce(p.nombre, 'Sin lista'), 'neto', g.neto, 'antes', g.antes, 'ventas', g.ventas)
          order by g.neto desc, g.antes desc, p.nombre), '[]'::jsonb)
        from listas g left join public.ventas_listas_precios p on p.empresa_id = p_empresa and p.id = g.id
        where g.neto <> 0 or g.antes <> 0 or g.ventas > 0),
      'por_marca', (select coalesce(jsonb_agg(jsonb_build_object('clave', g.situacion, 'neto', g.neto, 'ventas', g.ventas)
          order by g.neto desc, g.situacion), '[]'::jsonb) from marcas g where g.neto <> 0 or g.ventas > 0)));
end;
$function$;

revoke all on function public.facturacion_libro_iva(uuid, date, date), public.ventas_estadisticas(uuid, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.facturacion_libro_iva(uuid, date, date), public.ventas_estadisticas(uuid, date, date) to authenticated;

commit;
