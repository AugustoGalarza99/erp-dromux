# Ventas

_Generado por `documentar.mjs`; no editar a mano._

## ventas

Ventas directas y entregas de pedidos (una por cada entrega).

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| numero | bigint | sí |  |  | ver |
| solicitud_id | uuid | sí |  |  | — |
| solicitud_datos | jsonb | sí |  |  | — |
| cliente_id | uuid | sí |  | → ventas_clientes | ver |
| cliente_nombre | text | sí |  |  | ver |
| cliente_identificacion_fiscal | text | sí |  |  | ver |
| nota | text | sí |  |  | ver |
| total | numeric(18,2) | sí |  |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| pedido_id | uuid | no |  | → ventas_pedidos | ver |
| entregado_por | uuid | no |  | → users | ver |
| vence_en | date | no |  |  | ver |
| total_impuesto | numeric(18,2) | sí | 0 |  | ver |
| impuestos_detalle | jsonb | sí | '[]'::jsonb |  | ver |
| total_a_cobrar | numeric(18,2) | no | (total + total_impuesto) |  | ver |
| marca | text | no |  |  | ver |
| clase | text | sí | 'mercaderia'::text |  | ver |
| mostrador | boolean | sí | false |  | ver |
| cliente_documento_tipo | text | no |  |  | ver |

Reglas:
- `CHECK ((clase = ANY (ARRAY['mercaderia'::text, 'cargo'::text])))`
- `CHECK ((cliente_documento_tipo = ANY (ARRAY['cuit'::text, 'cuil'::text, 'dni'::text])))`
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, numero)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK (((pedido_id IS NULL) = (entregado_por IS NULL)))`
- `CHECK (((total_impuesto >= (0)::numeric) AND (jsonb_typeof(impuestos_detalle) = 'array'::text)))`
- `CHECK (((marca = ANY (ARRAY['con_factura'::text, 'presupuesto'::text])) AND ((marca IS NULL) OR (pedido_id IS NULL))))`
- `CHECK (((length(btrim(nota)) >= 3) AND (length(btrim(nota)) <= 500)))`
- `CHECK ((numero > 0))`
- `CHECK ((total >= (0)::numeric))`

Seguridad por filas: ventas_read (SELECT).

Automatismos: sales_immutable → reject_stock_history_mutation, ventas_anotar_comision → ventas_anotar_comision, ventas_exigir_condicion → facturacion_exigir_condicion.

## ventas_ajustes

Anulaciones y devoluciones de ventas.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| venta_id | uuid | sí |  | → ventas | ver |
| solicitud_id | uuid | sí |  |  | ver |
| tipo | text | sí |  |  | ver |
| motivo | text | sí |  |  | ver |
| credito_total | numeric(18,2) | sí |  |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| credito_impuesto | numeric(18,2) | sí | 0 |  | ver |
| impuestos_detalle | jsonb | sí | '[]'::jsonb |  | ver |
| credito_a_cobrar | numeric(18,2) | no | (credito_total + credito_impuesto) |  | ver |
| comprobante_id | uuid | no |  | → facturacion_comprobantes | ver |

Reglas:
- `CHECK ((credito_total >= (0)::numeric))`
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK (((credito_impuesto >= (0)::numeric) AND (jsonb_typeof(impuestos_detalle) = 'array'::text)))`
- `CHECK (((length(btrim(motivo)) >= 5) AND (length(btrim(motivo)) <= 300)))`
- `CHECK ((tipo = ANY (ARRAY['anulacion'::text, 'devolucion'::text])))`

Seguridad por filas: ventas_ajustes_read (SELECT).

Automatismos: sale_adjustments_immutable → reject_stock_history_mutation.

## ventas_ajustes_lineas

Productos de cada anulación o devolución.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| ajuste_id | uuid | sí |  | clave → ventas_ajustes | ver |
| venta_id | uuid | sí |  |  | ver |
| venta_linea | smallint | sí |  | clave → ventas_lineas | ver |
| cantidad | numeric(18,6) | sí |  |  | ver |
| credito_importe | numeric(18,2) | sí |  |  | ver |
| reingresado | boolean | sí |  |  | ver |
| operacion_stock_id | uuid | no |  | → stock_operaciones | ver |
| vuelve_al_pedido | boolean | sí | false |  | ver |

Reglas:
- `CHECK ((cantidad > (0)::numeric))`
- `CHECK ((reingresado = (operacion_stock_id IS NOT NULL)))`
- `CHECK ((credito_importe >= (0)::numeric))`

Seguridad por filas: ventas_ajustes_lineas_read (SELECT).

Automatismos: sale_adjustment_lines_immutable → reject_stock_history_mutation.

## ventas_aplicaciones

Qué parte de cada recibo paga cada venta, o se devolvió. Solo se agrega.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  |  | — |
| recibo_id | uuid | sí |  | → ventas_recibos | — |
| venta_id | uuid | no |  | → ventas | — |
| reintegro_id | uuid | no |  | → ventas_reintegros | — |
| importe | numeric(18,2) | sí |  |  | — |
| origen | text | sí |  |  | — |
| solicitud_id | uuid | no |  |  | — |
| autor_id | uuid | sí |  | → users | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK (((num_nonnulls(venta_id, reintegro_id) = 1) AND ((origen = 'reintegro'::text) = (reintegro_id IS NOT NULL))))`
- `CHECK ((origen = ANY (ARRAY['cobro'::text, 'sena'::text, 'a_favor'::text, 'devolucion'::text, 'anulacion'::text, 'reintegro'::text])))`
- `CHECK ( CASE WHEN (origen = ANY (ARRAY['devolucion'::text, 'anulacion'::text])) THEN (importe < (0)::numeric) ELSE (importe > (0)::numeric) END)`

Automatismos: ventas_aplicaciones_controlada → ventas_aplicacion_controlada, ventas_aplicaciones_protegida → reject_stock_history_mutation.

## ventas_clientes

Clientes, con su lista de precios.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver, crear |
| nombre | text | sí |  |  | ver, crear, editar |
| identificacion_fiscal | text | sí | ''::text |  | ver, crear, editar |
| email | text | sí | ''::text |  | ver, crear, editar |
| telefono | text | sí | ''::text |  | ver, crear, editar |
| direccion | text | sí | ''::text |  | ver, crear, editar |
| nota | text | sí | ''::text |  | ver, crear, editar |
| activo | boolean | sí | true |  | ver, crear, editar |
| creado_en | timestamp with time zone | sí | now() |  | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| condicion_iva | text | no |  |  | ver |
| documento_tipo | text | no |  |  | ver |
| tipo_cliente_id | uuid | no |  | → ventas_clientes_tipos | ver |
| vendedor_id | uuid | no |  | → users | ver |
| plazo_dias | integer | no |  |  | ver |
| anticipo_porcentaje | numeric(5,2) | no |  |  | ver |
| limite_credito | numeric(18,2) | no |  |  | — |
| contactos | jsonb | sí | '[]'::jsonb |  | ver |
| direcciones | jsonb | sí | '[]'::jsonb |  | ver |
| actualizado_en | timestamp with time zone | no |  |  | ver |
| actualizado_por | uuid | no |  |  | ver |
| mostrador | boolean | sí | false |  | — |

Reglas:
- `CHECK (((anticipo_porcentaje >= (0)::numeric) AND (anticipo_porcentaje <= (100)::numeric)))`
- `CHECK ((condicion_iva = ANY (ARRAY['responsable_inscripto'::text, 'monotributista'::text, 'exento'::text, 'consumidor_final'::text, 'no_alcanzado'::text])))`
- `CHECK ((jsonb_typeof(contactos) = 'array'::text))`
- `CHECK ((length(direccion) <= 240))`
- `CHECK ((jsonb_typeof(direcciones) = 'array'::text))`
- `CHECK ((documento_tipo = ANY (ARRAY['cuit'::text, 'cuil'::text, 'dni'::text, 'otro'::text])))`
- `CHECK ((length(email) <= 160))`
- `UNIQUE (empresa_id, id)`
- `CHECK ((length(identificacion_fiscal) <= 30))`
- `CHECK ((limite_credito >= (0)::numeric))`
- `CHECK (((length(btrim(nombre)) >= 2) AND (length(btrim(nombre)) <= 160)))`
- `CHECK ((length(nota) <= 500))`
- `CHECK (((plazo_dias >= 0) AND (plazo_dias <= 730)))`
- `CHECK ((length(telefono) <= 40))`

Seguridad por filas: ventas_clientes_insert (INSERT), ventas_clientes_read (SELECT), ventas_clientes_update (UPDATE).

Automatismos: ventas_clientes_documento → ventas_cliente_documento, ventas_clientes_mostrador → ventas_mostrador_protegido.

## ventas_clientes_listas

Otras listas de precios que puede usar cada cliente, además de la principal.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| cliente_id | uuid | sí |  | clave → ventas_clientes | ver |
| lista_precio_id | uuid | sí |  | clave → ventas_listas_precios | ver |

Seguridad por filas: ventas_clientes_listas_read (SELECT).

## ventas_clientes_tipos

Tipos de cliente de cada empresa, con su lista propuesta.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver |
| nombre | text | sí |  |  | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| activo | boolean | sí | true |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |

Reglas:
- `UNIQUE (empresa_id, id)`
- `CHECK (((length(btrim(nombre)) >= 2) AND (length(btrim(nombre)) <= 80)))`

Seguridad por filas: ventas_clientes_tipos_read (SELECT).

## ventas_cobros

Cada medio de pago de un recibo.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| venta_id | uuid | no |  | → ventas | ver |
| solicitud_id | uuid | sí |  |  | ver |
| importe | numeric(18,2) | sí |  |  | ver |
| medio_pago | text | sí |  |  | ver |
| fecha_pago | date | sí |  |  | ver |
| referencia | text | sí | ''::text |  | ver |
| nota | text | sí | ''::text |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| recibo_id | uuid | sí |  | → ventas_recibos | ver |
| proveedor_id | uuid | no |  | → compras_proveedores | ver |

Reglas:
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK ((importe > (0)::numeric))`
- `CHECK ((medio_pago = ANY (ARRAY['efectivo'::text, 'transferencia'::text, 'tarjeta'::text, 'cheque'::text, 'pago_a_tercero'::text, 'otro'::text])))`
- `CHECK ((length(nota) <= 500))`
- `CHECK (((proveedor_id IS NULL) OR (medio_pago = 'pago_a_tercero'::text)))`
- `CHECK ((length(referencia) <= 100))`

Seguridad por filas: ventas_cobros_read (SELECT).

Automatismos: sale_payments_immutable → reject_stock_history_mutation.

## ventas_cobros_antiduplicado

Evita registrar dos veces una venta con cobro.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| solicitud_id | uuid | sí |  | clave | — |
| venta_id | uuid | sí |  | → ventas | — |
| solicitud_cobro_id | uuid | no |  |  | — |
| modo_pago | text | sí |  |  | — |
| importe | numeric(18,2) | no |  |  | — |
| medio_pago | text | no |  |  | — |
| cuenta_id | uuid | no |  | → finanzas_cuentas | — |
| autor_id | uuid | sí |  | → users | — |

Reglas:
- `UNIQUE (empresa_id, venta_id)`
- `CHECK ((modo_pago = ANY (ARRAY['pendiente'::text, 'parcial'::text, 'pagado'::text])))`

## ventas_cobros_reversiones

Cobros anulados.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| venta_id | uuid | no |  | → ventas | ver |
| cobro_id | uuid | sí |  | → ventas_cobros | ver |
| motivo | text | sí |  |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |

Reglas:
- `UNIQUE (empresa_id, cobro_id)`
- `CHECK (((length(btrim(motivo)) >= 5) AND (length(btrim(motivo)) <= 300)))`

Seguridad por filas: ventas_cobros_reversiones_read (SELECT).

Automatismos: sale_payment_reversals_immutable → reject_stock_history_mutation.

## ventas_comisiones

De quién es cada venta con comisión y si se gana al cobrar o al vender.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| venta_id | uuid | sí |  | clave → ventas | — |
| vendedor_id | uuid | no |  | → users | — |
| momento | text | sí |  |  | — |
| correcciones | jsonb | sí | '[]'::jsonb |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK ((jsonb_typeof(correcciones) = 'array'::text))`
- `CHECK ((momento = ANY (ARRAY['cobrado'::text, 'vendido'::text])))`

## ventas_comisiones_liquidaciones

Liquidaciones de comisiones: a quién, hasta qué día y cuánto. Se anulan, no se borran.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  | → empresas | — |
| numero | bigint | sí |  |  | — |
| solicitud_id | uuid | sí |  |  | — |
| persona_id | uuid | sí |  | → users | — |
| persona_nombre | text | sí |  |  | — |
| desde | date | no |  |  | — |
| hasta | date | sí |  |  | — |
| pagar_desde | date | no |  |  | — |
| importe | numeric(18,2) | sí |  |  | — |
| autor_id | uuid | sí |  | → users | — |
| autor_nombre | text | sí | ''::text |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| anulada_en | timestamp with time zone | no |  |  | — |
| anulada_por | uuid | no |  | → users | — |
| anulada_por_nombre | text | no |  |  | — |
| motivo_anulacion | text | no |  |  | — |

Reglas:
- `CHECK (((num_nonnulls(anulada_en, anulada_por, motivo_anulacion) = ANY (ARRAY[0, 3])) AND ((length(btrim(motivo_anulacion)) >= 5) AND (length(btrim(motivo_anulacion)) <= 300))))`
- `UNIQUE (empresa_id, id)`
- `CHECK ((importe > (0)::numeric))`
- `UNIQUE (empresa_id, numero)`
- `UNIQUE (empresa_id, solicitud_id, persona_id)`

Automatismos: ventas_comisiones_liquidaciones_protegido → ventas_comision_protegida.

## ventas_comisiones_liquidaciones_lineas

Detalle por venta de cada liquidación. Un importe negativo descuenta algo pagado de más.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| liquidacion_id | uuid | sí |  | clave → ventas_comisiones_liquidaciones | — |
| venta_id | uuid | sí |  | clave → ventas | — |
| papel | text | sí |  | clave | — |
| venta_neto | numeric(18,2) | sí |  |  | — |
| base | numeric(18,2) | sí |  |  | — |
| porcentaje | numeric(5,2) | no |  |  | — |
| importe | numeric(18,2) | sí |  |  | — |

Reglas:
- `CHECK ((importe <> (0)::numeric))`
- `CHECK ((papel = ANY (ARRAY['vendedor'::text, 'gerente'::text, 'participacion'::text])))`

Automatismos: ventas_comisiones_liquidaciones_lineas_protegido → ventas_comision_protegida.

## ventas_comisiones_pagos

Pagos de liquidaciones, con su salida de caja si hay Finanzas.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  |  | — |
| liquidacion_id | uuid | sí |  | → ventas_comisiones_liquidaciones | — |
| solicitud_id | uuid | sí |  |  | — |
| fecha | date | sí |  |  | — |
| medio_pago | text | sí |  |  | — |
| importe | numeric(18,2) | sí |  |  | — |
| nota | text | sí | ''::text |  | — |
| cuenta_id | uuid | no |  | → finanzas_cuentas | — |
| movimiento_finanzas_id | uuid | no |  | → finanzas_movimientos | — |
| autor_id | uuid | sí |  | → users | — |
| autor_nombre | text | sí | ''::text |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| anulado_en | timestamp with time zone | no |  |  | — |
| anulado_por | uuid | no |  | → users | — |
| anulado_por_nombre | text | no |  |  | — |
| motivo_anulacion | text | no |  |  | — |
| movimiento_anulacion_id | uuid | no |  | → finanzas_movimientos | — |

Reglas:
- `CHECK (((num_nonnulls(anulado_en, anulado_por, motivo_anulacion) = ANY (ARRAY[0, 3])) AND ((length(btrim(motivo_anulacion)) >= 5) AND (length(btrim(motivo_anulacion)) <= 300)) AND ((movimiento_anulacion_id IS NULL) OR (anulado_en IS NOT NULL))))`
- `CHECK (((cuenta_id IS NULL) = (movimiento_finanzas_id IS NULL)))`
- `CHECK ((importe > (0)::numeric))`
- `CHECK ((medio_pago = ANY (ARRAY['efectivo'::text, 'transferencia'::text, 'otro'::text])))`
- `CHECK ((length(nota) <= 300))`
- `UNIQUE (empresa_id, solicitud_id)`

Automatismos: ventas_comisiones_pagos_protegido → ventas_comision_protegida.

## ventas_comisiones_partes

Quién cobra por cada venta y con qué porcentaje, según la lista usada.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  |  | — |
| venta_id | uuid | sí |  | → ventas_comisiones | — |
| persona_id | uuid | sí |  | → users | — |
| papel | text | sí |  |  | — |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | — |
| porcentaje | numeric(5,2) | sí |  |  | — |

Reglas:
- `CHECK ((papel = ANY (ARRAY['vendedor'::text, 'gerente'::text, 'participacion'::text])))`
- `CHECK (((porcentaje > (0)::numeric) AND (porcentaje <= (100)::numeric)))`
- `UNIQUE NULLS NOT DISTINCT (empresa_id, venta_id, persona_id, papel, lista_precio_id)`

## ventas_comisiones_porcentajes

Porcentajes por persona, por lista y general, con la fecha desde la que rigen. Solo se agregan.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  | → empresas | — |
| papel | text | sí |  |  | — |
| persona_id | uuid | no |  | → users | — |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | — |
| porcentaje | numeric(5,2) | no |  |  | — |
| vigente_desde | date | sí |  |  | — |
| orden | bigint | sí | automático |  | — |
| autor_id | uuid | sí |  | → users | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK (((papel = ANY (ARRAY['vendedor'::text, 'gerente'::text])) AND ((papel = 'vendedor'::text) OR (persona_id IS NOT NULL))))`
- `CHECK (((porcentaje >= (0)::numeric) AND (porcentaje <= (100)::numeric)))`

Automatismos: ventas_comisiones_porcentajes_protegido → ventas_comision_protegida.

## ventas_items_config

Impuesto y contenido de venta por producto.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| item_id | uuid | sí |  | clave → stock_items | ver |
| impuesto_porcentaje | numeric(5,2) | no |  |  | ver |
| contenido_cantidad | numeric(18,6) | no |  |  | ver |
| contenido_unidad_id | uuid | no |  | → stock_unidades | ver |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| actualizado_por | uuid | no |  |  | ver |

Reglas:
- `CHECK (((contenido_cantidad IS NULL) = (contenido_unidad_id IS NULL)))`
- `CHECK (((contenido_cantidad IS NULL) OR (contenido_cantidad > (0)::numeric)))`
- `CHECK (((impuesto_porcentaje IS NULL) OR ((impuesto_porcentaje >= (0)::numeric) AND (impuesto_porcentaje <= (100)::numeric))))`

Seguridad por filas: ventas_items_config_read (SELECT).

## ventas_lineas

Productos de cada venta o entrega, con su depósito y lote.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| venta_id | uuid | sí |  | clave → ventas | ver |
| linea | smallint | sí |  | clave | ver |
| item_id | uuid | no |  | → stock_items | ver |
| item_codigo | text | sí |  |  | ver |
| item_nombre | text | sí |  |  | ver |
| unidad_simbolo | text | sí |  |  | ver |
| deposito_id | uuid | no |  | → stock_depositos | ver |
| deposito_codigo | text | sí |  |  | ver |
| lote_codigo | text | no |  |  | ver |
| cantidad | numeric(18,6) | sí |  |  | ver |
| precio_unitario | numeric(18,2) | sí |  |  | ver |
| total_linea | numeric(18,2) | sí |  |  | ver |
| costo_unitario_estimado | numeric(18,2) | no |  |  | — |
| operacion_stock_id | uuid | no |  | → stock_operaciones | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| precio_unitario_lista | numeric(18,2) | no |  |  | ver |
| descuento_porcentaje | numeric(5,2) | sí | 0 |  | ver |
| descuento_motivo | text | no |  |  | ver |
| impuesto_porcentaje | numeric(5,2) | no |  |  | ver |
| pedido_linea | smallint | no |  |  | — |

Reglas:
- `CHECK ((cantidad > (0)::numeric))`
- `CHECK (((descuento_motivo IS NULL) OR (length(descuento_motivo) <= 200)))`
- `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje < (100)::numeric)))`
- `CHECK (((impuesto_porcentaje IS NULL) OR ((impuesto_porcentaje >= (0)::numeric) AND (impuesto_porcentaje <= (100)::numeric))))`
- `CHECK (((linea >= 1) AND (linea <= 500)))`
- `CHECK ((precio_unitario >= (0)::numeric))`
- `CHECK (((precio_unitario_lista IS NULL) OR (precio_unitario_lista >= (0)::numeric)))`
- `CHECK (((item_id IS NOT NULL) OR ((item_codigo = ''::text) AND (deposito_id IS NULL) AND (lote_codigo IS NULL) AND (operacion_stock_id IS NULL) AND (costo_unitario_estimado IS NULL) AND (lista_precio_id IS NULL))))`
- `CHECK ((total_linea >= (0)::numeric))`

Seguridad por filas: ventas_lineas_read (SELECT).

Automatismos: sale_lines_immutable → reject_stock_history_mutation.

## ventas_listas_items

Precio de cada producto en cada lista.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| lista_precio_id | uuid | sí |  | clave → ventas_listas_precios | ver |
| item_id | uuid | sí |  | clave → stock_items | ver |
| precio_neto | numeric(18,2) | sí |  |  | ver |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| actualizado_por | uuid | no |  |  | ver |

Reglas:
- `CHECK (((precio_neto >= (0)::numeric) AND (precio_neto < ('10000000000000000'::bigint)::numeric)))`

Seguridad por filas: ventas_listas_items_read (SELECT).

## ventas_listas_items_historial

Historial de cambios de precios.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  |  | — |
| lista_precio_id | uuid | sí |  | → ventas_listas_precios | — |
| item_id | uuid | sí |  | → stock_items | — |
| precio_neto_anterior | numeric(18,2) | no |  |  | — |
| precio_neto_nuevo | numeric(18,2) | no |  |  | — |
| metodo | text | no |  |  | — |
| metodo_valor | numeric(18,4) | no |  |  | — |
| costo_copia | numeric(18,2) | no |  |  | — |
| origen | text | sí |  |  | — |
| motivo | text | sí | ''::text |  | — |
| cambiado_por | uuid | sí |  |  | — |
| cambiado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK ((length(motivo) <= 200))`
- `CHECK ((origen = ANY (ARRAY['manual'::text, 'masivo'::text, 'recalculo'::text, 'importacion'::text, 'quitado'::text])))`

Automatismos: price_history_immutable → price_history_immutable.

## ventas_listas_items_metodo

Cómo se calculó cada precio.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| lista_precio_id | uuid | sí |  | clave | — |
| item_id | uuid | sí |  | clave → ventas_listas_items | — |
| metodo | text | sí |  |  | — |
| metodo_valor | numeric(18,4) | sí |  |  | — |
| costo_copia | numeric(18,2) | no |  |  | — |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK ((metodo = ANY (ARRAY['margen'::text, 'recargo'::text, 'fijo'::text])))`
- `CHECK ((metodo_valor >= (0)::numeric))`

## ventas_listas_precios

Listas de precios.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver |
| nombre | text | sí |  |  | ver |
| moneda | text | sí | 'ARS'::text |  | ver |
| lista_base_id | uuid | no |  | → ventas_listas_precios | ver |
| descuento_base_porcentaje | numeric(6,3) | sí | 0 |  | ver |
| redondeo | numeric(12,2) | sí | 0 |  | ver |
| vigente_desde | date | no |  |  | ver |
| vigente_hasta | date | no |  |  | ver |
| es_predeterminada | boolean | sí | false |  | ver |
| archivado | boolean | sí | false |  | ver |
| nota | text | sí | ''::text |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| creado_por | uuid | no |  |  | ver |

Reglas:
- `CHECK (((lista_base_id IS NULL) OR (lista_base_id <> id)))`
- `CHECK (((vigente_hasta IS NULL) OR (vigente_desde IS NULL) OR (vigente_hasta >= vigente_desde)))`
- `CHECK (((lista_base_id IS NOT NULL) OR (descuento_base_porcentaje = (0)::numeric)))`
- `CHECK (((descuento_base_porcentaje > ('-1000'::integer)::numeric) AND (descuento_base_porcentaje < (100)::numeric)))`
- `UNIQUE (empresa_id, id)`
- `CHECK ((moneda = ANY (ARRAY['ARS'::text, 'USD'::text])))`
- `CHECK (((length(btrim(nombre)) >= 1) AND (length(btrim(nombre)) <= 80)))`
- `CHECK ((length(nota) <= 300))`
- `CHECK ((redondeo >= (0)::numeric))`

Seguridad por filas: ventas_listas_precios_read (SELECT).

Automatismos: price_lists_guard → price_lists_guard.

## ventas_pedidos

Pedidos de clientes.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver |
| numero | bigint | sí |  |  | ver |
| solicitud_id | uuid | sí |  |  | ver |
| solicitud_datos | jsonb | sí |  |  | ver |
| estado | text | sí |  |  | ver |
| cliente_id | uuid | sí |  | → ventas_clientes | ver |
| cliente_nombre | text | sí |  |  | ver |
| cliente_identificacion_fiscal | text | sí | ''::text |  | ver |
| cliente_condicion_iva | text | no |  |  | ver |
| direccion_entrega | text | sí | ''::text |  | ver |
| vendedor_id | uuid | no |  | → users | ver |
| vendedor_nombre | text | sí | ''::text |  | ver |
| presupuesto_id | uuid | no |  | → ventas_presupuestos | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| marca | text | no |  |  | ver |
| plazo_dias | integer | sí |  |  | ver |
| anticipo_porcentaje | numeric(5,2) | sí |  |  | ver |
| fecha_entrega | date | no |  |  | ver |
| nota | text | sí | ''::text |  | ver |
| motivos_autorizacion | jsonb | sí | '[]'::jsonb |  | ver |
| total_neto | numeric(18,2) | sí |  |  | ver |
| total_impuesto | numeric(18,2) | sí |  |  | ver |
| total | numeric(18,2) | sí |  |  | ver |
| impuestos_detalle | jsonb | sí | '[]'::jsonb |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| autor_nombre | text | sí | ''::text |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| suma_iva | boolean | sí | false |  | ver |
| total_a_cobrar | numeric(18,2) | sí |  |  | ver |

Reglas:
- `CHECK ((total_a_cobrar = (total_neto + CASE WHEN suma_iva THEN total_impuesto ELSE (0)::numeric END)))`
- `CHECK (((anticipo_porcentaje >= (0)::numeric) AND (anticipo_porcentaje <= (100)::numeric)))`
- `CHECK ((length(direccion_entrega) <= 300))`
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, numero)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK ((estado = ANY (ARRAY['por_autorizar'::text, 'confirmado'::text, 'entregado'::text, 'cerrado'::text, 'rechazado'::text, 'cancelado'::text])))`
- `CHECK ((marca = ANY (ARRAY['con_factura'::text, 'presupuesto'::text])))`
- `CHECK ((length(nota) <= 1000))`
- `CHECK (((plazo_dias >= 0) AND (plazo_dias <= 730)))`
- `CHECK (((total = (total_neto + total_impuesto)) AND (total_neto >= (0)::numeric) AND (total_impuesto >= (0)::numeric)))`

Seguridad por filas: ventas_pedidos_read (SELECT).

Automatismos: ventas_pedidos_exigir_condicion → facturacion_exigir_condicion, ventas_pedidos_protegido → ventas_pedido_protegido.

## ventas_pedidos_estados

Historial de cada pedido y quién lo autorizó.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| pedido_id | uuid | sí |  | → ventas_pedidos | ver |
| estado_anterior | text | no |  |  | ver |
| estado_nuevo | text | sí |  |  | ver |
| autorizo | boolean | sí | false |  | ver |
| motivo | text | sí | ''::text |  | ver |
| cambiado_por | uuid | sí |  |  | ver |
| cambiado_por_nombre | text | sí | ''::text |  | ver |
| cambiado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |

Reglas:
- `CHECK ((length(motivo) <= 300))`

Seguridad por filas: ventas_pedidos_estados_read (SELECT).

Automatismos: ventas_pedidos_estados_protegido → ventas_pedido_protegido.

## ventas_pedidos_fabricaciones

Órdenes de fabricación creadas desde un pedido.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| orden_id | uuid | sí |  | clave → produccion_ordenes | ver |
| pedido_id | uuid | sí |  |  | ver |
| linea | smallint | sí |  | → ventas_pedidos_lineas | ver |
| solicitud_id | uuid | sí |  |  | ver |
| creado_por | uuid | sí |  |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |

Seguridad por filas: ventas_pedidos_fabricaciones_read (SELECT).

Automatismos: ventas_pedidos_fabricaciones_protegido → ventas_pedido_protegido.

## ventas_pedidos_lineas

Productos de cada pedido, con el precio guardado y lo apartado.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| pedido_id | uuid | sí |  | clave → ventas_pedidos | ver |
| linea | smallint | sí |  | clave | ver |
| item_id | uuid | no |  | → stock_items | ver |
| item_codigo | text | sí |  |  | ver |
| item_nombre | text | sí |  |  | ver |
| unidad_simbolo | text | sí |  |  | ver |
| cantidad | numeric(18,6) | sí |  |  | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| fuera_de_lista | boolean | sí | false |  | ver |
| precio_unitario_lista | numeric(18,2) | sí |  |  | ver |
| descuento_porcentaje | numeric(5,2) | sí | 0 |  | ver |
| descuento_motivo | text | no |  |  | ver |
| precio_unitario | numeric(18,2) | sí |  |  | ver |
| total_linea | numeric(18,2) | sí |  |  | ver |
| impuesto_porcentaje | numeric(5,2) | sí |  |  | ver |
| precio_habitual | numeric(18,2) | no |  |  | ver |
| requiere_autorizacion | boolean | sí | false |  | ver |
| cantidad_pendiente | numeric(18,6) | sí | 0 |  | ver |
| cantidad_reservada | numeric(18,6) | sí | 0 |  | ver |
| cantidad_entregada | numeric(18,6) | sí | 0 |  | ver |

Reglas:
- `CHECK ((cantidad > (0)::numeric))`
- `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje < (100)::numeric)))`
- `CHECK (((cantidad_entregada >= (0)::numeric) AND ((cantidad_pendiente + cantidad_entregada) <= cantidad)))`
- `CHECK (((impuesto_porcentaje >= (0)::numeric) AND (impuesto_porcentaje <= (100)::numeric)))`
- `UNIQUE (empresa_id, pedido_id, item_id)`
- `CHECK (((linea >= 1) AND (linea <= 200)))`
- `CHECK ((length(descuento_motivo) <= 200))`
- `CHECK (((precio_unitario > (0)::numeric) AND (precio_unitario_lista > (0)::numeric) AND (total_linea >= (0)::numeric)))`
- `CHECK (((cantidad_reservada >= (0)::numeric) AND (cantidad_reservada <= cantidad_pendiente) AND (cantidad_pendiente <= cantidad)))`
- `CHECK (((item_id IS NOT NULL) OR ((item_codigo = ''::text) AND (lista_precio_id IS NULL) AND (cantidad_reservada = (0)::numeric))))`

Seguridad por filas: ventas_pedidos_lineas_read (SELECT).

Automatismos: ventas_pedidos_lineas_protegido → ventas_pedido_protegido.

## ventas_precios_antiduplicado

Evita aplicar dos veces un cambio masivo de precios.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave → empresas | — |
| solicitud_id | uuid | sí |  | clave | — |
| lista_precio_id | uuid | sí |  |  | — |
| tipo | text | sí |  |  | — |
| resultado | jsonb | sí |  |  | — |
| creado_por | uuid | sí |  |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |

Reglas:
- `CHECK ((tipo = ANY (ARRAY['porcentaje'::text, 'recalculo'::text, 'importacion'::text])))`

## ventas_precios_config

Impuesto, márgenes y descuentos por defecto.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave → empresas | — |
| impuesto_porcentaje_predeterminado | numeric(5,2) | sí | 21 |  | — |
| margen_minimo_porcentaje | numeric(5,2) | sí | 0 |  | — |
| comision_porcentaje | numeric(5,2) | sí | 0 |  | — |
| estructura_porcentaje | numeric(5,2) | sí | 0 |  | — |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| actualizado_por | uuid | no |  |  | — |
| descuento_maximo_porcentaje | numeric(5,2) | sí | 0 |  | — |
| permite_fuera_de_lista | boolean | sí | true |  | — |
| reserva_stock | boolean | sí | true |  | — |
| plazo_dias_habitual | integer | sí | 0 |  | — |
| anticipo_habitual_porcentaje | numeric(5,2) | sí | 0 |  | — |
| marca_requiere_autorizacion | boolean | sí | false |  | — |
| iva_sin_marca | boolean | sí | false |  | — |
| comisiones_activas | boolean | sí | false |  | — |
| comisiones_momento | text | sí | 'cobrado'::text |  | — |
| comisiones_en_presupuesto | boolean | sí | true |  | — |
| comisiones_dia_pago | integer | no |  |  | — |

Reglas:
- `CHECK (((anticipo_habitual_porcentaje >= (0)::numeric) AND (anticipo_habitual_porcentaje <= (100)::numeric)))`
- `CHECK (((comision_porcentaje >= (0)::numeric) AND (comision_porcentaje <= (100)::numeric)))`
- `CHECK (((comisiones_momento = ANY (ARRAY['cobrado'::text, 'vendido'::text])) AND ((comisiones_dia_pago >= 1) AND (comisiones_dia_pago <= 28))))`
- `CHECK (((descuento_maximo_porcentaje >= (0)::numeric) AND (descuento_maximo_porcentaje < (100)::numeric)))`
- `CHECK (((estructura_porcentaje >= (0)::numeric) AND (estructura_porcentaje <= (100)::numeric)))`
- `CHECK (((impuesto_porcentaje_predeterminado >= (0)::numeric) AND (impuesto_porcentaje_predeterminado <= (100)::numeric)))`
- `CHECK (((margen_minimo_porcentaje >= (0)::numeric) AND (margen_minimo_porcentaje < (100)::numeric)))`
- `CHECK (((plazo_dias_habitual >= 0) AND (plazo_dias_habitual <= 730)))`

## ventas_presupuestos

Cotizaciones.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver |
| numero | bigint | sí |  |  | ver |
| solicitud_id | uuid | sí |  |  | — |
| solicitud_datos | jsonb | sí |  |  | — |
| cliente_id | uuid | no |  | → ventas_clientes | ver |
| cliente_nombre | text | sí |  |  | ver |
| cliente_identificacion_fiscal | text | sí | ''::text |  | ver |
| cliente_email | text | sí | ''::text |  | ver |
| cliente_telefono | text | sí | ''::text |  | ver |
| cliente_direccion | text | sí | ''::text |  | ver |
| estado | text | sí | 'abierto'::text |  | ver |
| vigente_hasta | date | sí |  |  | ver |
| nota | text | sí | ''::text |  | ver |
| mostrar_impuesto | boolean | sí | true |  | ver |
| total_neto | numeric(18,2) | sí |  |  | ver |
| total_impuesto | numeric(18,2) | sí |  |  | ver |
| total_bruto | numeric(18,2) | sí |  |  | ver |
| impuestos_detalle | jsonb | sí | '[]'::jsonb |  | ver |
| creado_por | uuid | sí |  |  | — |
| creado_por_nombre | text | sí | ''::text |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| estado_cambiado_en | timestamp with time zone | no |  |  | ver |
| estado_cambiado_por | uuid | no |  |  | — |
| impuesto_incluido | boolean | sí | false |  | ver |

Reglas:
- `CHECK ((total_bruto = (total_neto + total_impuesto)))`
- `CHECK ((length(cliente_direccion) <= 240))`
- `CHECK ((length(cliente_email) <= 160))`
- `CHECK ((length(cliente_identificacion_fiscal) <= 30))`
- `CHECK (((length(btrim(cliente_nombre)) >= 1) AND (length(btrim(cliente_nombre)) <= 160)))`
- `CHECK ((length(cliente_telefono) <= 40))`
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, numero)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK ((estado = ANY (ARRAY['abierto'::text, 'aceptado'::text, 'rechazado'::text, 'cancelado'::text])))`
- `CHECK ((length(nota) <= 1000))`
- `CHECK ((NOT (mostrar_impuesto AND impuesto_incluido)))`
- `CHECK ((total_bruto >= (0)::numeric))`
- `CHECK ((total_impuesto >= (0)::numeric))`
- `CHECK (((total_neto >= (0)::numeric) AND (total_neto < ('10000000000000000'::bigint)::numeric)))`

Seguridad por filas: ventas_presupuestos_read (SELECT).

Automatismos: quotes_guard → quotes_guard.

## ventas_presupuestos_estados

Historial de estados de cada presupuesto.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| presupuesto_id | uuid | sí |  | → ventas_presupuestos | ver |
| estado_anterior | text | no |  |  | ver |
| estado_nuevo | text | sí |  |  | ver |
| cambiado_por | uuid | sí |  |  | ver |
| cambiado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |

Seguridad por filas: ventas_presupuestos_estados_read (SELECT).

Automatismos: quote_status_events_immutable → quote_lines_immutable.

## ventas_presupuestos_lineas

Productos de cada presupuesto.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | ver |
| presupuesto_id | uuid | sí |  | clave → ventas_presupuestos | ver |
| linea | smallint | sí |  | clave | ver |
| item_id | uuid | no |  | → stock_items | ver |
| item_codigo | text | sí |  |  | ver |
| item_nombre | text | sí |  |  | ver |
| unidad_simbolo | text | sí |  |  | ver |
| cantidad | numeric(18,6) | sí |  |  | ver |
| lista_precio_id | uuid | no |  | → ventas_listas_precios | ver |
| precio_unitario_lista | numeric(18,2) | sí |  |  | ver |
| descuento_porcentaje | numeric(5,2) | sí | 0 |  | ver |
| descuento_motivo | text | no |  |  | ver |
| precio_unitario | numeric(18,2) | sí |  |  | ver |
| total_linea | numeric(18,2) | sí |  |  | ver |
| impuesto_porcentaje | numeric(5,2) | sí |  |  | ver |

Reglas:
- `CHECK ((cantidad > (0)::numeric))`
- `CHECK (((descuento_motivo IS NULL) OR (length(descuento_motivo) <= 200)))`
- `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje < (100)::numeric)))`
- `UNIQUE (empresa_id, presupuesto_id, item_id)`
- `CHECK (((impuesto_porcentaje >= (0)::numeric) AND (impuesto_porcentaje <= (100)::numeric)))`
- `CHECK (((linea >= 1) AND (linea <= 200)))`
- `CHECK ((precio_unitario >= (0)::numeric))`
- `CHECK ((precio_unitario_lista >= (0)::numeric))`
- `CHECK (((item_id IS NOT NULL) OR ((item_codigo = ''::text) AND (lista_precio_id IS NULL))))`
- `CHECK ((total_linea >= (0)::numeric))`

Seguridad por filas: ventas_presupuestos_lineas_read (SELECT).

Automatismos: quote_lines_immutable → quote_lines_immutable.

## ventas_recibos

Recibos: lo que pagó un cliente de una vez, con uno o varios medios.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  | → empresas | ver |
| numero | bigint | sí |  |  | ver |
| solicitud_id | uuid | sí |  |  | — |
| solicitud_datos | jsonb | sí |  |  | — |
| cliente_id | uuid | sí |  | → ventas_clientes | ver |
| cliente_nombre | text | sí |  |  | ver |
| cliente_identificacion_fiscal | text | sí | ''::text |  | ver |
| pedido_id | uuid | no |  | → ventas_pedidos | ver |
| fecha | date | sí |  |  | ver |
| importe | numeric(18,2) | sí |  |  | ver |
| nota | text | sí | ''::text |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| autor_nombre | text | sí | ''::text |  | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| anulado_en | timestamp with time zone | no |  |  | ver |
| anulado_por | uuid | no |  | → users | ver |
| anulado_por_nombre | text | no |  |  | ver |
| motivo_anulacion | text | no |  |  | ver |

Reglas:
- `CHECK (((num_nonnulls(anulado_en, anulado_por, motivo_anulacion) = ANY (ARRAY[0, 3])) AND ((length(btrim(motivo_anulacion)) >= 5) AND (length(btrim(motivo_anulacion)) <= 300))))`
- `UNIQUE (empresa_id, id)`
- `CHECK ((importe > (0)::numeric))`
- `CHECK ((length(nota) <= 500))`
- `UNIQUE (empresa_id, numero)`
- `UNIQUE (empresa_id, solicitud_id)`

Seguridad por filas: ventas_recibos_read (SELECT).

Automatismos: ventas_recibos_protegido → ventas_recibo_protegido.

## ventas_reintegros

Dinero devuelto a clientes.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | ver |
| empresa_id | uuid | sí |  |  | ver |
| venta_id | uuid | no |  | → ventas | ver |
| solicitud_id | uuid | sí |  |  | ver |
| cuenta_id | uuid | no |  | → finanzas_cuentas | ver |
| movimiento_finanzas_id | uuid | no |  | → finanzas_movimientos | ver |
| importe | numeric(18,2) | sí |  |  | ver |
| motivo | text | sí |  |  | ver |
| autor_id | uuid | sí |  | → users | ver |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | ver |
| cliente_id | uuid | sí |  | → ventas_clientes | ver |
| medio_pago | text | no |  |  | ver |

Reglas:
- `CHECK (((cuenta_id IS NULL) = (movimiento_finanzas_id IS NULL)))`
- `UNIQUE (empresa_id, id)`
- `UNIQUE (empresa_id, movimiento_finanzas_id)`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK ((importe > (0)::numeric))`
- `CHECK ((medio_pago = ANY (ARRAY['efectivo'::text, 'transferencia'::text, 'otro'::text])))`
- `CHECK (((length(btrim(motivo)) >= 5) AND (length(btrim(motivo)) <= 240)))`

Seguridad por filas: ventas_reintegros_read (SELECT).

Automatismos: sale_refunds_immutable → reject_stock_history_mutation.

## ventas_vendedores

Personas que cobran comisión: si venden, si son gerentes y sobre qué.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave → empresas | — |
| usuario_id | uuid | sí |  | clave → users | — |
| vende | boolean | sí | false |  | — |
| gerente | boolean | sí | false |  | — |
| alcance | text | sí | 'equipo'::text |  | — |
| incluye_propias | boolean | sí | false |  | — |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| actualizado_por | uuid | sí |  |  | — |

Reglas:
- `CHECK ((alcance = ANY (ARRAY['equipo'::text, 'empresa'::text])))`

## ventas_vendedores_equipos

Qué vendedores tiene a cargo cada gerente.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| gerente_id | uuid | sí |  | clave → ventas_vendedores | — |
| vendedor_id | uuid | sí |  | clave → users | — |

Reglas:
- `CHECK ((gerente_id <> vendedor_id))`
