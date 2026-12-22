# Plan maestro: Compras al 100 %

- **Estado:** esperando visto bueno del dueño (faltan las 6 decisiones de la sección 4). La primera parte ya está hecha: recibir órdenes largas y recibir con el rol de compras (cambio 018, H-C01 y H-C02).
- **Análisis:** Opus, 30/11/2026, leyendo el código. Reordenado por sesiones el 22/12/2026. Las pantallas se rediseñaron después: los números de línea de `src` pueden no coincidir.
- **Versión prevista:** la siguiente a la 1.4.0.

## 1. En simple
Hoy se puede pedir, comprar, recibir y pagar. Falta que cada persona vea solo los importes que le corresponden, que se pueda corregir una recepción o un pago mal cargado sin hacer cuentas a mano, y que los papeles salgan con el logo.

## 2. Cómo está hoy
[V] verificado leyendo código; [H] hipótesis.

### Problemas encontrados
- **P2-1 [V]** Precios de compra visibles sin costos: políticas de `compras_ordenes_lineas` y `compras_recepciones_lineas` (`sql/03:147-154`), `supplier_purchase_statistics` (`02b:3446`) y PDF. «Solo consulta» (`roleTemplates.js:11`) ve precios, pagos y tesorería.
- **P2-2 [V]** Compras no puede usar Cuentas: `supplier_account` y `supplier_payable_orders` piden `finanzas` ver (`02b:3309`, `3422`; políticas `03:206-209`).
- **P2-3 [V]** Sin logo en `orderPdf.js` y `supplierPaymentPdf.js`; `empresa_logo_documentos` (012) no contempla `compras_cuentas` + `finanzas` ver.
- **P2-4 [V]** Una recepción mal cargada no se puede anular (`03:37-38`); la deuda del proveedor queda inflada (`02b:3316`).
- **P2-5 [V]** Un pago confirmado no se anula (`02a:2439-2453` solo borradores).
- **P2-6 [V]** `cancel_purchase_order` (`02a:2397-2416`) ignora pagos y borradores; un anticipo queda como saldo a favor sin explicación.
- **P2-7 [V]** El saldo al crear borradores no resta otros borradores (`02a:3414-3418`): quedan trabados. No hay sobrepago (`02b:1888-1890`).
- **P3-1 [H]** Pago y cancelación a la vez (`02b:1883-1886` sin bloqueo).
- **P3-2 [V]** Redondeo por recepción deja centavos impagables (0,05 en dos mitades = 0,06).
- **P3-3 [V]** Precios con 2 decimales (`02a:3035`).
- **P3-4 [V/H]** `listPurchaseOrdersPage` (`purchases.js:252-258`) trae hasta 5000 líneas; Tesorería solo ofrece 50 órdenes con líneas (`purchases.js:89-103`).
- **P3-5 [V]** Cancelar una orden deja el pedido interno «ordenado».
- **P3-6 [V]** `compras_proveedores_items` se escribe directo con `compras_proveedores` editar, sin costos (`03:197-205`, `602-618`); cambia el costo de referencia.
- **P3-7 [V]** Faltan pruebas de pagos, recepciones largas, concurrencia y roles.

### Ya está bien
Reintentos sin duplicar (órdenes, pedidos, recepciones, pagos); recepciones simultáneas ordenadas por bloqueo; no se paga de más ni órdenes canceladas; aislamiento por empresa y módulo; cotizaciones exigen costos; historial sin borrados; pantallas con paginación, búsqueda y Sonner.

## 3. Alcance
- **Entra:** permisos de importes, pagos y cancelaciones, anulaciones, logo, exportar y textos.
- **No entra:** Ventas y facturación; baja de empresa; que la recepción actualice costos; doble control de pagos; devoluciones con nota de crédito; varias monedas; Realtime; cabeceras y segundo factor.

## 4. Decisiones del dueño
| # | Pregunta en simple | Qué recomiendo | Respuesta |
|---|---|---|---|
| 1 | ¿Quién puede recibir mercadería? | Quien puede crear órdenes de compra. **Ya se aplicó así en el 018**; confirmarlo | |
| 2 | ¿Compras puede ver lo que se debe a cada proveedor? | Sí. Para pagar hace falta Finanzas | |
| 3 | ¿Se puede pagar antes de recibir? | Sí, y mostrarlo como «anticipo» | |
| 4 | ¿Se puede editar una orden ya emitida? | No: cancelar lo pendiente y duplicarla | |
| 5 | ¿El rol «Solo consulta» ve precios y dinero? | No | |
| 6 | ¿Hacen falta precios con más de 2 decimales? | Por ahora no; comprar por unidad mayor | |

## 5. Principios aplicados a este plan
- **Buenas prácticas:** redefinir cada función copiando su última versión (buscar en `cambios/` y si no en `sql/`); crear `pruebas/compras.mjs` y sumarla a `base:probar`; nombres nuevos en español. No tocar Ventas.
- **Seguridad en Supabase:** los importes se ocultan en el servidor, no solo en pantalla; función nueva con `grant execute ... to authenticated`; otra empresa y módulo apagado, todo bloqueado; nada se borra: se anula con motivo y autor. Revisión crítica con Opus en cada cambio de base.
- **Diseño:** piezas y guía visual vigentes; confirmación antes de anular; listas de 200+ filas.
- **Base:** próximo número libre **019** (014 reservado a la baja de empresa; 015 sin usar). Los números son previstos: si otro plan usa uno antes, correrlos.

## 6. Sesiones y progreso
| # | Sesión | Modelo | Estado |
|---|---|---|---|
| 0 | Recibir órdenes largas y con el rol de compras (018) | Sonnet | Cerrada el 22/12/2026; falta publicar |
| 1 | Precios y cuentas según el rol | Opus | Pendiente |
| 2 | Pagos y cancelaciones | Opus | Pendiente |
| 3 | Logo en la orden de compra y en la de pago | Sonnet | Pendiente |
| 4 | Anular una recepción mal cargada | Opus | Pendiente |
| 5 | Anular un pago y corregir centavos | Opus | Pendiente |
| 6 | Comodidades y textos | Sonnet | Pendiente |
| 7 | Revisión final y publicación | Opus | Pendiente |

En orden, de a una. Las sesiones 1 a 5 cambian la base (la 3, solo un permiso, con revisión crítica de Opus): Claude prepara el archivo y el dueño lo aplica.

## 7. Detalle y mensaje de cada sesión
### Sesión 1: Precios y cuentas según el rol (Opus)
- **Qué se hace:** **Precios y cuentas por permiso (P2-1, P2-2, parte de P3-4)** — 019 `compras_precios_por_permiso`. Quitar lectura de `precio_unitario` (grants por columna); funciones `compras_ordenes_pagina(p_empresa,p_pagina,p_busqueda,p_estado)` y `compras_orden_lineas(p_empresa,p_orden)` con importes nulos sin `costos_materiales`; estadística igual; `supplier_account` y `supplier_payable_orders` aceptan `compras_cuentas` ver (decisión 2). Buscar todo uso de `precio_unitario`/`unit_price` antes de revocar. Front: `purchases.js`, órdenes, resumen, PDF («sin precios») y Tesorería con búsqueda; líneas al desplegar. Plantillas: «Solo consulta» sin `compras_cuentas`, `finanzas`, `compras_resumen`. Pruebas: select directo rechazado, nulos, vendedor y operario 42501.
- **Queda cerrada si:** cada rol ve solo los importes que le corresponden, también pidiendo los datos directo al servidor.

```
Sesión 1 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 2: Pagos y cancelaciones (Opus)
- **Qué se hace:** **Pagos y cancelaciones (P2-6, P2-7, P3-1, P3-5)** — 020 `compras_pagos_integridad`. El saldo resta borradores; bloqueo `for share` de la orden en `post_treasury_entry`; cancelar rechaza con borradores, informa saldo a favor (cambia retorno: drop/create y grants) y devuelve el pedido a «pendiente» con nota. Confirmación con aviso.
- **Queda cerrada si:** cancelar con pagos o borradores avisa y no deja saldos trabados; dos personas a la vez no pagan de más.

```
Sesión 2 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 3: Logo en la orden de compra y en la de pago (Sonnet)
- **Qué se hace:** **Logo en los dos PDF (P2-3)** — 021 `empresas_logo_documentos_compras`. Ampliar permiso; `logoDocumentos` + `dibujarLogo` como `deliveryNotePdf.js:17`; sin logo, nombre de la empresa. Probar 200 líneas.
- **Queda cerrada si:** los dos PDF salen con logo, con y sin logo cargado, y con 200 líneas.

```
Sesión 3 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 4: Anular una recepción mal cargada (Opus)
- **Qué se hace:** **Anular recepción (P2-4)** — 022 `compras_anular_recepcion`: tabla inmutable `compras_recepciones_anulaciones`; función `anular_recepcion_compra(p_empresa,p_recepcion,p_motivo,p_solicitud)` que bloquea la orden, egresa del mismo depósito y lote (rechaza si se usó o está reservado), descuenta lo recibido y recalcula estado; crédito en la cuenta; botón con confirmación.
- **Queda cerrada si:** el stock y la deuda vuelven atrás, y se rechaza si la mercadería ya se usó.

```
Sesión 4 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 5: Anular un pago y corregir centavos (Opus)
- **Qué se hace:** **Anular pago y centavos (P2-5, P3-2)** — 023 `compras_anular_pago`: tipo `anulacion_pago_proveedor` restado en `post_treasury_entry`, `create_supplier_payment_order`, `supplier_payable_orders`, `supplier_account`, `treasury_balances` (`02b:3563`) y `treasury_activity`; estado `anulado`; deuda por recepción = redondeo acumulado menos anterior.
- **Queda cerrada si:** caja, cuenta del proveedor y orden quedan iguales que antes del pago.

```
Sesión 5 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 6: Comodidades y textos (Sonnet)
- **Qué se hace:** **Cierre** — obligatorio: escritura de cotizaciones solo por funciones (P3-6), «Duplicar orden», exportar cuenta y órdenes de pago a Excel. Opcional: importar cotizaciones desde Excel, eliminar/desactivar proveedores, exportar órdenes.
- **Textos:** **Textos** — 5 pantallas a 375, 768, 1280 px con 220 filas: plurales, unidades, «MATERIAL» del PDF por un término general, estados vacíos y errores de permiso traducidos.
- **Queda cerrada si:** duplicar una orden y exportar a Excel funcionan; las cinco pantallas pasan la guía visual con 220 filas.

```
Sesión 6 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 7: Revisión final y publicación (Opus)
- **Qué se hace:** Recorrer la matriz de pruebas con cada rol, revisar seguridad de los cambios 019 a 023 y preparar la versión.
- **Queda cerrada si:** la matriz completa está probada y anotada.

```
Sesión 7 del plan docs/ai/planes/compras.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Matriz de pruebas (sesión 7)
| Acción | Administrador | Compras | Vendedor | Operario |
|---|---|---|---|---|
| Resumen y órdenes con importes | Sí | Sí | No | No |
| Pedidos: crear y cancelar propios | Sí | Sí | No | Sí, sin precios |
| Pedidos: rechazar y convertir | Sí | Sí | No | No |
| Crear orden y PDF con logo | Sí | Sí | No | No |
| Recibir 200 líneas con lotes | Sí | Sí, sin ajustes manuales | No | No |
| Cancelar pendiente / proveedores y cotizaciones | Sí | Sí | No | No |
| Cuentas: estadística y cuenta corriente | Sí | Sí | No | No |
| Pagar, anular, PDF de pago | Sí | Solo con Finanzas | No | No |
| API directa (precios, recibir, stock) | Sí | Solo recibir | Rechazado | Rechazado |
Además: «Solo consulta» sin importes; otra empresa y módulo apagado, todo bloqueado en servidor.

## 8. Riesgos y cómo volver atrás
| Riesgo | Cómo se controla |
|---|---|
| Ocultar un precio que una pantalla necesita | Buscar todos los usos antes de quitar el permiso y publicar pantallas y base juntas |
| Anular algo ya usado o pagado | El servidor lo rechaza y explica por qué |
| Un cambio de base falla | Va en un bloque: si falla no queda a medias. Cada uno tiene su «deshacer» |

## 9. Resultado
- 22/12/2026, sesión 0: detalle en `HALLAZGOS.md` (H-C01 y H-C02).
