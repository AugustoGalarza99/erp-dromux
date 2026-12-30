# Facturación

_Generado por `documentar.mjs`; no editar a mano._

## facturacion_comprobantes

Facturas y notas de crédito o débito. No se modifican ni se borran: solo avanzan de estado.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  | → empresas | — |
| entorno | text | sí |  |  | — |
| clase | text | sí |  |  | — |
| letra | text | sí |  |  | — |
| codigo_arca | smallint | sí |  |  | — |
| punto_venta_id | uuid | sí |  | → facturacion_puntos_venta | — |
| punto_venta | integer | sí |  |  | — |
| numero | bigint | no |  |  | — |
| fecha | date | sí |  |  | — |
| estado | text | sí | 'pendiente'::text |  | — |
| cliente_id | uuid | sí |  | → ventas_clientes | — |
| pedido_id | uuid | no |  | → ventas_pedidos | — |
| venta_id | uuid | no |  | → ventas | — |
| vendedor_id | uuid | sí |  | → users | — |
| asociado_id | uuid | no |  | → facturacion_comprobantes | — |
| modo | text | sí |  |  | — |
| motivo | text | sí | ''::text |  | — |
| emisor | jsonb | sí |  |  | — |
| receptor | jsonb | sí |  |  | — |
| neto_gravado | numeric(18,2) | sí |  |  | — |
| exento | numeric(18,2) | sí |  |  | — |
| no_gravado | numeric(18,2) | sí |  |  | — |
| total_impuesto | numeric(18,2) | sí |  |  | — |
| total | numeric(18,2) | sí |  |  | — |
| impuestos_detalle | jsonb | sí |  |  | — |
| suma_a_cuenta | numeric(18,2) | sí | 0 |  | — |
| cargo_id | uuid | no |  | → ventas | — |
| aviso_cuenta | text | no |  |  | — |
| cae | text | no |  |  | — |
| cae_vence | date | no |  |  | — |
| respuesta | jsonb | no |  |  | — |
| solicitud_id | uuid | sí |  |  | — |
| solicitud_datos | jsonb | sí |  |  | — |
| autor_id | uuid | sí |  | → users | — |
| autor_nombre | text | sí | ''::text |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| enviado_en | timestamp with time zone | no |  |  | — |
| resuelto_en | timestamp with time zone | no |  |  | — |
| descartado_por | uuid | no |  |  | — |
| intento_en | timestamp with time zone | no |  |  | — |
| intento_previo_en | timestamp with time zone | no |  |  | — |

Reglas:
- `CHECK ((((estado = 'autorizado'::text) = (cae IS NOT NULL)) AND ((cae IS NULL) = (cae_vence IS NULL)) AND (cae ~ '^[0-9]{14}$'::text)))`
- `UNIQUE (empresa_id, id)`
- `CHECK ((entorno = ANY (ARRAY['prueba'::text, 'real'::text])))`
- `CHECK ((estado = ANY (ARRAY['pendiente'::text, 'enviado'::text, 'autorizado'::text, 'rechazado'::text, 'descartado'::text])))`
- `CHECK (((neto_gravado >= (0)::numeric) AND (exento >= (0)::numeric) AND (no_gravado >= (0)::numeric) AND (total_impuesto >= (0)::numeric) AND (total > (0)::numeric) AND (total = (((neto_gravado + exento) + no_gravado) + total_impuesto)) AND (jsonb_typeof(impuestos_detalle) = 'array'::text)))`
- `CHECK (((modo = ANY (ARRAY['cantidades'::text, 'importe'::text])) AND ((modo = 'cantidades'::text) OR (clase <> 'factura'::text)) AND ((modo = 'importe'::text) OR (clase <> 'nota_debito'::text))))`
- `CHECK (((length(motivo) <= 300) AND ((clase = 'factura'::text) OR (length(btrim(motivo)) >= 5))))`
- `CHECK ((((numero >= 1) AND (numero <= 99999999)) AND ((estado = ANY (ARRAY['enviado'::text, 'autorizado'::text])) <= (numero IS NOT NULL))))`
- `CHECK (((num_nonnulls(pedido_id, venta_id) = 1) AND ((clase = 'factura'::text) = (asociado_id IS NULL))))`
- `CHECK (((letra <> 'C'::text) OR ((total_impuesto = (0)::numeric) AND (exento = (0)::numeric) AND (no_gravado = (0)::numeric))))`
- `UNIQUE (empresa_id, solicitud_id)`
- `CHECK (((((((((((clase = 'factura'::text) AND (letra = 'A'::text) AND (codigo_arca = 1)) OR ((clase = 'nota_debito'::text) AND (letra = 'A'::text) AND (codigo_arca = 2))) OR ((clase = 'nota_credito'::text) AND (letra = 'A'::text) AND (codigo_arca = 3))) OR ((clase = 'factura'::text) AND (letra = 'B'::text) AND (codigo_arca = 6))) OR ((clase = 'nota_debito'::text) AND (letra = 'B'::text) AND (codigo_arca = 7))) OR ((clase = 'nota_credito'::text) AND (letra = 'B'::text) AND (codigo_arca = 8))) OR ((clase = 'factura'::text) AND (letra = 'C'::text) AND (codigo_arca = 11))) OR ((clase = 'nota_debito'::text) AND (letra = 'C'::text) AND (codigo_arca = 12))) OR ((clase = 'nota_credito'::text) AND (letra = 'C'::text) AND (codigo_arca = 13))))`

Automatismos: facturacion_comprobantes_protegido → facturacion_comprobante_protegido.

## facturacion_comprobantes_lineas

Productos o conceptos de cada comprobante.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave | — |
| comprobante_id | uuid | sí |  | clave → facturacion_comprobantes | — |
| linea | smallint | sí |  | clave | — |
| origen_linea | smallint | no |  |  | — |
| item_id | uuid | no |  | → stock_items | — |
| item_codigo | text | sí | ''::text |  | — |
| descripcion | text | sí |  |  | — |
| unidad_simbolo | text | sí | ''::text |  | — |
| cantidad | numeric(18,6) | no |  |  | — |
| precio_unitario | numeric(18,2) | no |  |  | — |
| importe | numeric(18,2) | sí |  |  | — |
| impuesto_porcentaje | numeric(5,2) | sí |  |  | — |

Reglas:
- `CHECK (((importe >= (0)::numeric) AND (cantidad > (0)::numeric) AND ((length(descripcion) >= 1) AND (length(descripcion) <= 300)) AND ((origen_linea IS NULL) = (cantidad IS NULL)) AND ((impuesto_porcentaje >= (0)::numeric) AND (impuesto_porcentaje <= (100)::numeric))))`
- `CHECK (((linea >= 1) AND (linea <= 500)))`

Automatismos: facturacion_comprobantes_lineas_protegido → facturacion_comprobante_protegido.

## facturacion_config

Datos fiscales de cada empresa: condición de IVA, cuándo factura y si está en prueba o en real.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| empresa_id | uuid | sí |  | clave → empresas | — |
| condicion_iva | text | no |  |  | — |
| ingresos_brutos | text | sí | ''::text |  | — |
| inicio_actividades | date | no |  |  | — |
| momento | text | sí | 'al_entregar'::text |  | — |
| iva_cero | text | sí | 'exento'::text |  | — |
| entorno | text | sí | 'prueba'::text |  | — |
| actualizado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| actualizado_por | uuid | no |  |  | — |

Reglas:
- `CHECK ((iva_cero = ANY (ARRAY['exento'::text, 'no_gravado'::text, 'gravado'::text])))`
- `CHECK ((condicion_iva = ANY (ARRAY['responsable_inscripto'::text, 'monotributista'::text, 'exento'::text])))`
- `CHECK ((entorno = ANY (ARRAY['prueba'::text, 'real'::text])))`
- `CHECK ((length(ingresos_brutos) <= 40))`
- `CHECK ((momento = ANY (ARRAY['al_vender'::text, 'al_entregar'::text, 'al_cobrar'::text, 'fin_de_mes'::text])))`

## facturacion_puntos_venta

Puntos de venta habilitados en ARCA para facturar.

| Columna | Tipo | Obligatoria | Por defecto | Relación | La aplicación puede |
|---|---|---|---|---|---|
| id | uuid | sí | gen_random_uuid() | clave | — |
| empresa_id | uuid | sí |  | → empresas | — |
| numero | integer | sí |  |  | — |
| nombre | text | sí |  |  | — |
| predeterminado | boolean | sí | false |  | — |
| activo | boolean | sí | true |  | — |
| creado_en | timestamp with time zone | sí | clock_timestamp() |  | — |
| creado_por | uuid | sí |  |  | — |

Reglas:
- `UNIQUE (empresa_id, id)`
- `CHECK (((length(btrim(nombre)) >= 2) AND (length(btrim(nombre)) <= 80)))`
- `CHECK (((numero >= 1) AND (numero <= 99998)))`
- `UNIQUE (empresa_id, numero)`
- `CHECK ((activo OR (NOT predeterminado)))`
