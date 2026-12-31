# Guía visual de Dromux ERP

Norma para toda pantalla nueva o modificada. Los valores exactos y el CSS de referencia están en `muestra.html` (misma carpeta); desde la sesión 1 pasan a `src/compartido/estilos/` y manda el código. No copiar valores en otro documento.

Estado: APROBADA por el propietario el 22/12/2026 (D-015).

## Idea rectora
Un tablero claro sobre una luz suave que toma el color del módulo. El vidrio es el marco; el trabajo se hace sobre blanco. La pantalla siempre contesta tres cosas: dónde estoy, para qué sirve esto y qué hago ahora.

## 1. Reglas contra la confusión (mandan sobre lo estético)
1. **Una navegación.** Menú lateral = módulos, y cada uno despliega sus pantallas (pedido del dueño, 22/12/2026). En computadora no hay pestañas de módulo; hasta 820 px, donde el menú está escondido, sí. Las dos salen de `mapa.js`: nunca una lista aparte.
2. **El nombre se dice una vez.** En computadora, título = módulo › pantalla. Hasta 820 px, título = módulo y pestaña activa = pantalla. Debajo, una frase que dice para qué sirve. Sin migas, sin etiqueta en mayúsculas arriba del título, sin repetir el nombre en una tarjeta.
3. **Un dato, un dueño.** Cada dato se ve completo en una sola pantalla (tabla del punto 2). En las demás, como mucho, una línea con enlace.
4. **Una cifra aparece una vez por pantalla.** Si está en la tira de datos, no se repite como aviso ni como lista.
5. **Una acción principal por pantalla**, siempre arriba a la derecha. En un detalle, la principal es «lo que sigue». El resto va en «Más acciones».
6. **El proceso se ve.** Lo que tiene etapas (orden de fabricación, orden de compra, pedido, presupuesto, venta) muestra los pasos, el actual y qué hacer. Pasos, botón que sigue y permisos de Órdenes, Compras y Ventas: `procesos.md`.
7. **La ayuda se pide.** Botón «?» que abre un panel lateral. No hay paneles de ayuda fijos en la pantalla.
8. **Máximo seis pestañas por módulo.** Una función nueva entra primero como vista dentro de una pantalla existente.

## 2. Dueño de cada dato
| Dato | Pantalla dueña | Dónde se permite un resumen de una línea |
|---|---|---|
| Faltantes y reposición | Producción › Faltantes | Inicio; Resumen de Producción; Resumen de Compras (solo lo que se compra) |
| Órdenes de fabricación por estado | Producción › Órdenes (filtros con cantidad) | Resumen de Producción; Inicio solo si hay atrasadas |
| Próximas entregas | Producción › Resumen | ninguna |
| Existencias y mínimos | Stock › Stock actual | Resumen de Stock |
| Movimientos | Stock › Movimientos | Resumen de Stock (solo hoy) |
| Mercadería por recibir | Compras › Órdenes de compra | Resumen de Compras; Inicio |
| Deuda con proveedores | Compras › Deudas y pagos | Resumen de Compras |
| Por cobrar | Ventas › Cobranzas | Inicio |
| Saldo de cuentas | Finanzas › Caja y bancos | Inicio |
| Ganancia y margen | Finanzas › Rentabilidad (administrador) | ninguna |
| Avisos | Campana | ninguna |

## 3. Nombres
Escritos como habla el cliente: sustantivo corto en la pestaña, frase con verbo debajo. Un mismo concepto usa la misma palabra en menú, título, botón, aviso, PDF, guía y permisos.

| Hoy | Nombre nuevo | Frase |
|---|---|---|
| Resumen de producción | Producción › Resumen | Cómo viene la fábrica hoy. |
| Órdenes de fabricación | Producción › Órdenes | Cada trabajo de fabricación: en qué paso está y qué sigue. |
| Planificación + ¿Alcanza el stock? | Producción › Planificar | Prepará qué vas a fabricar y comprobá si alcanza el stock. |
| Pronóstico y reposición | Producción › Faltantes | Qué se está por acabar y si conviene comprarlo o fabricarlo. |
| Fórmulas | Producción › Fórmulas | Qué materiales lleva cada producto y en qué cantidad. |
| Envasado + Envases y presentaciones | Producción › Envasado | Repartí lo fabricado en sus presentaciones. |
| Estadística de producción | Reportes › Producción | Cuánto se fabricó por mes o por semana. |
| Resumen de stock | Stock › Resumen | Qué falta y qué se movió hoy. |
| Stock por depósito | Stock › Stock actual | Cuánto hay de cada cosa y en qué depósito. |
| Todos los ítems + Materias primas + Productos | Stock › Materiales y productos | El catálogo: todo lo que comprás, fabricás y vendés. |
| Movimientos | Stock › Movimientos | El historial de cada entrada y salida. |
| Remitos de entrega | Stock › Remitos | Entregas de mercadería con su comprobante. |
| Resumen de ventas | Ventas › Resumen | Cómo vienen las ventas del mes. |
| Presupuestos | Ventas › Pedidos (vistas Pedidos y Cotizaciones) | De la cotización al pedido: qué pidió cada cliente y qué falta. |
| Registrar venta | Ventas › Ventas | Registrá una venta y consultá las anteriores. |
| Clientes | Ventas › Clientes | Los datos de cada cliente. |
| Listas de precios | Ventas › Precios | Cuánto cobrás cada producto en cada lista. |
| Comisiones | Ventas › Vendedores | Cuánta comisión le toca a cada uno y qué falta pagar. |
| Resumen de compras | Compras › Resumen | Qué esperás recibir y qué hay que responder. |
| Pedidos internos | Compras › Pedidos del equipo | Lo que tu gente pide que se compre. |
| Órdenes de compra | Compras › Órdenes de compra | Lo que le pediste a cada proveedor y lo que ya llegó. |
| Proveedores | Compras › Proveedores | Quién te vende cada material y a qué precio. |
| Compras y cuentas | Compras › Deudas y pagos | Lo que le debés a cada proveedor y lo que ya pagaste. |
| Cuentas por cobrar / Cobros a clientes | Ventas › Cobranzas | Quién te debe, qué está vencido y sus recibos. |
| Tesorería | Finanzas › Caja y bancos | Cuánta plata hay en cada cuenta y cómo se movió. |
| Rentabilidad y precios | Finanzas › Rentabilidad | Cuánto ganás con cada producto y cada venta. |
| Resumen por período | Reportes › Por período | Ventas, compras y producción entre dos fechas. |
| Unidades + Categorías + Depósitos | Ajustes › Listas básicas | Depósitos, unidades y categorías que usa todo el sistema. |
| Documentos de producción | Ajustes › Documentos | Cómo se ven tus PDF: logo, códigos y controles. |
| Usuarios, Roles y permisos, Archivados | igual | ver `muestra.html` |

Palabras fijas: *material*, *producto*, *orden de fabricación*, *entregar materiales*, *envasar*, *atrasada* (no «fuera de plazo»), *en cola*, *en fabricación*, *terminada*, *por cobrar*, *le debés*. Evitar: ítem, consumo registrado, disponibilidad, reposición, gestionar, espacio de trabajo.

## 4. Vidrio
- Solo en lo que flota: menú lateral, pestañas, botones de la barra superior, diálogos y panel. Nunca en tarjetas, filas, tablas ni campos.
- Donde hay que leer (diálogo, panel, menú en celular) se usa `--vidrio-denso`.
- Máximo ocho superficies con `backdrop-filter` a la vez; más que eso traba las tablets.
- Con «reducir transparencia» del equipo activado, el vidrio pasa a blanco.

## 5. Color
- Un acento por módulo (D-005) en `--acento`; `--acento-suave` y `--acento-medio` se calculan solos. Ningún módulo define colores propios.
- Verde, ámbar y rojo solo para estados, siempre con palabra. El rojo se reserva para lo urgente o destructivo.
- Prohibido escribir un color hexadecimal fuera de `variables.css`.
- Contraste mínimo 4,5:1. Medido el 22/12/2026: acentos sobre blanco de 5,0 a 10,4 y sobre su fondo suave de 4,5 a 8,9; estados de 6,5 a 6,7. El degradado de los botones va del acento hacia más oscuro: hacia más claro, naranja y verde bajan a 4,3.

## 6. Letra, espacio y forma
- Manrope para títulos y cifras; DM Sans para el resto; alojadas en el proyecto. Cinco tamaños (`--t-*`), mínimo 12 px y solo para insignias; texto de trabajo 14 px.
- Cifras tabulares y alineadas a la derecha en tablas. Sin etiquetas en mayúsculas espaciadas.
- Espacios `--e1` a `--e7`. Radios: control, tarjeta, panel y píldora. Sombras: tres niveles.
- Los datos principales van en una tira dividida (`Datos`), no en cuatro tarjetas sueltas. No meter tarjetas dentro de tarjetas.
- Controles de 44 px de alto. Cortes de pantalla: 1100, 820 y 560 px, ninguno más.

## 7. Movimiento
| Momento | Qué pasa | Duración |
|---|---|---|
| Cambio de pestaña | La marca de color se desliza hasta la nueva | 320 ms |
| Cambio de módulo | El color de fondo y del acento se funden | 320 ms |
| Entrada de pantalla | Los bloques suben 10 px y aparecen, con 50 ms entre uno y otro (tres como máximo) | 320 ms |
| Carga | Silueta con brillo y la forma de lo que viene; nunca pantalla vacía ni «Cargando…» | hasta que llegan los datos |
| Panel y menú de celular | Se deslizan, siempre opacos | 220 ms |
| Menú lateral | Las pantallas del módulo se despliegan; angosto, salen en un panel flotante | 220 y 140 ms |
| Diálogo | Aparece desde escala 0,98 | 220 ms |
| Botón y fila | Responden al pasar y al presionar | 140 ms |

- Solo `transform`, `opacity` y color. Única excepción: el alto del submenú lateral (seis filas como máximo). No animar filas de listas largas ni refrescos automáticos: solo la primera entrada.
- Los datos no esperan a la animación. En la muestra la carga es simulada; en el sistema la silueta aparece solo si los datos tardan más de 150 ms.
- `prefers-reduced-motion` apaga todo.

## 8. Piezas (`src/compartido/componentes/`)
`Pantalla`, `Pestanas`, `Vistas` (subvistas dentro de una pantalla), `Boton`, `Datos`, `Tarjeta`, `Fila`, `Insignia`, `Pasos`, `LoQueSigue`, `ListaDetalle`, `Tabla`, `Filtros`, `Campo`, `Dialogo`, `PanelAyuda`, `Pendientes` (lo que hay que resolver; se arma en `src/compartido/pendientes/`), `Esqueleto`, `Vacio`, `AvisoError`. `MasAcciones` (el resto de las acciones) y `Avance` (hecho de total) se crearon en la sesión 5; `Paginas` (anterior y siguiente en listas paginadas), en la 7.
- Sus clases llevan el prefijo `dx-` (para no chocar con las viejas) y su CSS está en `componentes/piezas.css`. Se ven todas en `/piezas` (solo en desarrollo).
- La base nueva alcanza a lo que esté dentro de `.dx` y al marco (`componentes/marco.css`). El contenido de cada pantalla la toma cuando se rediseña.
- Nombre, frase, permisos y ayuda de cada pantalla están en `src/aplicacion/mapa.js`. Los botones de la cabecera van con `Acciones`; las subvistas, con `ConVistas`.
- Ningún componente importa hojas de estilo: las de controles y pantallas que todavía no son piezas van en `estilos/capas.css` (capa `base`) y las nuevas se importan en `main.jsx`, fuera de la capa.
- Antes de escribir CSS en un módulo, buscar la pieza. Si falta, se crea en compartido y se agrega a esta lista.
- Toda pieza contempla: normal, encima, foco, presionado, deshabilitado, cargando, vacío y error.
- Un módulo solo puede tener CSS para algo que ninguna pieza cubre, con prefijo del módulo.

## 9. Datos en pantalla
- Dinero, cantidades y fechas salen de `src/compartido/utilidades/formato.js`. Prohibido redefinir `money`, `ars`, `quantity` o `today` en una pantalla.
- Vacío: qué es esto y botón para crear el primero. Error: qué pasó y cómo seguir.
- Listas largas: D-007 (200+ filas, buscador, filtros, urgentes primero, páginas).
- Sin permiso o fuera del plan: candado con explicación, como hoy. El operario no ve costos.

## 10. Control antes de cerrar una pantalla
- [ ] En cinco segundos se entiende para qué sirve y qué hacer.
- [ ] Ninguna cifra, nombre o lista repetida (puntos 1 y 2).
- [ ] Una sola acción principal.
- [ ] Sin colores, tamaños ni sombras fuera de las variables; sin `!important`.
- [ ] Vacío, carga, error, sin permiso y 200+ filas vistos en el navegador.
- [ ] 375, 768, 1024 y 1440 px sin desborde; teclado y foco visible.
- [ ] La lógica, los permisos y las consultas quedaron iguales, o el cambio está anotado aparte.
