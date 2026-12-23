# Hallazgos

Problemas conocidos de la base nueva y la aplicación. P0: fuga entre empresas, dinero o stock corrupto. P1: impide un trabajo. P2: importante, no bloquea. P3: menor. «Hipótesis» = leído en el código, sin reproducir. Al cerrar uno, pasarlo a la última sección en una línea, con la prueba.

## Abiertos
| ID | Prioridad | Tema | Hallazgo | Dónde se resuelve |
|---|---|---|---|---|
| H-V01 | P1 | Ventas | El rol vendedor no puede registrar ventas, remitos ni devoluciones: el servidor exige `stock` crear y su plantilla no lo tiene. «Confirmar venta» queda apagado sin explicación. Por código, sin probar | `planes/ventas.md` |
| H-C03 | P2 | Compras | Importes visibles sin permiso de costos en órdenes, recepciones, estadística y PDF («Solo consulta»). Incluye a H-011b | `planes/compras.md`, sesión 1 |
| H-C04 | P2 | Compras | Compras no puede ver Deudas y pagos: exige Finanzas | Sesión 1 |
| H-C06 | P2 | Compras | Cancelar una orden ignora borradores y anticipos; varios borradores quedan trabados | Sesión 2 |
| H-C07 | P2 | Compras | Órdenes de compra y de pago sin logo | Sesión 3 |
| H-C05 | P2 | Compras | No se pueden anular recepciones ni pagos confirmados | Sesiones 4 y 5 |
| H-C08 | P3 | Compras | Pago y cancelación a la vez (hipótesis); centavos impagables; 2 decimales; listas grandes; cotizaciones escritas sin pasar por función | Sesiones 1, 2, 5 y 6 |
| H-D02 | P3 | Compras | El operario crea pedidos y no puede cancelar los propios. Falta decidir | Compras |
| H-D03 | P2 | Finanzas | Cobros viene por fecha en páginas de 25: una venta vieja sin cobrar puede quedar en otra página | Ventas (servidor) |
| H-D04 | P2 | Finanzas | Un rol con Finanzas y sin Ventas no ve Cobros. Falta decidir | Ventas |
| H-D05 | P3 | Producción | Presentaciones muestra la lista completa, sin páginas | Suelto |
| H-D06 | P3 | Pantallas | Sin red, ¿Alcanza el stock? y Deudas y pagos no ofrecen «Reintentar»; el alta de ítem no da aviso general | Suelto |
| H-P01 | P2 | Producción | `create_production_plan`: el costo previsto del plan multiplica el costo por unidad de salida por la cantidad a cargar, sin el factor. Con factor 1,24 da 19 % de menos. No afecta órdenes, stock ni costo real | Fórmulas del cliente, sesión 4 |
| H-P02 | P2 | Producción | `post_production_run` y `complete_production_plan` ingresan la cantidad cargada sin aplicar el factor. Ninguna pantalla las usa, pero se pueden llamar con sesión: corregir o cerrar | Fórmulas del cliente, sesión 4 |
| H-P03 | P3 | Producción | El menú de la orden «Envasado y controles» edita los campos de observación, no los «Controles de la hoja» de Ajustes (se anotan a mano): el nombre confunde | Fórmulas del cliente, sesión 4 |
| H-S01 | P3 | Stock | `ItemEditor.jsx:258`: la limpieza del texto «Fila N» no funciona (expresión mal escrita) | Suelto |
| H-010 | P2 | Permisos | Precios y márgenes de Ventas miran el rol administrador, no un permiso; tampoco consultan si el módulo está contratado | Ventas |
| H-012 | P2 | Accesos | Si se habilitan invitaciones, exigir administrador y registrar el alta. En la base nueva no existen | Alta comercial |
| H-W01 | P2 | Sitio | No envía cabeceras de seguridad | Protecciones |
| H-003 | P2 | Base | Claves foráneas sin índice, medido en la base vieja. Medir con volumen antes de agregar | Lanzamiento |
| H-004 | P3 | Base | `rls_auto_enable` se puede ejecutar sin sesión; sin impacto observado | Protecciones |
| H-013 | P3 | Permisos | Todo miembro puede leer los permisos de otros roles; el operario ve precios de venta | Aceptado por ahora |

### H-V01: por qué va aparte
- `post_sale` mueve el stock antes de crear la venta: no hay documento que habilite el egreso sin reordenar la función. Cambia la plantilla Vendedor (los roles ya creados no cambian solos) y varias pantallas.
- Propuesta sin decidir: vender con `ventas` crear más `stock_saldos` ver y crear; devolver con `ventas` editar más lo mismo; remito de venta con `ventas` ver más `stock_remitos` ver y crear. No sumar `stock_movimientos` crear: completaría `stock` crear.

## Observaciones menores
- Anular una venta no obliga a elegir si la mercadería vuelve. Cobros avisa «cobros anteriores a la devolución» aun reintegrado.
- Devolver de más se avisa después de confirmar. «Depósito Depósito central» en el cierre. Decimales con punto en algún texto.
- El historial de recepciones no pliega las líneas (hasta 200). La ayuda del permiso «Stock por depósito» habla solo de movimientos manuales.
- «Ver como rol»: el servidor responde con los permisos del administrador; no sirve como prueba de seguridad.
- Soporte: la empresa no ve el historial de ingresos. Un material sin mínimo ni consumo puede salir como urgente.
- Fórmula sin cantidad 0; el PDF de la orden no muestra porcentaje ni densidad.

- Producción: la lista de fichas (`list_production_items`) trae como máximo 500; con más, en Fórmulas y Órdenes faltarían productos o materiales. La importación de fórmulas lee todas, pero solo avisa «sin costo» en esas 500 (el resto lo rechaza el servidor).
- Fórmulas: al guardar desde la pantalla, si dos personas editan la misma a la vez queda la última sin aviso (la importación sí avisa desde el cambio 020).
- Órdenes en ventana angosta (834 px con menú abierto): se pisan los nombres de los pasos y el costo se sale de su recuadro.
- Fórmula sin procesos: no guarda el orden de carga de los materiales. Con un proceso, sí.
- Orden «ya terminada»: en un empate del séptimo decimal la pantalla puede redondear distinto que el servidor (0,000001) y pedir un motivo. Leído en el código, sin reproducir.

## Sin revisar a fondo
Funciones de dinero de Ventas, Compras y Finanzas; importación con nombres repetidos; disparadores. La aplicación no usa Storage ni Realtime.

## Cerrados
| ID | Cómo se cerró |
|---|---|
| H-C01, H-C02 | Cambio 018 (22/12/2026). `pruebas/recepcion.mjs` 28/28, revisión crítica y prueba en la app con el rol de compras. Sin prueba real con más de 99 líneas ni dos usuarios. Falta publicar las pantallas |
| H-D01 | Filtros de Órdenes de compra desde un enlace (22/12), probado en navegador. Falta publicar |
| H-001, H-011 | Costos solo por funciones con permiso; probado con operario y vendedor reales (25/11) |
| H-002 | La base se arma desde el proyecto: `supabase/base_nueva/`, con huellas iguales |
| H-005 | Código muerto eliminado |
| H-006 | Topes: fórmulas y remitos 500, compras 200. Ventas y órdenes de pago siguen en 40 |
| H-007, H-009 | Usuarios y roles solo para el administrador, con historial |
| H-008 | Pantallas y permisos en un solo mapa (`aplicacion/mapa.js`), recorrido por rol el 22/12 |
| H-047b, H-O1, H-E1, H-048a | Costos con valor nulo, stock parcial, entrega reservada y escritura de Stock: corregidos o decididos entre el 24 y el 25/11 |
| H-UX1 a H-UX4 | Error dentro del diálogo, mensaje de conexión, diálogo propio en Roles y ayuda en panel |
| Concurrencia | Dos usuarios por el último stock y sobre la misma orden: entra uno (27/11). Faltan Ventas, Compras y pagos |
