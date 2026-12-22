# Plan maestro: Ventas — EN PREPARACIÓN

- **Estado:** no empezar antes de la reunión del dueño con el cliente (`docs/cliente/preguntas_reunion_ventas.md`). Este archivo junta lo ya decidido y lo pendiente; el plan por sesiones se arma después con la skill `erp-planificar` y Opus.

## Lo que ya existe
Resumen, clientes con lista asignada, listas de precios (vigencia, derivadas por descuento, historial, cambio masivo, simulador), venta con precio del cliente y descuento con tope, devoluciones, cobros totales o parciales, y presupuestos con estados y PDF.

## Reglas ya decididas
- Los precios se guardan **sin IVA**; la alícuota va por producto o la general de la empresa. En la venta, total y cobros son netos y el IVA es informativo.
- Presupuesto con tres modos de IVA: discriminado, sumado sin discriminar y no incluido. No mueve stock ni dinero y no se edita.
- Tope de descuento general por empresa; el administrador lo supera con motivo. Las listas en dólares se ignoran al vender.
- Costos y márgenes nunca para vendedor ni operario, tampoco en PDF o exportaciones.
- Mostrar siempre las dos medidas: margen sobre el precio y recargo sobre el costo.
- Operaciones sin facturar permitidas y trazables; sin doble contabilidad (D-014).

## Primero, por riesgo
1. **H-V01 (P1):** el rol vendedor no puede registrar ventas, remitos ni devoluciones. Propuesta en `HALLAZGOS.md`.
2. **H-D04:** un rol con Finanzas y sin Ventas no ve Cobros. **H-D03:** Cobros sin «pendientes primero».
3. Al anular una venta, obligar a elegir si la mercadería vuelve al stock.

## Funciones pendientes
- Presupuesto aceptado → venta con un clic. Falta decidir: si respeta el precio, qué pasa si venció y qué pasa si falta stock.
- Ofertas por cantidad (compre N y lleve más), kits y ofertas combinadas, con margen y alerta si es negativo.
- Lista de precios en PDF o Excel para clientes, sin costos. Duplicar presupuesto. Presupuestos por vencer en el Resumen.
- Costo compuesto (materiales, mano de obra, estructura) y comisión del vendedor. Precio por unidad y por presentación. Variación del dólar.
- Descuento por documento y condición de pago. Ventas y órdenes de pago con más de 40 ítems.
- Importar listas desde `.xlsx`. Notas de crédito, cuenta corriente, cheques y facturación: según la reunión.

## Referencia
La planilla de costos del dueño está en `docs/ai/referencias/` (datos reales, fuera de Git). Tiene valores sin fórmulas: las reglas de cálculo hay que confirmarlas con él.

## Sin probar
Listas, venta con descuento y presupuestos con dos empresas y tres roles reales; impresión en papel; diferencias de centavos con cantidades fraccionadas.
