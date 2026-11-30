# Plan 1.0.7 (30/11/2026) — EJECUTADO; falta commit y publicar (ver `ESTADO.md`)

Análisis con Opus (solo lectura). Ejecuta Sonnet. No tocar los datos de «Empresa de prueba B».

## Evidencia
- A: `erp_can_manufacture` suma solo líneas directas (`sql/02a_funciones.sql` ~3689).
- B: `erp_replenishment_forecast` incluye semielaborados y los marca urgentes sin mirar fórmula ni órdenes (`sql/02b_funciones.sql` 233, 318).
- C/F: `ListPager.jsx` imprime `{total} {noun}` sin singular.
- D: `WorkOrderOptions.jsx` muestra siempre «Envasado previsto»; filtra activos en el cliente.
- E (hipótesis, confirmar en pantalla): columna fija de 160 px en `produccion/compartido/production.css` ~96.
- G (verificado en la base real, 30/11): venta Nº 1 de «Empresa de prueba», 2 unidades con `reingresado = false`. No es error de cálculo.

## Cambios
1. `src/compartido/utilidades/plural.js` (`contar`); `ListPager` acepta `[uno, varios]`; reemplazar las 4 copias de `plural` y los casos sueltos (C, F).
2. D: pedir solo envases activos en la base; ocultar la sección si no hay ninguno; ejemplo neutro.
3. E: columnas flexibles en la fila de cantidad y en `.formula-form .production-two-columns`.
4. G: en Rentabilidad explicar «Anulada · mercadería no reingresada: el costo queda como pérdida». La elección obligatoria al anular queda para la planificación de Ventas.
5. Base `cambios/013` (deshacer y comprobaciones):
   - Nueva `produccion_disponibilidad_por_etapas(p_empresa, p_producto, p_cantidad)`: usa `private.produccion_expandir_etapas`, agrupa materiales de todos los niveles, devuelve `usado_en` y `etapas`; sin costos; VOLÁTIL; permisos iguales a la actual; `grant execute`. No cambiar `erp_can_manufacture` (la usa Planificación).
   - `erp_replenishment_forecast` (drop y create, columnas al final): `accion` (`fabricar`/`comprar`), `en_fabricacion`, `sugerido_fabricar`; para `fabricar`, `suggested_quantity = 0` y la urgencia descuenta lo que está en fabricación.
6. Frontend:
   - Disponibilidad: selector «Cómo calcular» (todas las etapas, predeterminado / semielaborados en stock), columna plegable «Se usa en», sección plegable de semielaboradas a fabricar, paginar «Reservas de órdenes activas». Sin 013 aplicado, ofrecer solo el cálculo actual.
   - Reposición: «Se fabrica», «En fabricación», «Crear orden de fabricación» (`/production/orders?new=1&product=&quantity=`), filtro Comprar/Fabricar. Inicio y resumen de Producción separan comprar de fabricar.

## Pruebas
`pruebas/niveles.mjs` (comparar contra las reservas de `produccion_crear_orden_con_etapas`: 3 niveles, material compartido, semielaborado repetido, con y sin stock, rendimiento distinto de 1, ciclo, +50 etapas, operario sin permiso, otra empresa); reposición con y sin orden activa; `base:probar`, `base:frontend`, `npm run build`; pantallas en computadora, 768 y 375 px con 220 materiales; revisión crítica Opus del 013.

## Orden
Frontend 1–4 → 013 y pruebas → frontend 6 → revisión Opus → el propietario aplica el SQL → registro y huellas → recorrido → versión (commit, `meta.json`, `updates.json`) con confirmación.

## Revisión Opus del 013 (30/11): sin P1
Corregidos: 1 P2 (mismas cantidades y rechazos que al crear la orden), fórmula principal archivada, cobertura y plazo de lo que se fabrica (7 días), pruebas faltantes. Aceptados: la consulta bloquea brevemente las fórmulas que lee (comparte la función del 011); el objetivo por consumo puede sumarse a lo que esperan las órdenes abiertas y sugerir fabricar de más. Pendiente de comprobar en pantalla: enlace directo `/production/orders?new=1&product=&quantity=`.

## Fuera de 1.0.7
Mezclar stock y fabricación en la disponibilidad; Planificación por niveles; materias primas sin mínimo ni consumo que salen como urgentes.
