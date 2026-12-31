# Hallazgos

Problemas conocidos de la base nueva y la aplicación. P0: fuga entre empresas, dinero o stock corrupto. P1: impide un trabajo. P2: importante, no bloquea. P3: menor. «Hipótesis» = leído en el código, sin reproducir. Al cerrar uno, pasarlo a la última sección en una línea, con la prueba.

## Abiertos
| ID | Prioridad | Tema | Hallazgo | Dónde se resuelve |
|---|---|---|---|---|
| H-V01 | P1 | Ventas | El rol vendedor no puede registrar ventas, remitos ni devoluciones: el servidor exige `stock` crear y su plantilla no lo tiene. **Resuelto: cambio 021 aplicado el 29/12** | `planes/ventas/plan.md` |
| H-V02 | P2 | Ventas | La venta directa no mira el límite de crédito ni deja elegir lista, y no puede usar lo apartado para ese mismo cliente. **Resuelto en la base, cambio 023 aplicado el 29/12:** la entrega de un pedido resuelve los tres casos; la venta directa sigue igual | `planes/ventas/plan.md`, sesión 5 |
| H-V03 | P3 | Ventas | Si vence un lote apartado, o se contrata Stock con pedidos ya cargados, el pedido muestra lo apartado viejo hasta el próximo movimiento del producto o hasta fabricar lo que falta. **Resuelto en la base, 023 aplicado el 29/12:** también se corrige al preparar la entrega | Sesión 5 |
| H-V04 | P3 | Ventas | Algunos mensajes de error del servidor todavía dicen «presupuesto» cuando hablan de una cotización. **Resuelto: 023 aplicado el 29/12** | Próximo cambio de base de Ventas (sesión 5) |
| H-V05 | P3 | Ventas | Quien solo tiene el permiso de Entregas puede leer el total de una venta (no los precios por producto) si consulta la base directo. Las pantallas de entrega no lo muestran. **Resuelto: 030 aplicado el 31/12** (también se veían los precios por producto) | Sesión 16 |
| H-V06 | P3 | Ventas | La marca de la venta (Presupuesto o Por facturar) en remitos la ve solo quien puede ver el pedido: quien despacha no la ve en Stock. No afecta hasta tener Facturación. **Resuelto: se muestra desde la sesión 11** (31/12), sin recorrer con un usuario de despacho | Sesión 11 |
| H-V07 | P3 | Ventas | La venta directa no lleva marca (Presupuesto o Por facturar): suma o no IVA según una opción de la empresa. **Resuelto, 025 aplicado el 30/12:** con Facturación activa se elige al vender | Sesión 9 |
| H-V08 | P3 | Ventas | Ventas › Ventas muestra solo las últimas 60: el enlace a una venta más vieja (desde Cobranzas) no la abre | Suelto |
| H-V09 | P2 | Ventas | El remito del sistema no lleva CAI: según la RG 5678/2025, el que viaja con la mercadería lo exige, también en digital. Consultar con el contador antes de usarlo en la calle | Sesión 17 |
| H-V10 | P2 | Facturación | En modo de prueba, facturar un Presupuesto suma el IVA a la cuenta corriente verdadera del cliente. Probar solo en «Empresa de prueba»; al pasar a real, revisar que no queden cargos de prueba | Sesiones 10 y 17 |
| H-V11 | P2 | Facturación | Con Facturación prendida y sin cargar la condición de IVA de la empresa, una venta «Por facturar» suma IVA: si resulta ser monotributista, hay que rehacerla. Exigir ese dato antes de vender con factura. No afecta hoy: ninguna empresa la tiene prendida. **Resuelto: 026 aplicado el 30/12** | Sesión 10 |
| H-V12 | P0 antes de facturar de verdad | Facturación | Cada empresa escribe su propio CUIT y nadie lo verifica. Como el certificado de Dromux sirve para todas las que lo autorizaron, una podría facturar con el CUIT de otra. En modo de prueba no tiene efecto. Hace falta que Dromux verifique y fije el CUIT al pasar a real, y que no se repita entre empresas | Sesión 17 |
| H-V13 | P2 | Facturación | El servidor real de ARCA (`servicios1`) rechaza la conexión segura con los ajustes habituales de Node. Falta comprobarlo desde Supabase | Sesión 17 |
| H-V14 | P2 | Facturación | El certificado queda a nombre del CUIT personal del dueño. Si Dromux pasa a ser una sociedad, cada empresa tendría que autorizar de nuevo. Decidirlo antes del primer cliente real | Sesión 17 |
| H-V15 | P3 | Facturación | Al emitir, «El CUIT no es válido» no dice de quién es (cliente o empresa). Mejorar el mensaje en el próximo cambio de base. **Resuelto: 030 aplicado el 31/12** | Sesión 16 |
| H-V16 | P3 | Comisiones | La pantalla dice cuántas ventas quedaron sin vendedor, pero no cuáles: hay que abrirlas una por una. Agregar el listado en el próximo cambio de base. **Resuelto: 030 aplicado el 31/12** | Sesión 16 |
| H-V17 | P3 | Ventas | Si hubo una bonificación por nota de crédito y después devuelven una parte, se devuelve el precio entero hasta agotar lo que queda. Decidir si conviene en proporción; cambia también la nota de crédito | Decisión del dueño |
| H-V18 | P3 | Comisiones | Corregir el vendedor de una venta reasigna la parte del gerente según el equipo de hoy, no el del día de la venta. «Hipótesis» | Suelto |
| H-V19 | P3 | Stock | Cargar una cotización del dólar mientras se venden varios productos con costo en dólares podría cancelar una de las dos operaciones; no daña datos. «Hipótesis» | Suelto |
| H-V20 | P3 | Ventas | Anular una venta directa no anula sus remitos: la pantalla lo avisa, pero hay que hacerlo a mano | Suelto |
| H-V21 | P3 | Ventas | Quien cobra en el mostrador sin «ventas de todos» no puede anular un recibo con varios medios; y un vendedor puede ver en Cobranzas una venta ajena que no puede abrir. «Hipótesis» | Suelto |
| H-S01 | P3 | Stock | Al crear un material, un error puede mostrarse con «Fila 1:» adelante: el reemplazo de texto de `ItemEditor.jsx` perdió las barras invertidas. Solo afecta al mensaje | Suelto |
| H-C03 | P2 | Compras | Importes visibles sin permiso de costos en órdenes, recepciones, estadística y PDF («Solo consulta»). Incluye a H-011b | `planes/compras.md`, sesión 1 |
| H-C04 | P2 | Compras | Compras no puede ver Deudas y pagos: exige Finanzas | Sesión 1 |
| H-C06 | P2 | Compras | Cancelar una orden ignora borradores y anticipos; varios borradores quedan trabados | Sesión 2 |
| H-C07 | P2 | Compras | Órdenes de compra y de pago sin logo | Sesión 3 |
| H-C05 | P2 | Compras | No se pueden anular recepciones ni pagos confirmados | Sesiones 4 y 5 |
| H-C08 | P3 | Compras | Pago y cancelación a la vez (hipótesis); centavos impagables; 2 decimales; listas grandes; cotizaciones escritas sin pasar por función | Sesiones 1, 2, 5 y 6 |
| H-D02 | P3 | Compras | El operario crea pedidos y no puede cancelar los propios. Falta decidir | Compras |
| H-D03 | P2 | Ventas | Cobros venía por fecha y una venta vieja sin cobrar podía quedar oculta. **Resuelto: Ventas › Cobranzas ordena lo vencido primero (sesión 8, 29/12)** | Ventas |
| H-D04 | P2 | Finanzas | Un rol con Finanzas y sin Ventas no ve Cobros. Decidido: Cobros es de Ventas. **Resuelto: 021 aplicado el 29/12** | Ventas |
| H-D05 | P3 | Producción | Presentaciones muestra la lista completa, sin páginas | Suelto |
| H-D06 | P3 | Pantallas | Sin red, ¿Alcanza el stock? y Deudas y pagos no ofrecen «Reintentar»; el alta de ítem no da aviso general | Suelto |
| H-P01 | P2 | Producción | `create_production_plan`: el costo previsto del plan multiplica el costo por unidad de salida por la cantidad a cargar, sin el factor. Con factor 1,24 da 19 % de menos. No afecta órdenes, stock ni costo real | Fórmulas del cliente, sesión 4 |
| H-P02 | P2 | Producción | `post_production_run` y `complete_production_plan` ingresan la cantidad cargada sin aplicar el factor. Ninguna pantalla las usa, pero se pueden llamar con sesión: corregir o cerrar | Fórmulas del cliente, sesión 4 |
| H-P03 | P3 | Producción | El menú de la orden «Envasado y controles» edita los campos de observación, no los «Controles de la hoja» de Ajustes (se anotan a mano): el nombre confunde | Fórmulas del cliente, sesión 4 |
| H-S02 | P3 | Stock | Un material con stock 0 y mínimo 0 cuenta como «por acabarse»: recién cargada, «Colorear» avisa 161, productos incluidos (visto el 30/12) | Suelto |
| H-C01 | P3 | Compras | La pantalla antepone «dólar» al nombre del tipo de dólar: con «Dólar Venta Banco Nación» se lee «dólar Dólar Venta Banco Nación» | Suelto |
| H-S01 | P3 | Stock | `ItemEditor.jsx:258`: la limpieza del texto «Fila N» no funciona (expresión mal escrita) | Suelto |
| H-010 | P2 | Permisos | Precios y márgenes de Ventas miran el rol administrador, no un permiso; tampoco consultan si el módulo está contratado. **Resuelto: 021 aplicado el 29/12.** Superar el tope de descuento y reabrir presupuestos siguen solo para el administrador | Ventas |
| H-012 | P2 | Accesos | Si se habilitan invitaciones, exigir administrador y registrar el alta. En la base nueva no existen | Alta comercial |
| H-W01 | P2 | Sitio | No envía cabeceras de seguridad | Protecciones |
| H-003 | P2 | Base | Claves foráneas sin índice, medido en la base vieja. Medir con volumen antes de agregar | Lanzamiento |
| H-004 | P3 | Base | `rls_auto_enable` se puede ejecutar sin sesión; sin impacto observado | Protecciones |
| H-013 | P3 | Permisos | Todo miembro puede leer los permisos de otros roles; el operario ve precios de venta | Aceptado por ahora |

### H-V01: cómo se resolvió
- Se resolvió en la sesión 1 del plan de Ventas: la venta se crea primero y habilita solo su propio egreso, sin dar permisos de Stock.

## Observaciones menores
- Doble clic muy rápido en «Confirmar venta»: registra una sola venta, pero muestra el aviso dos veces.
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
| H-006 | Topes: fórmulas y remitos 500, compras 200. Ventas: 200 en la base desde el 028 (Mostrador también; «Nueva venta» sigue en 40). Órdenes de pago: 40 |
| H-007, H-009 | Usuarios y roles solo para el administrador, con historial |
| H-008 | Pantallas y permisos en un solo mapa (`aplicacion/mapa.js`), recorrido por rol el 22/12 |
| H-047b, H-O1, H-E1, H-048a | Costos con valor nulo, stock parcial, entrega reservada y escritura de Stock: corregidos o decididos entre el 24 y el 25/11 |
| H-UX1 a H-UX4 | Error dentro del diálogo, mensaje de conexión, diálogo propio en Roles y ayuda en panel |
| Concurrencia | Dos usuarios por el último stock y sobre la misma orden: entra uno (27/11). Faltan Ventas, Compras y pagos |
