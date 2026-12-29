# Finanzas: detalle y mensaje de cada sesión

El orden y el progreso están en [plan.md](plan.md). Se hace una sesión por conversación, con el modelo indicado. En todas las de base, el dueño aplica el archivo en Supabase siguiendo los pasos que le dé Claude.

La carpeta `Tesoreria/` es la referencia de cómo trabaja DromuxCRM. Se leen de ahí las reglas y los textos; no se copia el código. Puede no estar en la computadora: el dueño la quita mientras no se usa y la vuelve a poner cuando se le pida. Si falta, pedírsela antes de empezar las sesiones 2 a 14. La base de DromuxCRM solo se consulta, sin mirar datos de sus clientes.

## Sesión 1: Libro único de dinero, monedas y permisos (Opus)
- **Qué se hace:** Que cobros, pagos y movimientos queden en un solo libro con su origen. Cuentas en pesos o dólares, con banco, CBU y alias. Categorías. Anular con motivo. Separar los permisos de Finanzas y limitar personas a ciertas cajas.
- **Archivos o tablas:** `finanzas_cuentas`, `finanzas_movimientos`, `finanzas_cobros_cuentas`, `post_treasury_entry`, `treasury_balances`, `treasury_activity`.
- **Cómo se prueba:** Comparar cada saldo antes y después; reintentos; dos usuarios; transferencia entre monedas rechazada sin cotización.
- **Queda cerrada si:** todos los saldos coinciden al centavo.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 1 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 2: Caja y bancos, movimientos y categorías: pantalla (Sonnet)
- **Qué se hace:** Primero mostrar **una sola pantalla** y esperar el visto bueno. Cuentas con saldo, movimientos con filtros, categorías propias, transferencias, anular y marca de la venta.
- **Archivos o tablas:** `src/modulos/finanzas/tesoreria/`; referencia `Tesoreria/CajasBancos` y `Movimientos`.
- **Cómo se prueba:** 220 movimientos, dos monedas, rol limitado a una caja.
- **Queda cerrada si:** se registra, filtra y anula sin tocar el saldo a mano.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 2 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 3: Cheques: base (Opus)
- **Qué se hace:** Completar `finanzas_cheques`: propios y de terceros, físico y eCheq, en cartera, depositado, cobrado, entregado, debitado y rechazado. Vista previa del rechazo, gasto del banco, deuda que vuelve, reemplazo y recorrido.
- **Archivos o tablas:** `finanzas_cheques`, sus eventos, cuenta corriente y pagos a proveedores. Referencia: `finance_reject_check_v1` y `finance_check_rejection_plan`.
- **Cómo se prueba:** Los cinco casos de rechazo, entregar el mismo cheque dos veces, anular un cobro con cheque ya entregado.
- **Queda cerrada si:** caja, cliente y proveedor quedan bien en los cinco casos.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 3 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 4: Cheques: pantalla (Sonnet)
- **Qué se hace:** Cartera por vencimiento, avisos de propios vencidos y de terceros por pasarse de plazo, recorrido, rechazo explicado, reemplazo y archivo.
- **Archivos o tablas:** `src/modulos/finanzas/cheques/` (nuevo); referencia `Tesoreria/Cheques` y `DineroCheques`.
- **Cómo se prueba:** 220 cheques, celular, rol de solo consulta.
- **Queda cerrada si:** cualquiera entiende dónde está un cheque y qué hacer con él.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 4 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 5: Cierre de caja: base (Opus)
- **Qué se hace:** Abrir, contar, comparar, explicar la diferencia, ajustar si se elige y anular con motivo. Frecuencia por caja. Marcar un cierre si después cambió algo del período.
- **Archivos o tablas:** Tablas nuevas `finanzas_cierres*`. Referencia: `finance_close_cash_closing_v1`.
- **Cómo se prueba:** Diferencia cero, sobrante y faltante; movimiento con fecha vieja; dos personas cerrando.
- **Queda cerrada si:** el esperado siempre es inicial más entradas menos salidas.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 5 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 6: Cierre de caja: pantalla y PDF (Sonnet)
- **Qué se hace:** Contar billetes, resultado claro (justo, falta, sobra), historial, PDF para firmar y aviso de cierres pendientes. Los billetes se configuran por empresa.
- **Archivos o tablas:** `src/modulos/finanzas/cierre-caja/` (nuevo); referencia `Tesoreria/CierreCaja`.
- **Cómo se prueba:** Celular, billetes nuevos, impresión.
- **Queda cerrada si:** una persona sin experiencia cierra la caja sin ayuda.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 6 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 7: Gastos, deudas y gastos fijos: base (Opus)
- **Qué se hace:** Gastos sin orden de compra (alquiler, servicios, impuestos, retiro de socios), con vencimiento y pago parcial. Gastos fijos que se repiten. Pagar con caja, banco, cheque propio o de tercero. Proveedor único, compartido con Compras.
- **Archivos o tablas:** `compras_proveedores`, `compras_pagos`, tablas nuevas de gastos. Referencia: `pay_supplier_expense`.
- **Cómo se prueba:** Pagar de más, dos pagos a la vez, sin módulo Compras, anular un pago con cheque.
- **Queda cerrada si:** cada deuda existe una sola vez.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 7 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 8: Gastos y deudas: pantalla (Sonnet)
- **Qué se hace:** Vencido, esta semana y este mes; pagar una o varias; gastos fijos; cuenta de cada proveedor con enlace a Compras.
- **Archivos o tablas:** `src/modulos/finanzas/por-pagar/` (nuevo); referencia `Tesoreria/Proveedores`.
- **Cómo se prueba:** 220 deudas, sin Compras, rol sin permiso de pagar.
- **Queda cerrada si:** se ve qué vence y se paga desde ahí.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 8 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 9: Planes de pago y préstamos: base (Opus)
- **Qué se hace:** Plan en cuotas a un cliente, con interés y entregas; préstamo que tomó la empresa y sus cuotas. Centavos en la última cuota. Cobrar o pagar con varios medios, dólares y cheques. La venta financiada no duplica la deuda de la cuenta corriente.
- **Archivos o tablas:** Tablas nuevas. Referencia: `pay_finance_installment_mixed_v2` y `finance_pay_company_credit_installment_v1`.
- **Cómo se prueba:** Cuotas que no dividen exacto, pago parcial, cheque rechazado de una cuota, anular.
- **Queda cerrada si:** capital, interés y saldo cierran al centavo.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 9 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 10: Planes de pago y préstamos: pantalla (Sonnet)
- **Qué se hace:** Cuotas vencidas primero, simulador antes de guardar, cobrar o pagar, historial y comprobante.
- **Archivos o tablas:** `src/modulos/finanzas/planes/` (nuevo); referencia `Tesoreria/PlanesPago` y `CreditosEmpresa`.
- **Cómo se prueba:** 60 cuotas, celular, sin módulo Ventas.
- **Queda cerrada si:** se crea un plan y se cobra una cuota con cheque.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 10 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 11: Flujo de fondos: base (Opus)
- **Qué se hace:** Juntar cuentas corrientes, cheques, deudas, cuotas, gastos fijos y comisiones en una proyección de 30, 60 y 90 días, con reserva. Foto diaria para ver la evolución.
- **Archivos o tablas:** Función nueva sobre lo anterior. Referencia: `finance_flow_items` y `finance_cash_flow_v1`.
- **Cómo se prueba:** Un cheque que pagó una cuota se cuenta una vez; vencidos; módulos apagados; 5.000 vencimientos.
- **Queda cerrada si:** cada importe aparece una sola vez y se puede rastrear su origen.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 11 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 12: Flujo de fondos y Resumen: pantalla (Sonnet)
- **Qué se hace:** Gráfico, frase con la fecha en que faltaría plata, agenda, «¿Y si…?» sin guardar nada. Resumen: saldos, qué vence, ingresos y gastos por categoría y comparación con el mes anterior.
- **Archivos o tablas:** `src/modulos/finanzas/flujo-fondos/` y `resumen/` (nuevos); referencia `Tesoreria/FlujoFondos`, `Resumen` y `Vision360`.
- **Cómo se prueba:** Sin datos, saldo negativo, dos monedas, celular y lector de pantalla.
- **Queda cerrada si:** se entiende en segundos si la plata alcanza.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 12 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 13: Conciliación bancaria y tarjetas (Opus)
- **Qué se hace:** Importar el extracto en Excel, proponer coincidencias por fecha e importe, confirmar a mano y crear lo que falta (comisiones, impuestos). Tarjetas y billeteras: comisión y fecha de acreditación.
- **Archivos o tablas:** Tablas nuevas; importador existente de Excel.
- **Cómo se prueba:** El mismo extracto dos veces, importes repetidos, comisión, 2.000 renglones.
- **Queda cerrada si:** importar dos veces no duplica y nada se concilia sin confirmación.
- **Qué hace el dueño:** aplicar el archivo en Supabase, con los pasos que le dé Claude, y pasarle el resultado.

```
Sesión 13 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 14: Exportar, avisos y ayuda (Sonnet)
- **Qué se hace:** Excel del período con permisos verificados, avisos en la campana (cheques, cuotas, deudas, cierres) y ayuda de cada pantalla.
- **Archivos o tablas:** `src/modulos/reportes/`, `inicio/avisos/`, `ayuda/`; referencia `Tesoreria/financeExport.js`.
- **Cómo se prueba:** Más de 1.000 filas completas, rol sin costos, módulos apagados.
- **Queda cerrada si:** el Excel suma igual que las pantallas.
- **Qué hace el dueño:** recorrer la pantalla con los pasos que le dé Claude y decir si algo no se entiende.

```
Sesión 14 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 15: Revisión crítica completa (Opus)
- **Qué se hace:** Recorrer cobro, cheque, rechazo, pago, cierre y flujo con cada rol y combinación de módulos. Revisar permisos, dos usuarios a la vez y dinero. Corregir lo encontrado.
- **Archivos o tablas:** Todo lo anterior y `erp-revisor-critico`.
- **Cómo se prueba:** Matriz de roles y módulos con usuarios reales.
- **Queda cerrada si:** no queda ninguna falla de dinero o permisos sin resolver.
- **Qué hace el dueño:** iniciar sesión con las cuentas de prueba que se le pidan.

```
Sesión 15 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## Sesión 16: Publicación (Sonnet)
- **Qué se hace:** Comprobar respaldos, preparar versión y novedades, cargar saldos de arranque con el cliente y publicar.
- **Archivos o tablas:** `meta.json`, `updates.json`, `dist/`.
- **Cómo se prueba:** Recorrido en el sitio con una cuenta de prueba.
- **Queda cerrada si:** los saldos de arranque coinciden con los que entregó el cliente.
- **Qué hace el dueño:** autorizar la publicación y acompañar la primera prueba real.

```
Sesión 16 del plan docs/ai/planes/finanzas/plan.md (detalle en sesiones.md). Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```
