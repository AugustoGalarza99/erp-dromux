# Plan «Compras al 100%» — PENDIENTE DE VISTO BUENO (30/11/2026)

Análisis con Opus, solo lectura de `src/modulos/compras/`, `sql/02a–03`, cambios 001–012, registro y pruebas. Nada ejecutado. [V] verificado leyendo código; [H] hipótesis. P1-1 y P1-2 confirmados además por la sesión principal. Ejecuta Sonnet, un lote por vez.

## Hallazgos
- **P1-1 [V]** No se reciben las líneas 100–200: `sql/02b_funciones.sql:2259` acepta `'^[1-9][0-9]?$'` (cambio 004 subió las órdenes a 200). Con 150 ítems, «Marcar todo» falla entero. Las pruebas solo reciben la línea 1.
- **P1-2 [V]** «Encargado de compras» no puede recibir: `receive_purchase_order` exige `stock` crear (`02b:2215`) y `post_stock_operation` igual (`cambios/003:36-45`); `stock` exige «crear» en todas las pantallas de Stock (`02a:1733-1744`); la plantilla solo da `stock_saldos`. Front: `PurchaseOrdersPage.jsx:497`, `ReceiveOrderPanel.jsx:101` y `228`.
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

## Ya está bien
Reintentos sin duplicar (órdenes, pedidos, recepciones, pagos); recepciones simultáneas ordenadas por bloqueo; no se paga de más ni órdenes canceladas; aislamiento por empresa y módulo; cotizaciones exigen costos; historial sin borrados; pantallas con paginación, búsqueda y Sonner.

## Reglas para todos los lotes
- Siguiente número libre en `cambios/`: **015** (el 014 queda reservado a la baja de empresa, en pausa), con `deshacer/`, `comprobaciones/` y pruebas. Los SQL los aplica el propietario.
- Redefinir copiando la **última** versión (buscar en `cambios/`, si no en `sql/`). Funciones nuevas: `grant execute ... to authenticated`. Nombres nuevos en español.
- Crear `pruebas/compras.mjs` (estilo `etapas.mjs`) y sumarlo a `base:probar`. Al cerrar: `base:probar`, `base:frontend`, registro, huellas, bitácora, `ESTADO.md`. Revisión crítica Opus de cada cambio de base.
- No cambiar la estética. No tocar Ventas.

## Lotes (por riesgo)
1. **Recibir órdenes largas y por Compras (P1-1, P1-2)** — 015 `compras_recepcion_ordenes_largas`. Línea válida `'^([1-9][0-9]?|1[0-9]{2}|200)$'`; permiso `compras_ordenes` crear (decisión 1) y módulo de stock activo; `receive_purchase_order` marca `set_config('dromux.compras_recepcion', p_order, true)` y `private.can_post_stock` lo acepta solo para una orden abierta o parcial de la empresa (en la revisión crítica evaluar como alternativa una función interna sin esa marca). Front: pedir `compras_ordenes` crear y `stock_saldos` ver. Pruebas: 200 líneas en una y en dos partes (1–120, 121–200) con saldos exactos; Compras recibe pero no hace ingreso manual (42501); operario falla; dos recepciones por el total: gana una.
2. **Precios y cuentas por permiso (P2-1, P2-2, parte de P3-4)** — 016 `compras_precios_por_permiso`. Quitar lectura de `precio_unitario` (grants por columna); funciones `compras_ordenes_pagina(p_empresa,p_pagina,p_busqueda,p_estado)` y `compras_orden_lineas(p_empresa,p_orden)` con importes nulos sin `costos_materiales`; estadística igual; `supplier_account` y `supplier_payable_orders` aceptan `compras_cuentas` ver (decisión 2). Buscar todo uso de `precio_unitario`/`unit_price` antes de revocar. Front: `purchases.js`, órdenes, resumen, PDF («sin precios») y Tesorería con búsqueda; líneas al desplegar. Plantillas: «Solo consulta» sin `compras_cuentas`, `finanzas`, `compras_resumen`. Pruebas: select directo rechazado, nulos, vendedor y operario 42501.
3. **Pagos y cancelaciones (P2-6, P2-7, P3-1, P3-5)** — 017 `compras_pagos_integridad`. El saldo resta borradores; bloqueo `for share` de la orden en `post_treasury_entry`; cancelar rechaza con borradores, informa saldo a favor (cambia retorno: drop/create y grants) y devuelve el pedido a «pendiente» con nota. Confirmación con aviso.
4. **Logo en los dos PDF (P2-3)** — 018 `empresas_logo_documentos_compras`. Ampliar permiso; `logoDocumentos` + `dibujarLogo` como `deliveryNotePdf.js:17`; sin logo, nombre de la empresa. Probar 200 líneas.
5. **Anular recepción (P2-4)** — 019 `compras_anular_recepcion`: tabla inmutable `compras_recepciones_anulaciones`; función `anular_recepcion_compra(p_empresa,p_recepcion,p_motivo,p_solicitud)` que bloquea la orden, egresa del mismo depósito y lote (rechaza si se usó o está reservado), descuenta lo recibido y recalcula estado; crédito en la cuenta; botón con confirmación.
6. **Anular pago y centavos (P2-5, P3-2)** — 020 `compras_anular_pago`: tipo `anulacion_pago_proveedor` restado en `post_treasury_entry`, `create_supplier_payment_order`, `supplier_payable_orders`, `supplier_account`, `treasury_balances` (`02b:3563`) y `treasury_activity`; estado `anulado`; deuda por recepción = redondeo acumulado menos anterior.
7. **Cierre** — obligatorio: escritura de cotizaciones solo por funciones (P3-6), «Duplicar orden», exportar cuenta y órdenes de pago a Excel. Opcional: importar cotizaciones desde Excel, eliminar/desactivar proveedores, exportar órdenes.
8. **Textos** — 5 pantallas a 375, 768, 1280 px con 220 filas: plurales, unidades, «MATERIAL» del PDF por un término general, estados vacíos y errores de permiso traducidos.

## Matriz de pruebas (después de los lotes 1–4)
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

## Decisiones del propietario (propuesta)
1. Quién recibe mercadería (quien puede crear órdenes, sin todo Stock).
2. ¿Compras ve lo que se debe a cada proveedor? (sí; pagar exige Finanzas).
3. ¿Se permite pagar antes de recibir? (sí, mostrado como «anticipo»).
4. ¿Editar una orden abierta? (no: cancelar lo pendiente y duplicar).
5. ¿«Solo consulta» ve precios y dinero? (no).
6. ¿Precios con más de 2 decimales? (posponer; comprar por unidad mayor).

## Fuera de este plan
Ventas y facturación; baja de empresa; que la recepción actualice costos; doble control de pagos; devoluciones con nota de crédito; varias monedas; Realtime; cabeceras y segundo factor.
