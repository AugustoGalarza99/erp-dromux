# Plan — Procesos internos dentro de una fórmula (propuesto, sin implementar)

Pedido del propietario (07/12/2026): en Fórmulas, un check «Esta fórmula lleva más de un proceso interno». Si se tilda, se pueden crear 2 o más procesos dentro de la misma fórmula (ej. «Dispersión» y «Reducción»), cada uno con sus componentes, cantidades y observaciones, como en la planilla de ejemplo. Debe ser multirrubro: el check es opcional y los nombres de proceso son datos libres.

## Hechos verificados (código local)
- `produccion_formulas_lineas` tiene PK `(empresa_id, producto_id, componente_id)`: un componente aparece UNA vez por fórmula. La UI también lo impide (`FormulasPage.jsx:150`).
- En la planilla de ejemplo el mismo material (agua) aparece en dos procesos con cantidades distintas → con la PK actual no entra.
- Unas 12 funciones leen esas líneas asumiendo una fila por componente: `post_production_run` (compara `jsonb_array_length(p_inputs)` con el conteo de líneas), `create_production_job`, `create_production_plan`, `erp_can_manufacture`, `produccion_disponibilidad_por_etapas`, `produccion_previsualizar_etapas`, `produccion_expandir_etapas`, `production_unit_cost`, `cleanup_*`, `restore_archived_record`, `save_production_formula(_v2)`.
- Nombre: «etapas» ya significa cadena de órdenes de semielaborados (D-013). Usar «procesos» para no confundir.

## Diseño recomendado (no cambia el stock)
Las líneas actuales siguen siendo el TOTAL por componente (lo que consumen órdenes, reservas, costos y fabricación). El detalle por proceso es una capa aparte:
1. `produccion_formulas.usa_procesos boolean not null default false`.
2. `produccion_formulas_procesos`: `id`, `empresa_id`, `producto_id`, `orden`, `nombre`, `instrucciones` (texto opcional). Máx. a definir (ej. 10).
3. `produccion_formulas_procesos_lineas`: `proceso_id`, `empresa_id`, `producto_id`, `componente_id`, `orden`, `cantidad`; PK `(proceso_id, componente_id)`. El mismo componente puede estar en varios procesos.
4. La función de guardado recibe los procesos y calcula las líneas totales sumando por componente (en el servidor, en una transacción). Si `usa_procesos` es falso, todo sigue igual que hoy.
5. RLS/grants igual que `produccion_formulas_lineas` (lectura por permisos de fórmulas/órdenes/planificación/disponibilidad; escritura solo por RPC con permiso `produccion_formulas editar`). Sin costos en la respuesta.
6. Destildar el check con varios procesos: confirmar y volver a una lista única (suma por componente).

Ventaja: ninguna función de stock cambia; riesgo de doble descuento nulo. Costo: el orden de fabricación sigue consumiendo el total; mostrar los pasos por proceso en la orden/PDF queda para un segundo lote.

## Pantalla (Fórmulas)
- Check «¿Lleva más de un proceso interno?» junto a «factor de rendimiento».
- Con el check: pestañas o bloques plegables por proceso (nombre editable, instrucciones, botón «Agregar proceso», quitar, subir/bajar). Cada uno reutiliza el buscador/tabla paginada de `FormulaLinesEditor` (escala 200+ componentes, D-007). Resumen arriba: componentes totales y por proceso.
- Sin check: la pantalla actual, sin cambios. Mantener el diseño actual (preferencia del propietario); mostrar muestra previa antes de implementar.

## Lotes
1. Base: `cambios/0NN` (+ deshacer + comprobaciones), `save_production_formula_v3`, lectura de procesos; prueba nueva en `pruebas/` (totales = suma, mismo componente en 2 procesos, aislamiento entre empresas, permisos, idempotencia, 200+ líneas). Revisión crítica Opus.
2. Pantalla de Fórmulas con procesos.
3. (Opcional, después) Procesos visibles en orden de fabricación y documento impreso; clonar fórmulas; importación Excel de procesos.

## Decisiones del propietario
- ¿Número de migración? 014 está reservado y el 015 es de Compras lote 1: sugerido usar el siguiente libre.
- ¿Los procesos son solo instrucciones/orden de carga, o más adelante se registrará el avance por proceso en la orden (OK por línea, como la columna «OK?» de la planilla)?
- ¿Límite de procesos por fórmula?

## Estado
Nada implementado ni aplicado. Los SQL los aplica el propietario.
