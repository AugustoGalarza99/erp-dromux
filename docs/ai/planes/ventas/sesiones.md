# Ventas: detalle y mensaje de cada sesión

El orden y el progreso están en [plan.md](plan.md). Se hace una sesión por conversación, con el modelo indicado. En todas las de base, el dueño aplica el archivo en Supabase siguiendo los pasos que le dé Claude.

## Reglas que ya estaban decididas y siguen valiendo
- Precios guardados **sin IVA**; la alícuota va por producto o la general de la empresa. La cotización tiene tres modos de IVA: discriminado, sumado sin discriminar y no incluido.
- Tope de descuento por empresa; el administrador lo supera con motivo. Mostrar margen sobre el precio y recargo sobre el costo, solo a quien ve costos.
- Hoy el total de la venta y sus cobros son netos. La sesión 7 define el total a cobrar con IVA según la marca de la venta; es un cambio de fondo y lleva prueba propia.
- Las listas en dólares hoy se ignoran al vender: la sesión 2 fija la cotización en el pedido si el cliente las usa.

## Sesión 1: Permisos y módulos independientes (Opus)
- **Qué se hace:** Separar el permiso de Ventas en pedidos, clientes, precios, entregas, cobranzas, comisiones y facturación. Vender, devolver y hacer el remito propio con permisos de Ventas, sin exigir «crear» en Stock (H-V01). Vender sin el módulo Stock. Sumar `facturacion` a los módulos contratables. Actualizar plantillas (Vendedor, Gerente de ventas, Administración) y migrar los roles existentes.
- **Archivos o tablas:** `post_sale`, `issue_sale_delivery_note`, `adjust_sale`, `private.module_enabled`, `ajustes_permisos_catalogo`, `empresas.modulos`, `valores.js`, `roleTemplates.js`.
- **Cómo se prueba:** Cada rol contra cada acción, pidiendo directo al servidor; combinaciones de módulos; otra empresa bloqueada.
- **Queda cerrada si:** el vendedor vende y no puede mover stock por fuera de una venta; una empresa sin Stock vende.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 1 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 2: Clientes y pedidos: base (Opus)
- **Qué se hace:** Cliente: condición de IVA, CUIT o DNI validado, tipo de cliente opcional, una o varias listas con una principal, vendedor, plazo en días libre, límite, direcciones y contactos. Pedido con vendedor, condición de pago, marca (con factura o Presupuesto), precio guardado y reserva de stock. Aprobaciones: descuento, límite superado y lista más barata. Hasta 200 renglones. Crear la orden de fabricación desde lo que falta.
- **Archivos o tablas:** `ventas_clientes`, `ventas_presupuestos`, tablas nuevas de pedidos, `stock_saldos` (reservas), `produccion_ordenes`.
- **Cómo se prueba:** Dos vendedores por lo último que queda; reintento; cambio de lista después de pedir; producto que no está en la lista elegida; lista ajena al cliente sin autorización; pedido sin Stock ni Producción.
- **Queda cerrada si:** un pedido reserva una sola vez y su precio no cambia solo.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 2 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 3: Clientes: pantalla (Sonnet)
- **Qué se hace:** Ficha con datos, precios, contactos y direcciones; búsqueda y filtros; importación desde Excel con vista previa y errores por fila; archivar o eliminar según historial.
- **Archivos o tablas:** `src/modulos/ventas/clientes/`.
- **Cómo se prueba:** 220 clientes, importación repetida, 375 a 1920 px, vendedor que solo ve los suyos.
- **Queda cerrada si:** se importan clientes sin duplicar y cada rol ve los que le corresponden.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 3 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 4: Cotizaciones y pedidos: pantalla (Sonnet)
- **Qué se hace:** Primero mostrar **una sola pantalla** (Pedidos) y esperar el visto bueno. Después: cotización que pasa a pedido con un clic, duplicar, vencimientos, pasos visibles, marca «Presupuesto» o «Por facturar», qué falta y botón «Fabricar lo que falta». Renombrar el Presupuesto actual a Cotización en menú, PDF y ayuda.
- **Archivos o tablas:** `src/modulos/ventas/presupuestos/`, `registrar-venta/`, `aplicacion/mapa.js`, `diseno/procesos.md`.
- **Cómo se prueba:** Pedido de 200 renglones, cotización vencida, precio cambiado, sin módulo Producción.
- **Queda cerrada si:** se va de cotización a pedido sin volver a cargar nada.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 4 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 5: Entregas y devoluciones: base (Opus)
- **Qué se hace:** Entregar todo o por partes: ahí se descuenta el stock y se libera la reserva. Remito unido a su pedido. Devolver o anular obligando a decir si la mercadería vuelve al stock. Pasar las ventas de prueba al circuito nuevo.
- **Archivos o tablas:** `stock_remitos`, `ventas_ajustes`, `post_stock_operation`.
- **Cómo se prueba:** Entregar dos veces a la vez, por partes, con lote, devolver más de lo entregado.
- **Queda cerrada si:** ningún camino descuenta ni devuelve dos veces.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 5 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 6: Entregas y devoluciones: pantalla (Sonnet)
- **Qué se hace:** Lista de pedidos por entregar, entrega parcial, remito en PDF con logo, quién recibió, devolución guiada. El remito y Stock muestran la marca de la venta si hay Facturación.
- **Archivos o tablas:** `src/modulos/ventas/`, `src/modulos/stock/remitos/`.
- **Cómo se prueba:** 200 renglones, tablet, sin Stock, impresión en papel.
- **Queda cerrada si:** se entrega por partes y el pedido muestra lo pendiente.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 6 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 7: Cuenta corriente y cobranzas: base (Opus)
- **Qué se hace:** Total a cobrar con IVA según la marca. Cuenta corriente por cliente con vencimientos. Recibo con varios medios que cubre varias ventas; saldo a favor y señas; anulación con motivo. Registro definitivo de cheques recibidos. Límite de crédito. Sin Finanzas funciona sin elegir caja. Devolución de dinero.
- **Archivos o tablas:** `ventas_cobros`, `finanzas_cobros_cuentas`, `sale_receivables`, `treasury_balances`, tabla nueva `finanzas_cheques`.
- **Cómo se prueba:** Dos cobros a la vez, centavos, reintento, anular, saldo a favor, saldos de caja iguales antes y después.
- **Queda cerrada si:** la suma de la cuenta coincide siempre con ventas menos cobros y devoluciones.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 7 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 8: Cobranzas: pantalla y recibo (Sonnet)
- **Qué se hace:** Vencido primero (H-D03), cobrar desde el cliente o desde la venta, recibo en PDF, resumen de cuenta para enviar, filtro por marca y por vendedor. Mover Cobros de Finanzas a Ventas (H-D04).
- **Archivos o tablas:** `src/modulos/finanzas/cuentas-por-cobrar/` pasa a `ventas/cobranzas/`.
- **Cómo se prueba:** 220 deudores, un cobro para 10 ventas, rol sin Finanzas.
- **Queda cerrada si:** quien cobra ve primero lo vencido y entrega un recibo.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 8 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 9: Facturación: base y puntos de venta (Opus)
- **Qué se hace:** Antes de programar, verificar en ARCA lo pendiente de la sección 7 del plan. Datos fiscales de la empresa, puntos de venta, tipo de comprobante según las dos condiciones de IVA, factura, nota de crédito y de débito, marcas de cada venta, facturar por partes y facturar después un Presupuesto. Comprobante emitido: inmutable.
- **Archivos o tablas:** Tablas nuevas `facturacion_*`, `empresas_perfil`, `ventas`.
- **Cómo se prueba:** Tipos por condición de IVA, redondeo por alícuota, facturar más de lo vendido, dos personas a la vez.
- **Queda cerrada si:** la marca «Facturado» solo aparece con autorización y nadie la puede escribir a mano.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 9 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 10: Conexión con ARCA, modo de prueba (Opus)
- **Qué se hace:** Función del servidor que firma, pide número y autorización (WSFEv1). Clave solo en el servidor. Si no hay respuesta, consultar antes de reintentar. Errores de ARCA traducidos. Verificar el manual vigente al empezar.
- **Archivos o tablas:** `supabase/functions/` (nuevo), secretos del proyecto.
- **Cómo se prueba:** Entorno de pruebas de ARCA: A, B, C y notas; corte a mitad; reintento; CUIT inválido.
- **Queda cerrada si:** un corte de internet no genera dos facturas ni deja una perdida.
- **Qué hace el dueño:** hacer el trámite de prueba en ARCA siguiendo los pasos. Las claves no se pegan en el chat.

```
Sesión 10 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 11: Facturación: pantallas y PDF (Sonnet)
- **Qué se hace:** Pantallas Por facturar, Comprobantes y Puntos de venta. PDF con QR y leyendas confirmadas en la sesión 9. Nota de crédito desde la factura. Aviso antes de fin de mes de lo que falta facturar. Descargar y enviar. PDF de Presupuesto con «Documento no válido como factura».
- **Archivos o tablas:** `src/modulos/facturacion/` (nuevo).
- **Cómo se prueba:** Rechazo de ARCA, 200 renglones, QR leído con un celular, rol sin permiso.
- **Queda cerrada si:** se factura un pedido y su marca cambia en todas las pantallas.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 11 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 12: Comisiones: base (Opus)
- **Qué se hace:** Vendedores y equipos; porcentajes por vendedor, lista y general, con fecha de vigencia; gerentes opcionales (ninguno, uno o varios), cada uno con su porcentaje cargado por la empresa y que se prende o apaga. Se genera sobre lo cobrado (o lo vendido, según la respuesta), se descuenta por devolución y se liquida por período. Pago conectado a la caja si hay Finanzas.
- **Archivos o tablas:** Tablas nuevas `ventas_vendedores`, `ventas_comisiones_*`.
- **Cómo se prueba:** El ejemplo del PDF, cobro en partes, cobro anulado después de liquidar, cambio de porcentaje, gerente que también vende.
- **Queda cerrada si:** la suma de comisiones coincide con los cobros y no se paga dos veces.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 12 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 13: Vendedores y comisiones: pantalla (Sonnet)
- **Qué se hace:** Cada vendedor ve sus ventas y su comisión; el gerente, su equipo; administración liquida y descarga el PDF. Configuración de porcentajes por lista en una sola tabla.
- **Archivos o tablas:** `src/modulos/ventas/vendedores/` (nuevo).
- **Cómo se prueba:** Tres roles, 50 vendedores, celular.
- **Queda cerrada si:** se liquida un mes y cada persona ve solo lo suyo.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 13 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 14a: Mostrador, base (Opus)
- **Pedido del dueño (31/12/2026):** vender y presupuestar sin cliente creado, y vender o presupuestar un producto que no está cargado.
- **Decidido por el dueño (31/12/2026):** sin cliente cargado **se vende y se cobra en el momento**.
- **Qué se hizo:** cambio 028, aplicado y verificado el 31/12/2026: **sesión cerrada**. Reglas y pruebas en el plan, «Sesión 14a».
- **Queda cerrada si:** el dueño lo aplica, los 8 controles dan correcto y las 9 huellas coinciden.

## Sesión 14b: Mostrador, pantalla (Sonnet)
- **Qué se hizo:** **sesión cerrada** el 31/12/2026. Resultado y pruebas en el plan, «Sesión 14b».
- **Antes:** 14a cerrada (cambio 028 aplicado).
- **Qué se hace:** una pantalla para buscar o leer el código de barras, escribir un producto sin cargar, cobrar con varios medios, ver el vuelto y dar ticket o factura con entrega en el acto. Consumidor final sin ficha.
- **Funciones:**
  - `ventas_vender_mostrador(p_empresa, p_datos, p_solicitud)` vende y cobra. Datos: `cliente_id` optativo, `contacto {nombre, documento_tipo, documento}`, `nota`, `marca`, `lineas`, `total_esperado` (con IVA si corresponde) y `medios` (como en `ventas_registrar_recibo`). Sin ficha, los medios suman el total exacto; el vuelto es solo de pantalla. Conservar `p_solicitud` al reintentar.
  - Renglón cargado: `item_id, warehouse_id, quantity, expected_unit_price, discount_percent, discount_reason, lot_code`. Sin cargar: `quantity, suelto {descripcion, unidad, precio, impuesto_porcentaje}`. Precios con `erp_sale_prices` sin cliente.
  - Pedido: `cantidad, suelto` o, desde una cotización, `cantidad, presupuesto_linea` (número de renglón).
  - Factura: `receptor {nombre, documento_tipo, documento}` para identificar a quien compró sin ficha.
  - Devolver dinero sin ficha: `ventas_devolver_dinero` con `venta_id`.
- **Adaptar:** `item_id` vacío en `EditorPedido.jsx`, `RevisionPedido.jsx`, `DialogosPedido.jsx`, `QuoteEditor.jsx`, `pedidos.js` y Entregas (`suelto` no pide depósito). En Cobranzas, `mostrador`: mostrar el nombre de cada venta y ocultar ficha y saldo a favor. Producto sin cargar solo con el permiso `ventas_productos_sueltos`.
- **Archivos:** `src/modulos/ventas/`; sin cambios de base.
- **Cómo se prueba:** solo teclado, doble clic en cobrar, red lenta, tablet, 200 renglones.
- **Queda cerrada si:** una venta común se hace en una sola pantalla y sin duplicar.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 14b del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 15: Libro IVA, estadísticas y exportación (Sonnet)
- **Estado:** **sesión cerrada** el 31/12/2026. Detalle en el plan, «Sesión 15».
- **Qué se hace:** Libro IVA Ventas del período, ventas por cliente, vendedor, producto, lista y marca, comparación con el mes anterior y exportación a Excel con permiso verificado.
- **Archivos o tablas:** `src/modulos/facturacion/`, `src/modulos/reportes/`.
- **Cómo se prueba:** Un año de datos simulados; sumar contra los comprobantes; exportar sin costos.
- **Queda cerrada si:** el Libro IVA coincide al centavo con los comprobantes.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 15 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 16: Revisión crítica completa (Opus)
- **Qué se hace:** Recorrer una venta entera con cada rol y con cada combinación de módulos. Revisar permisos, dos usuarios a la vez, reintentos, dinero y exportaciones. Corregir lo encontrado.
- **Archivos o tablas:** Todo lo anterior y `erp-revisor-critico`.
- **Cómo se prueba:** La matriz de conexión entre módulos y la de roles, con usuarios reales.
- **Queda cerrada si:** no queda ninguna falla de dinero, stock o permisos sin resolver.
- **Qué hace el dueño:** iniciar sesión con las cuentas de prueba que se le pidan.

```
Sesión 16 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 17: ARCA real y publicación (Opus)
- **Qué se hace:** Comprobar respaldos, pasar una empresa a ARCA real con autorización expresa, emitir la primera factura junto al dueño y al contador, y publicar.
- **Archivos o tablas:** Secretos, `meta.json`, `updates.json`, `dist/`.
- **Cómo se prueba:** La factura real se consulta en la página de ARCA.
- **Queda cerrada si:** ARCA muestra el comprobante igual que el sistema y el contador lo aprueba.
- **Qué hace el dueño:** autorizar la publicación y acompañar la primera prueba real.

```
Sesión 17 del plan docs/ai/planes/ventas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```
