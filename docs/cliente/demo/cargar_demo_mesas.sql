-- Demostración para clientes: fábrica de mesas de escritorio.
-- Son DATOS de ejemplo dentro de una empresa; no forman parte del programa.
-- Se carga una sola vez, en una empresa vacía, usando las mismas funciones que usa la aplicación.
-- Para otra empresa, cambiar solo el nombre de la línea marcada.
-- Si algo falla no se guarda nada.

do $demo$
declare
  v_nombre_empresa constant text := 'Empresa de prueba B';  -- <== empresa donde se carga
  v_empresa uuid;
  v_usuario uuid;
  v_deposito uuid;
  v_unidades jsonb := '{}';
  v_categorias jsonb := '{}';
  v_items jsonb := '{}';
  v_fila record;
  v_id uuid;
  v_orden record;
  v_linea jsonb;
  v_primera uuid;
  v_segunda uuid;
  v_etapa record;
begin
  select e.id into v_empresa from public.empresas e
    where e.nombre = v_nombre_empresa and e.activo;
  if v_empresa is null then
    raise exception 'No se encontró una empresa activa llamada «%»', v_nombre_empresa; end if;
  if exists (select 1 from public.stock_items where empresa_id = v_empresa) then
    raise exception 'La empresa «%» ya tiene ítems: la demostración solo se carga en una empresa vacía', v_nombre_empresa; end if;
  select m.usuario_id into v_usuario from public.empresas_usuarios m
    join public.ajustes_roles r on r.empresa_id = m.empresa_id and r.id = m.rol_id
    where m.empresa_id = v_empresa and m.activo and r.codigo = 'administrador'
    order by m.creado_en limit 1;
  if v_usuario is null then raise exception 'La empresa no tiene un administrador activo'; end if;
  -- Todo queda registrado a nombre de ese administrador.
  perform set_config('request.jwt.claim.sub', v_usuario::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);

  /* Depósito, unidades y categorías */
  insert into public.stock_depositos(empresa_id, codigo, nombre)
    values (v_empresa, 'principal', 'Depósito principal') returning id into v_deposito;
  for v_fila in select * from (values
      ('un', 'Unidad', 'un', 'cantidad'),
      ('m', 'Metro', 'm', 'longitud'),
      ('m2', 'Metro cuadrado', 'm²', 'superficie'),
      ('l', 'Litro', 'L', 'volumen')) t(codigo, nombre, simbolo, magnitud) loop
    insert into public.stock_unidades(empresa_id, codigo, nombre, simbolo, magnitud)
      values (v_empresa, v_fila.codigo, v_fila.nombre, v_fila.simbolo, v_fila.magnitud) returning id into v_id;
    v_unidades := v_unidades || jsonb_build_object(v_fila.codigo, v_id);
  end loop;
  for v_fila in select * from (values
      ('maderas', 'Maderas y paneles'), ('herrajes', 'Herrajes y fijaciones'),
      ('terminaciones', 'Terminaciones'), ('partes', 'Partes armadas'), ('muebles', 'Muebles')) t(codigo, nombre) loop
    insert into public.stock_categorias(empresa_id, codigo, nombre)
      values (v_empresa, v_fila.codigo, v_fila.nombre) returning id into v_id;
    v_categorias := v_categorias || jsonb_build_object(v_fila.codigo, v_id);
  end loop;

  /* Ítems: materia prima, insumos, semielaborados y producto terminado */
  for v_fila in select * from (values
      ('MP-001', 'Tablero de melamina 18 mm', 'materia_prima', 'm2', 'maderas', '12000', '', '10'),
      ('MP-002', 'Listón de pino 2x3', 'materia_prima', 'm', 'maderas', '1500', '', '30'),
      ('MP-003', 'Panel de fibra 6 mm', 'materia_prima', 'm2', 'maderas', '5000', '', '5'),
      ('MP-004', 'Tornillo 4x40', 'materia_prima', 'un', 'herrajes', '25', '', '200'),
      ('MP-005', 'Corredera para cajón (juego)', 'materia_prima', 'un', 'herrajes', '3500', '', '10'),
      ('MP-006', 'Manija metálica', 'materia_prima', 'un', 'herrajes', '1200', '', '10'),
      ('IN-001', 'Cola para madera', 'insumo', 'l', 'terminaciones', '4000', '', '2'),
      ('IN-002', 'Laca protectora', 'insumo', 'l', 'terminaciones', '9000', '', '2'),
      ('IN-003', 'Lija grano 180', 'insumo', 'un', 'terminaciones', '300', '', '20'),
      ('SE-001', 'Tapa de mesa terminada', 'semielaborado', 'un', 'partes', '', '', '0'),
      ('SE-002', 'Estructura con patas', 'semielaborado', 'un', 'partes', '', '', '0'),
      ('SE-003', 'Frente de cajón con manija', 'semielaborado', 'un', 'partes', '', '', '0'),
      ('SE-004', 'Cajón armado', 'semielaborado', 'un', 'partes', '', '', '0'),
      ('PT-001', 'Mesa de escritorio con 2 cajones', 'producto_terminado', 'un', 'muebles', '', '180000', '0')
    ) t(codigo, nombre, tipo, unidad, categoria, costo, precio, minimo) loop
    v_id := public.save_item_with_cost(v_empresa, null, jsonb_build_object(
      'codigo', v_fila.codigo, 'nombre', v_fila.nombre, 'tipo', v_fila.tipo,
      'unit_id', v_unidades->>v_fila.unidad, 'category_id', v_categorias->>v_fila.categoria,
      'codigo_barras', '', 'descripcion', '', 'stock_minimo', v_fila.minimo,
      'seguir_lotes', 'false', 'stock_infinito', 'false',
      'costo_referencia_ars', v_fila.costo, 'precio_venta_ars', v_fila.precio, 'activo', 'true'),
      null, false);
    v_items := v_items || jsonb_build_object(v_fila.codigo, v_id);
  end loop;

  /* Stock inicial */
  for v_fila in select * from (values
      ('MP-001', 30), ('MP-002', 80), ('MP-003', 20), ('MP-004', 500), ('MP-005', 16),
      ('MP-006', 40), ('IN-001', 5), ('IN-002', 6), ('IN-003', 50)) t(codigo, cantidad) loop
    perform public.post_stock_operation(v_empresa, (v_items->>v_fila.codigo)::uuid, v_deposito, null,
      'ingreso', v_fila.cantidad, 'Stock inicial de la demostración', gen_random_uuid(), null, null);
  end loop;

  /* Fórmulas: primero las partes y al final la mesa */
  for v_fila in select * from (values
      ('SE-001', '[["MP-001",1.2],["IN-003",1],["IN-002",0.15]]'),
      ('SE-002', '[["MP-002",5.6],["MP-004",16],["IN-001",0.08],["IN-002",0.1]]'),
      ('SE-003', '[["MP-001",0.1],["MP-006",1],["IN-002",0.02]]'),
      ('SE-004', '[["SE-003",1],["MP-003",0.5],["MP-004",12],["MP-005",1],["IN-001",0.05]]'),
      ('PT-001', '[["SE-001",1],["SE-002",1],["SE-004",2],["MP-004",8]]')
    ) t(producto, lineas) loop
    perform public.save_production_formula_v2(v_empresa, (v_items->>v_fila.producto)::uuid, 1,
      (select jsonb_agg(jsonb_build_object('component_id', v_items->>(x->>0), 'quantity', (x->>1)::numeric))
        from jsonb_array_elements(v_fila.lineas::jsonb) x),
      false, 1);
  end loop;

  /* Pedido 1: 2 mesas, fabricadas de punta a punta */
  v_primera := public.produccion_crear_orden_con_etapas(v_empresa, (v_items->>'PT-001')::uuid, 2,
    v_deposito, current_date, 'Ejemplo completo: 2 mesas', gen_random_uuid(), null,
    '{"packaging":[],"observations":{}}'::jsonb);
  -- La estructura se entrega con remito, para tener un ejemplo del documento.
  select o.id, o.formula_copia into v_etapa from public.produccion_ordenes o
    where o.empresa_id = v_empresa and o.orden_raiz_id = v_primera
      and o.producto_id = (v_items->>'SE-002')::uuid;
  perform public.issue_delivery_note(v_empresa, 'produccion', v_etapa.id, 'Sector de armado',
    'Materiales para armar las estructuras',
    (select jsonb_agg(jsonb_build_object('item_id', x->>'component_id', 'warehouse_id', v_deposito,
      'quantity', (x->>'quantity')::numeric)) from jsonb_array_elements(v_etapa.formula_copia) x),
    gen_random_uuid());
  -- De la etapa más profunda a la mesa.
  for v_orden in select o.id, o.formula_copia, o.cantidad_esperada from public.produccion_ordenes o
    where o.empresa_id = v_empresa and (o.id = v_primera or o.orden_raiz_id = v_primera)
    order by o.nivel desc, o.numero loop
    if not exists (select 1 from public.produccion_ordenes_eventos ev
      where ev.empresa_id = v_empresa and ev.orden_id = v_orden.id) then
      for v_linea in select value from jsonb_array_elements(v_orden.formula_copia) loop
        perform public.issue_production_material(v_empresa, v_orden.id, (v_linea->>'component_id')::uuid,
          v_deposito, null, (v_linea->>'quantity')::numeric, 'Entrega para fabricar', gen_random_uuid());
      end loop;
    end if;
    perform public.finish_production_job(v_empresa, v_orden.id, v_orden.cantidad_esperada,
      null, null, '', gen_random_uuid());
  end loop;

  /* Pedido 2: 4 mesas en pleno proceso (2 de 4 etapas terminadas) */
  v_segunda := public.produccion_crear_orden_con_etapas(v_empresa, (v_items->>'PT-001')::uuid, 4,
    v_deposito, current_date + 7, 'Pedido en curso: 4 mesas', gen_random_uuid(), null,
    '{"packaging":[],"observations":{}}'::jsonb);
  for v_orden in select o.id, o.formula_copia, o.cantidad_esperada from public.produccion_ordenes o
    where o.empresa_id = v_empresa and o.orden_raiz_id = v_segunda
      and o.producto_id in ((v_items->>'SE-003')::uuid, (v_items->>'SE-001')::uuid)
    order by o.nivel desc, o.numero loop
    for v_linea in select value from jsonb_array_elements(v_orden.formula_copia) loop
      perform public.issue_production_material(v_empresa, v_orden.id, (v_linea->>'component_id')::uuid,
        v_deposito, null, (v_linea->>'quantity')::numeric, 'Entrega para fabricar', gen_random_uuid());
    end loop;
    perform public.finish_production_job(v_empresa, v_orden.id, v_orden.cantidad_esperada,
      null, null, '', gen_random_uuid());
  end loop;
  -- Los cajones quedan en proceso, con sus materiales entregados por remito.
  select o.id, o.formula_copia into v_etapa from public.produccion_ordenes o
    where o.empresa_id = v_empresa and o.orden_raiz_id = v_segunda
      and o.producto_id = (v_items->>'SE-004')::uuid;
  perform public.issue_delivery_note(v_empresa, 'produccion', v_etapa.id, 'Sector de armado',
    'Materiales para armar los cajones',
    (select jsonb_agg(jsonb_build_object('item_id', x->>'component_id', 'warehouse_id', v_deposito,
      'quantity', (x->>'quantity')::numeric)) from jsonb_array_elements(v_etapa.formula_copia) x),
    gen_random_uuid());
end
$demo$;

-- Resumen de lo cargado (cambiar el nombre si se cargó en otra empresa).
select o.numero as orden, i.nombre as producto, o.cantidad_planificada::float as cantidad, o.estado,
  m.numero as etapa_de
from public.produccion_ordenes o
join public.empresas e on e.id = o.empresa_id and e.nombre = 'Empresa de prueba B'
join public.stock_items i on i.id = o.producto_id
left join public.produccion_ordenes m on m.id = o.orden_madre_id
order by o.numero;
