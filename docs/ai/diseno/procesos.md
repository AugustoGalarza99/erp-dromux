# Fichas de proceso: Órdenes, Compras y Ventas

Escrita en la sesión 4 (22/12/2026, Opus) leyendo pantallas, funciones vigentes de `supabase/base_nueva/` y plantillas de rol. Es la norma para las sesiones 5, 8 y 9: dice qué pasos se muestran, qué botón va primero y quién puede usarlo.

- **Verificado** = leído en el código vigente. Lo visto además en el navegador se indica. Nada de esto se probó ejecutando operaciones en esta sesión.
- La pantalla no inventa permisos: usa los de las tablas, que son los que exige el servidor.
- «Módulo Stock» (`stock`) = tener esa acción en Stock actual, Movimientos **y** Remitos. No alcanza con una sola.
- Lo que dice «función nueva» no se hace en el rediseño.

## 1. Reglas comunes
1. **Lista a la izquierda, un detalle a la derecha** (`ListaDetalle`). Nunca todas las tarjetas abiertas. En celular se ve la lista **o** el detalle, con «Volver a la lista».
2. **La dirección recuerda dónde estás:** filtro y registro abierto van en la URL, y los enlaces de Inicio, campana y resúmenes llegan ya filtrados.
3. **Orden del detalle:** título con insignia → `Pasos` → `LoQueSigue` con **un** botón → datos → contenido → historial plegado.
4. **«Más acciones»** junta el resto, siempre en este orden: seguir trabajando, documentos, y al final lo que anula o elimina, separado. Nada desaparece: toda acción de hoy tiene lugar en estas tablas.
5. **Si la acción que sigue no le corresponde al rol,** `LoQueSigue` lo dice en palabras («Falta que Compras la reciba»), sin botón. Si está bloqueada por una condición, dice cuál y cómo resolverla.
6. **Cancelada y anulada no son pasos.** Se muestran con insignia roja y motivo; los pasos quedan apagados donde se cortó.
7. **Diálogo por pasos** cuando hay que revisar antes de confirmar: cargar → revisar → confirmar. Mientras guarda no se puede cerrar ni enviar dos veces, y un error se muestra dentro del diálogo.
8. **200+ filas:** resumen arriba, pendientes primero, buscador y páginas dentro del detalle.
9. **Las consultas y las claves de caché se mudan tal cual** al partir archivos. Los identificadores que evitan duplicar una operación (`request_id`) quedan junto a su formulario y no se regeneran al reintentar.

## 2. Órdenes de fabricación (sesión 5)

### Pasos
El sistema guarda `pendiente`, `en_proceso`, `terminada` y `cancelada`. Se muestran cuatro pasos; «Materiales» y «Fabricación» se deducen de lo entregado:

| Paso visible | Cuándo |
|---|---|
| En cola | `pendiente` |
| Materiales | `en_proceso` y queda algún material de la fórmula sin entregar completo (previsto − entregado + devuelto > 0,000001) |
| Fabricación | `en_proceso` y no queda ninguno |
| Terminada | `terminada` |

- Es una guía, no un control: el servidor deja terminar con menos material del previsto. Una devolución puede volver el paso a «Materiales»; es correcto.
- Filtros de la lista: **En cola, En fabricación (`en_proceso`), Terminadas, Canceladas**. No filtrar por «Materiales»: no es un estado guardado.
- No existen, y no se simulan: pausar, volver a la cola, editar una orden, cambiarle la fecha de entrega ni deshacer una terminada.

### Lo que sigue
Se evalúa de arriba hacia abajo; vale la primera que se cumple.

| Situación | Texto | Botón principal | Permiso |
|---|---|---|---|
| En cola o Materiales, con etapas sin terminar de las que depende | «Primero hay que fabricar *X*» | Ver etapa | `produccion_ordenes` ver |
| En cola o Materiales, falta stock de todo lo pendiente | «No hay stock de *N* materiales» | Ver faltantes | `produccion_reposicion` ver; si no, solo texto |
| En cola o Materiales | «Entregá *N* de *M* materiales» | **Entregar materiales** | con remito: `produccion_ordenes` crear + `stock` crear. De a uno (operario): `produccion_ordenes` editar + `stock_saldos` ver |
| Fabricación | «Los materiales están completos. Cuando termine, cargá cuánto salió» | **Terminar** | cualquiera de los dos anteriores |
| Terminada, granel con presentaciones y resto sin envasar | «Quedan *N* por envasar» | **Envasar** | `produccion_envasado` crear + `stock` crear |
| Terminada, lo demás | «Lista. Se sumó al stock» | ninguno | |
| Cancelada | motivo | ninguno | |

- La primera entrega inicia la orden sola. Por eso «Iniciar sin entregar» va en «Más acciones».
- Si falta stock de algunos materiales, el botón sigue siendo «Entregar materiales» y el texto avisa cuáles faltan.
- Hoy «Envasar» aparece en toda orden terminada (visto en el navegador). Pasa a depender de que el producto tenga presentaciones; si no se sabe todavía, va en «Más acciones».

### Más acciones
| Acción | Cuándo | Permiso y límites |
|---|---|---|
| Iniciar sin entregar | En cola | `produccion_ordenes` editar |
| Entregar un material suelto | En cola, en proceso | los de entregar; admite más de lo previsto; nota de 3 a 300 |
| Terminar con lo entregado | Materiales | igual que Terminar |
| Devolver material | En proceso; va en la fila del material o del historial | `produccion_ordenes` editar + (`stock` crear o `stock_saldos` ver); vuelve al mismo depósito y lote |
| Anular una entrega con remito | En proceso, sin devoluciones de esa entrega; va en el remito | `stock` crear y eliminar + `produccion_ordenes` editar; motivo de 5 o más |
| Envasado y controles | Todas menos canceladas | `produccion_ordenes` editar; el recuento es informativo, no mueve stock |
| PDF del proceso | Siempre | `produccion_ordenes` ver; sin costos |
| Cancelar orden | En cola o en proceso | `produccion_ordenes` **gestionar**; motivo de 5 a 300; antes hay que devolver todo lo entregado |
| Eliminar o archivar | Terminada, cancelada, o en cola sin movimientos ni etapas vivas | `produccion_ordenes` eliminar; el servidor decide si elimina o archiva |

Si «Cancelar» está frenado por materiales entregados, se muestra apagado con «Primero devolvé los materiales», no escondido.

### Diálogos
- **Nueva orden:** 1) producto, cantidad y depósito; 2) materiales y si alcanza, con la propuesta de etapas; 3) revisar. Crear reserva stock y no descuenta; se puede crear con faltantes. Fecha, observaciones y envasado previsto, plegados. Permiso: `produccion_ordenes` crear.
- **«Ya está fabricado»** (crea y termina en un paso) exige además `stock` crear y no admite etapas: es una opción del paso 3, no un botón en la pantalla.
- **Entregar materiales:** los pendientes ya cargados con depósito y lote asignados; hasta 500 renglones; revisar y emitir remito. Operario: un material por vez y solo de la fórmula o ya entregados.
- **Terminar:** 1) cuánto salió, y lote si el producto los usa; 2) lo usado y los sobrantes; 3) revisar. Tiene que haber al menos un material entregado, aunque sea en el propio cierre. Motivo de 5 o más si cambia lo producido o lo usado. Hasta 300 ajustes.
- **Envasar:** 1) unidades por presentación; 2) merma y destino; 3) revisar. Se puede hacer en varias veces. Envasado + merma no supera lo que salió.

### Casos especiales
- **Etapas (familia):** la orden madre y una orden por cada semielaborado. En la lista ocupan **una sola fila**, la madre, con «2 de 3 etapas»; se despliega. En el detalle, las etapas van arriba de los materiales, en orden de fabricación, cada una con su paso y «Ver etapa». El buscador encuentra también las etapas; se conserva «Ver sueltas».
- Cada etapa fabrica la cantidad completa que pide la madre. Se puede terminar la madre con etapas sin terminar: avisar antes de confirmar.
- **Cancelar una familia:** cancela la madre y solo las etapas en cola sin movimientos; las ya trabajadas siguen activas. El diálogo tiene que nombrar unas y otras. Si la madre ya está cerrada, la misma acción resuelve las etapas que quedaron en cola.
- **Merma de envasado:** se carga al envasar, no al terminar. La diferencia al terminar es «salió menos», con motivo.
- **Anular envasado:** en Producción › Envasado. `produccion_envasado` eliminar + `stock` crear, motivo de 5 o más; no se puede si ya se usaron esas unidades.
- **Desde un plan:** terminar o cancelar la orden termina o cancela el plan. Mostrar «Viene del plan…».
- **PDF:** toma los procesos de la fórmula vigente, no de la versión con que se creó la orden.
- **Cantidades de los filtros:** el servidor entrega las familias activas primero y como mucho 70 familias (menos de 250 órdenes). «Terminadas» y «Canceladas» son **recientes**: escribirlo así y no mostrarlas como total.

### Qué ve el operario
| Puede | No puede |
|---|---|
| Ver órdenes y etapas, iniciar, entregar de a un material, devolver, terminar, cargar controles, PDF | Crear, cancelar, eliminar, emitir o anular remitos, envasar, ver costos |

En una orden terminada no le aparece «Envasar»: el texto es «Falta envasar *N*», sin botón. Confirmado en el navegador: hoy ve «Iniciar» y «Entregar insumo» y no ve costo.

### Fila de la lista
Número y producto · cantidad · paso (insignia) · fecha de entrega (roja si está atrasada) · «faltan *N* materiales» · etapas. Orden: atrasadas, en fabricación, en cola; dentro de cada grupo, por fecha.

## 3. Compras (sesión 8)
**Antes:** H-C01 (no se reciben las líneas 100 a 200) y H-C02 (el rol compras no puede recibir) tienen que estar resueltos.

### Pedido del equipo
Pasos: **Pedido → Respondido**. Guardado: `pendiente`, `ordenado`, `rechazado`, `cancelado`.

| Estado | Quién mira | Lo que sigue | Permiso |
|---|---|---|---|
| Pendiente | Compras | **Convertir en compra**. Más acciones: Rechazar, con motivo de 5 a 500 | convertir: `compras_pedidos` gestionar + `compras_ordenes` crear; rechazar: `compras_pedidos` gestionar + editar |
| Pendiente | Quien lo pidió | «Compras todavía no respondió». Más acciones: Cancelar | cancelar: solo el propio, `compras_pedidos` editar |
| Ordenado | Todos | «Se compró en la orden Nº…». Ver orden | `compras_ordenes` ver; si no, solo texto |
| Rechazado | Todos | motivo | |

- Sin «gestionar», cada uno ve solo sus pedidos. El operario puede crear pero la plantilla no le da cancelar: no mostrarle el botón.
- Las líneas escritas a mano no pasan a la orden: avisarlo antes de convertir y dejar el texto a la vista.
- Si se cancela la orden, el pedido sigue «ordenado»: mostrar el estado de la orden al lado.

### Orden de compra
Pasos: **Pedida → Llegó una parte → Recibida**. Guardado: `abierta`, `parcial`, `recibida`, `cancelada`.

| Estado | Lo que sigue | Más acciones |
|---|---|---|
| Abierta | **Recibir mercadería** | PDF, Cancelar orden |
| Parcial | «Faltan *N* líneas». **Recibir lo que falta** | PDF, Ver recepciones, Cancelar lo pendiente |
| Recibida | «Recibida completa». Ver deuda, si tiene `compras_cuentas` ver | PDF, Ver recepciones |
| Cancelada | sin botón; lo recibido queda en stock | PDF, Ver recepciones |

| Acción | Permiso y límites |
|---|---|
| Crear | `compras_ordenes` crear; 1 a 200 líneas; proveedor activo con precio cargado; no se edita después |
| Recibir | `compras_ordenes` crear + módulo Stock crear (y hoy la pantalla pide además Stock ver); un depósito por recepción; lote si el material los usa; no más que lo pendiente; nota de 3 a 430 |
| Cancelar | `compras_ordenes` editar; el servidor no pide motivo |

- **Recepción parcial:** barra «3 de 8 líneas», las pendientes primero y lo recibido plegado. Cantidades propuestas = lo pendiente; se baja a 0 lo que no llegó.
- **No hay anular recepción** (H-C05): decirlo antes de confirmar («Después no se puede anular»).
- **Cancelar con anticipos o pagos en borrador** no los toca (H-C06): avisarlo en el diálogo.
- Los importes siguen a la vista de quien abre Órdenes de compra (H-C03, H-011b). No cambiarlo en la sesión de diseño.

### Pago a proveedor
Pasos: **Borrador → Pagado**; `cancelado` aparte. Lo que sigue en borrador: **Confirmar pago** (`finanzas` crear + `compras_cuentas` ver). Más acciones: PDF, Anular borrador (`finanzas` editar). Un pago confirmado no se anula: decirlo antes. De 1 a 40 órdenes, fecha no futura, hasta el saldo; se puede adelantar plata antes de recibir. La plantilla de compras no tiene Finanzas (H-C04).

## 4. Ventas y cobros (sesión 9)

### Cotización (Ventas › Pedidos, vista Cotizaciones)
Pasos: **Cotización → Pedido → Entrega**. Guardado: `abierto`, `aceptado`, `rechazado`, `cancelado`; «vencida» sale de la fecha.

| Estado | Lo que sigue | Más acciones |
|---|---|---|
| Abierta | **El cliente aceptó: pasar a pedido** | PDF, Duplicar, Aceptada sin pedido, Rechazada, Cancelar |
| Vencida | **Ver precios y pasar a pedido** (precios de hoy) | PDF, Duplicar, Rechazada, Cancelar; aceptar con el precio anterior, solo administrador |
| Aceptada sin pedido | **Pasar a pedido** | PDF, Duplicar; Reabrir, solo administrador |
| Con pedido | Ver el pedido | PDF, Duplicar |
| Rechazada o cancelada | sin botón | PDF, Duplicar; Reabrir, solo administrador |

### Pedido (cambio 022)
Pasos: **Cotización → Pedido → Entrega** (sin «Cotización» si no hubo). Guardado: `por_autorizar`, `confirmado`, `entregado`, `cerrado`, `rechazado`, `cancelado`; «Entregado en parte» sale de lo entregado.

| Situación | Lo que sigue | Permiso |
|---|---|---|
| Espera autorización | **Autorizar** / No autorizar | `ventas_autorizaciones` |
| Confirmado con faltantes y fórmula | **Fabricar lo que falta** | `produccion_ordenes` crear |
| Confirmado con algo para salir | **Entregar** (lleva a la vista Entregas) | `ventas_entregas` crear |
| Entregado o cerrado | sin botón; abajo, las entregas | |
| Entrega hecha | PDF, Quién recibió, Devolver o anular | `ventas_entregas`; devolver, `ventas_pedidos` gestionar |

Más acciones: duplicar como cotización, PDF de la cotización, ver órdenes, dar de baja lo apartado (quien autoriza) y cancelar con motivo. Un pedido no se edita.

### Venta
No guarda estado. En vez de pasos se muestran **dos avances**, que son independientes:
- **Cobro:** sin cobrar, cobrada en parte, cobrada.
- **Entrega con remito:** sin remito, en parte, completa. El stock ya se descontó al registrar.

| Situación | Lo que sigue | Permiso |
|---|---|---|
| Queda por cobrar | **Registrar cobro** | `finanzas` crear + `ventas` ver; la lista de cobros pide además `finanzas` ver |
| Cobrada y sin remito completo | **Hacer remito** | `ventas` ver + módulo Stock ver y crear |
| Devolución con plata a favor | **Devolver dinero** | `finanzas` crear y ver + `ventas` editar; hasta el saldo a favor |
| Nada pendiente | «Cobrada y entregada» | |

Si quien mira no puede cobrar, la acción que sigue es el remito.

| Más acciones | Permiso y límites |
|---|---|
| Hacer remito o registrar cobro (el que no quedó primero) | los de arriba |
| Devolución parcial | `ventas` editar + `stock` crear; motivo de 5 a 300 |
| Anular venta | igual, por todas las cantidades que quedan |
| Anular un cobro | `finanzas` editar; motivo de 5 o más; no si ya se devolvió dinero |

- **Registrar venta:** `ventas` crear + módulo Stock crear; 1 a 40 productos sin repetir; descuenta stock en el acto. Cobrar en el momento pide `finanzas` crear y ver. Diálogo por pasos: cliente y productos → cobro → revisar.
- **Anular o devolver:** por cada línea hay que elegir si la mercadería vuelve al stock, y hoy arranca en «no vuelve». Mostrar la elección en la revisión con palabras («3 vuelven al stock, 2 no»). No anula los remitos emitidos: avisarlo.
- **Una venta anulada** no admite remitos ni cobros: insignia y sin botón principal.
- **Permisos (cambio 021):** alcanza con `ventas_pedidos` crear; no hace falta Stock. Sin el módulo Stock no se piden depósito ni lote.

## 5. Cómo se parten los archivos
Decidido: se parte **dentro de la sesión que rediseña esa pantalla**, no antes. El archivo principal conserva nombre y dirección; las partes nuevas nacen en español, en la misma carpeta. Cada parte menor a unas 300 líneas. Primero mover sin cambiar nada y comprobar; después rediseñar.

| Archivo (sesión) | Queda con | Partes nuevas |
|---|---|---|
| `ProductionOrdersPage.jsx`, 1.033 (5) | parámetros de la dirección, filtros, lista y detalle elegido | `usarOrdenes.js` (consultas y actualización), `ListaOrdenes.jsx` (usa `JobFamilies`), `NuevaOrden.jsx` (alta, etapas y «ya fabricado»), `FabricacionesAnteriores.jsx` |
| `ProductionJobCard.jsx`, 927 (5) | se reemplaza por `DetalleOrden.jsx`: pasos, lo que sigue y secciones | `situacionOrden.js` (paso, pendientes y acción que sigue; sin React, con prueba), `accionesOrden.js` (qué puede cada permiso), `EntregarMaterial.jsx`, `DevolverMaterial.jsx`, `CancelarOrden.jsx`, `HistorialMateriales.jsx`. `FinishJobDialog` y `EnvasarDialog` siguen aparte |
| `DeliveryNoteComposer.jsx`, 720 (5 la parte de producción; 7 el resto; 9 la de venta) | en la 5 queda para materiales, productos y venta | `RenglonRemito.jsx` (el `LineEditor`), `RemitoProduccion.jsx` (5), `RemitoStock.jsx` (7), `RemitoVenta.jsx` (9), `RevisionRemito.jsx`. Al terminar la 9 se elimina |
| `ItemEditor.jsx`, 738 (7) | carga, guardado y aviso de cambios sin guardar | `ElegirDeLista.jsx` (`SelectCatalog`), `DatosBasicos.jsx`, `DatosAvanzados.jsx` (plegado), `ExistenciasItem.jsx`, `EstadoItem.jsx`; `ItemCostFields` sigue |
| `PurchaseOrdersPage.jsx`, 661 (8) | parámetros de la dirección, filtros, lista y detalle | `NuevaCompra.jsx` con `usarPreparacionCompra.js` (sugeridos, pedido y proveedor), `ElegirProveedor.jsx`, `DetalleCompra.jsx`, `CancelarCompra.jsx`; `ReceiveOrderPanel` y `PurchaseLinesEditor` siguen |

Cuidados:
- `usarOrdenes.js` conserva las ~20 actualizaciones de caché que hoy hace `refresh()`; si falta una, otra pantalla queda con datos viejos.
- `RemitoProduccion` mantiene la propuesta de depósito y lote según lo asignado, y el depósito de la orden para materiales de stock infinito.
- Direcciones que tienen que seguir andando. Órdenes: `?job=`, `?plan=`, `?new=1&product=&quantity=`. Compras: `?new=1`, `supplier`, `suggested`, `item`, `quantity`, `request`, `order`, `status`.

## 6. Piezas que faltan
Se crean en la sesión 5, en `compartido/componentes/`, y se muestran en `/piezas`.

| Pieza | Para qué |
|---|---|
| `MasAcciones` | botón con menú: grupos, opción apagada con motivo, teclado y Escape. **Imprescindible**: sin ella no se cumple la regla 5 de la guía |
| `Dialogo` ampliado | `ocupado` (no se cierra mientras guarda), `ancho` (con tablas) y pasos internos |
| `Pasos` ampliado | proceso cortado (cancelada) |
| `ListaDetalle` ampliada | en celular, lista o detalle, no uno debajo del otro |
| `Avance` | «3 de 8» con barra: etapas, materiales y recepción |

## 7. Revisión de las sesiones 1 a 3
**Resultado: el rumbo es correcto y no hay que rehacer nada.** Navegador, 22/12/2026, administrador y operario reales en «Empresa de prueba».

Cumple: una sola navegación; nombre una vez; ayuda a pedido; hasta 6 pestañas; colores solo en `variables.css`; tres cortes; sin letras en px; hojas solo desde `main.jsx`; entre 4 y 7 superficies de vidrio (tope 8); sin desborde en Inicio y los cuatro resúmenes a 375, 768, 1024 y 1440 px; operario sin costos en Órdenes; sin errores de consola nuevos.

| # | Desvío | Qué se hace |
|---|---|---|
| 1 | Inicio decía «cambiá la fecha de entrega», algo que el sistema no permite | **Corregido en esta sesión** (solo texto) |
| 2 | Los enlaces filtrados a Órdenes de compra llegan sin filtro, y «Recibidas en parte» usa además un valor que no existe. Ya pasaba en la 1.0.9 | H-D01; a más tardar en la 8 |
| 3 | «En fabricación», «En cola» y «Atrasadas» del Resumen llevan a la misma lista sin filtrar | Sesión 5: Órdenes acepta `?estado=` y `?atrasadas=1`, y se ajustan esos enlaces |
| 4 | El Inicio del operario muestra tres candados de plata y ninguna acción, aunque puede fabricar y pedir materiales | Sesión 5: sumar a «Empezar algo» «Ver órdenes» y «Pedir un material»; si las tres cifras están bloqueadas, no mostrar la tira |
| 5 | «Nueva venta» y «Nuevo remito» miran un permiso y el servidor exige también Stock crear; «Nuevo remito» y «Entrada de stock» no abren el alta | Sesiones 7 y 9 |
| 6 | «Compras demoradas» cuenta abiertas y parciales, pero enlaza solo a abiertas; cuenta las primeras 25 de cada una | Sesión 8 |
| 7 | Resumen de Stock: «Movimientos de hoy» como cifra y como lista | Sesión 7: queda la lista |
| 8 | `piezas.css` con una regla por línea, y dos `!important` en `marco.css` | Sesión 11 |

Siguen con textos viejos, como estaba previsto, las pantallas de las sesiones 5 a 10 («insumo», «Procesos activos», «En proceso»).

No visto: estados de error y de carga; roles compras y vendedor (no existen en «Empresa de prueba»); tablet física; la fluidez de las animaciones (el navegador de prueba corre en segundo plano).
