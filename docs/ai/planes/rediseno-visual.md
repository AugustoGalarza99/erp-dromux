# Plan maestro: orden visual y experiencia de uso — CERRADO el 22/12/2026

Sesiones 0 a 12 terminadas. Queda como consulta: la norma vigente es `../diseno/GUIA_VISUAL.md`. Publicación en `planes/publicar-1.4.0.md`.

Objetivo: que cualquier persona entienda cada pantalla sin explicación, con un diseño elegante y único, sin perder ninguna función. Norma visual: `../diseno/GUIA_VISUAL.md`. Referencia navegable: `../diseno/muestra.html`.

## 1. Diagnóstico (medido en el código de la 1.0.9)

### Por qué confunde
| Problema | Evidencia |
|---|---|
| Dos navegaciones con lo mismo | Las 24 pantallas de Stock, Producción, Ventas y Compras están en el menú lateral y otra vez como pestañas; los nombres no siempre coinciden («Estadística de producción» / «Estadística», «Registrar venta» / migas «Ventas») |
| El nombre se repite | En una pantalla de módulo se lee en menú, migas, etiqueta, título y pestaña |
| Demasiadas pestañas | Producción tiene 9 |
| Nombres parecidos | «Envases» y «Envasado»; «Stock por depósito», «Todos los ítems», «Materias primas» y «Productos»; «Cuentas por cobrar» se titula «Cobros de clientes» |
| El mismo faltante en varios lados | Inicio (decisión y avisos), campana, Resumen de Producción (decisión y lista), Resumen de Compras (dato, decisión y lista) y Reposición |
| La misma cifra dos veces en una pantalla | Resumen de Producción: «Fuera de plazo» y «Planes sin lanzar» como dato y como decisión. Inicio: «Por cobrar» como decisión y como dato |
| Ayuda por todos lados | Guía fija arriba de cada módulo, descripción larga, «Cómo se conecta todo» y Guía de uso |
| La orden de fabricación no guía | Hasta 7 botones a la vez; ninguno dice qué paso sigue |
| Finanzas, Reportes y Ajustes sin pestañas | Se manejan distinto que el resto |

### Qué se repite en el código
- 36 hojas y 5.739 líneas de CSS: 638 colores distintos, 50 sombras, 33 tamaños de letra y 26 cortes de pantalla.
- La misma tarjeta resuelta varias veces: `mod-card`, `stock-card`, `production-card`, `purchase-card`, `sales-card`, `finance-card`, `settings-card`, `home-panel`.
- `StockShell` copia a `ModuleShell`. Los cuatro resúmenes copian el bloque «Para decidir hoy»; Inicio tiene su propia versión.
- Dinero, cantidades y fechas se formatean con unas 20 funciones locales repetidas.
- 105 clases sin uso aparente. Verificar una por una: algunas se arman en el código (`mod-*`, `po-status-*`, `is-*`, `pr-*`).
- Nombre, ruta y permiso de cada pantalla escritos hasta en tres lugares: `navConfig.js`, el marco del módulo y `App.jsx`. En Stock no coinciden: las pestañas miran `stock` y el menú y la ruta miran `stock_saldos`, `stock_movimientos` y `stock_remitos`. Un rol puede ver una pestaña que no abre, o no ver una que sí.

### Qué está bien y se conserva
Color por módulo (D-005), letras, bordes redondeados y fondo claro (D-012), candados con explicación, buscador Ctrl+K, permisos en el servidor, carga de pantallas bajo demanda.

## 2. Cómo se hace sin romper nada
- **El CSS viejo queda en una capa** (`@import '…' layer(anterior)`) y el nuevo fuera de ella: el nuevo gana siempre y cada módulo se pasa cuando le toca. Comprobado con el Vite del proyecto. Dos cuidados: quitar los 59 `import '*.css'` sueltos de los componentes (si no, la hoja entra también fuera de la capa) y revisar los `!important` viejos (dentro de una capa le ganan al CSS nuevo).
- **Direcciones y permisos no cambian.** Cambian los textos. Las pantallas unidas dejan una redirección desde la dirección anterior.
- **Al unir pantallas, cada vista conserva su permiso.** La pestaña aparece si el rol tiene al menos uno.
- **Nada de lógica en estas sesiones**: stock, costos, consultas y base quedan como están. Un error encontrado se anota en `../HALLAZGOS.md` y se corrige aparte.
- Los nombres en Roles y permisos vienen de la base. Se traducen en el frontend por recurso; no hace falta SQL.
- Una rama por sesión y publicación por tandas (sección 5).

## 3. Hoja de ruta
Una sesión = un lote que termina probado. Opus analiza y revisa; Sonnet ejecuta.

| # | Sesión | Modelo | Resultado | Estado |
|---|---|---|---|---|
| 0 | Análisis, muestra y plan | Opus | Este plan, la guía y la muestra | Cerrada el 22/12/2026 (D-015) |
| 1 | Cimientos | Sonnet | Variables, letras propias, capa, piezas y formatos | Cerrada el 22/12/2026 |
| 2 | Marco y navegación | Sonnet | Menú, pestañas, nombres, ayuda y animaciones en todo el sistema | Cerrada el 22/12/2026 |
| 3 | Inicio y resúmenes | Sonnet | Sin información repetida | Cerrada el 22/12/2026 |
| 4 | Revisión y diseño de procesos | Opus | Revisión de 1 a 3 y ficha de Órdenes, Compras y Ventas | Cerrada el 22/12/2026 |
| 5 | Producción: Órdenes | Sonnet | Lista, detalle, pasos y «lo que sigue» | Cerrada el 22/12/2026 |
| 6 | Producción: el resto | Sonnet | Planificar, Faltantes, Fórmulas y Envasado | Cerrada el 22/12/2026 |
| 7 | Stock | Sonnet | Cinco pantallas y sus altas | Cerrada el 22/12/2026 |
| 8 | Compras | Sonnet | Cinco pantallas | Cerrada 22/12 (falta probar otros roles) |
| 9 | Ventas y Finanzas | Sonnet | Ocho pantallas | Cerrada (22/12) |
| 10 | Ajustes, Reportes, ingreso y ayuda | Sonnet | Módulos restantes, guía y manual con los nombres nuevos | Cerrada (22/12) |
| 11 | Limpieza | Sonnet | Capa vieja eliminada, sin código repetido | Cerrada (22/12) |
| 12 | Auditoría final | Opus | Recorrido completo por rol y lista de correcciones | Cerrada (22/12); falta la prueba con el cliente y tablet física |

### Sesión 1: Cimientos (Sonnet)
1. `src/compartido/estilos/`: `variables.css`, `base.css`, `movimiento.css` y `anterior.css` (importa las hojas viejas en el mismo orden de `modulos.js` + `main.jsx`, todas en la capa). Quitar los imports sueltos.
2. Letras en `public/fuentes/` (solo los pesos usados); quitar el pedido a Google.
3. Piezas de la guía, sección 8, con el CSS de `muestra.html`.
4. `utilidades/formato.js`: dinero, cantidad, fecha, fecha y hora, porcentaje y hoy. Todavía no reemplaza a las locales.
5. Página de piezas visible solo en desarrollo (`/piezas`) con todos los estados.

Listo cuando: el sistema se ve **igual que antes** (comparar capturas de 10 pantallas), `/piezas` muestra todo, compila y pasa `base:frontend`.

### Sesión 2: Marco y navegación (Sonnet)
1. Un solo mapa de pantallas (`src/aplicacion/mapa.js`): ruta, nombre, frase, ícono, permisos, ayuda y palabras de búsqueda. De ahí salen menú, pestañas, buscador, rutas y candados. Corrige la diferencia de permisos de Stock.
2. Menú de un nivel, barra superior de vidrio, título y pestañas con marca deslizante; luz de fondo por módulo; entrada de pantalla; silueta de carga.
3. Nombres nuevos (guía, sección 3) y pantallas unidas con `Vistas`: Planificar, Envasado, Listas básicas y Reportes. Redirecciones.
4. «?» con panel de ayuda. Quitar guía fija, migas, etiqueta y «Cómo se conecta todo».
5. En el buscador, que los nombres viejos sigan encontrando la pantalla.
6. Soporte, «ver como rol», cambio de empresa y Actualizaciones siguen accesibles (menú de cuenta y selector de empresa).

Listo cuando: administrador y operario recorren todas las rutas, las direcciones viejas llegan, funciona con teclado y en 375, 768, 1024 y 1440 px.

### Sesión 3: Inicio y resúmenes (Sonnet)
1. Una pieza `Pendientes` y un solo lugar que calcula los avisos, usado por Inicio y los cuatro resúmenes.
2. Inicio: qué resolver, tres cifras de plata (según permiso) y «Empezar algo». Se van los avisos (están en la campana) y el panel de Producción.
3. Resúmenes: una tira de hasta cuatro datos y dos listas como máximo. Sin accesos que repitan las pestañas.

Listo cuando: se cumple la tabla de dueños (guía, sección 2) y no se piden datos que ya no se muestran.

### Sesión 4: Revisión y diseño de procesos (Opus)
1. Revisar lo hecho en 1 a 3 contra la guía y corregir el rumbo.
2. Fichas en `../diseno/procesos.md` a partir de los estados y permisos reales: pasos, acción que sigue en cada uno, acciones secundarias, qué ve el operario y casos especiales (etapas, familia de órdenes, merma, recepción parcial, anulación).
3. Decidir cómo partir `ProductionOrdersPage` (1.037 líneas), `ProductionJobCard` (928), `ItemEditor` (738), `DeliveryNoteComposer` (722) y `PurchaseOrdersPage` (665).

Los cuatro pasos de la muestra (En cola, Materiales, Fabricación, Terminada) son una propuesta: el sistema guarda pendiente, en proceso, terminada y cancelada, y «Materiales» se deduce de lo entregado.

Resultado: `../diseno/procesos.md` (pasos, acción que sigue, permisos, división de archivos, piezas que faltan y desvíos con la sesión que los corrige). Manda sobre los pasos de la muestra.

### Sesiones 5 a 10: módulos (Sonnet)
Mismo método en cada pantalla: leer la ficha, armarla con las piezas, sacar lo repetido, usar `formato.js`, borrar el CSS viejo que quede sin uso y pasar el control de la guía, sección 10.
- **5 Órdenes:** lista y detalle; «lo que sigue»; el resto en «Más acciones»; terminar y envasar como diálogos por pasos. Probar una familia con etapas y 200 materiales.
- **6 Resto de Producción:** faltantes con «Comprar» o «Fabricar» por fila; fórmula de 200 líneas.
- **7 Stock:** una entrada o salida en un solo diálogo; alta de material con lo básico primero y lo avanzado plegado; importación en pasos.
- **8 Compras:** coordinar con `planes/compras.md`. El P1 abierto (no se reciben las líneas 100 a 200 y el rol compras no puede recibir) se resuelve **antes** de rediseñar esa pantalla.
- **9 Ventas y Finanzas:** solo forma y nombres; las funciones nuevas de Ventas esperan la reunión con el cliente.
- **10 Cierre de módulos:** permisos con los nombres nuevos, ingreso claro (hoy es oscuro), guía y `manual_usuario.html` actualizados.

### Sesión 11: Limpieza (Sonnet)
Eliminar `anterior.css`, hojas y clases sin uso, funciones de formato locales y componentes reemplazados.
Metas: menos de 60 colores (todos en `variables.css`), 3 cortes, 0 `!important` fuera de `movimiento.css`, y CSS total menor a la mitad del actual (235 KB sin comprimir).

Resultado (22/12): 33 colores, todos en `variables.css` (antes 418, con 660 usos sueltos); cortes 1100, 820 y 560 (antes 17); 0 `!important` fuera de `movimiento.css` (antes 12); CSS fuente 116 KB en 31 hojas (antes 200 KB en 38; meta: menos de 117 KB, la mitad de los 235 KB de la 1.0.9); CSS compilado de 168 a 97 KB. `anterior.css` se reemplazó por `capas.css` (capa `base`).

### Sesión 12: Auditoría final (Opus)
Recorrido por rol y tamaño, contraste, teclado, velocidad en tablet, textos y permisos. Prueba con el cliente: cinco tareas sin ayuda (crear una orden, entregar materiales, ver qué falta, recibir una compra, cobrar una venta) y anotar dónde duda.

Resultado (22/12): sin desborde de 360 a 1440 px, contraste y letra mínima cumplidos, teclado con enlace «Ir al contenido», hasta 8 superficies de vidrio por pantalla. Correcciones en `../ESTADO.md`; observaciones H-D03 a H-D06 en `../HALLAZGOS.md`. Tareas en `docs/cliente/prueba_cinco_tareas.md`, sin tomar todavía. La velocidad en una tablet real no se midió.

## 4. Cómo se trabaja cada sesión
1. Elegir el modelo de la tabla con `/model` y pegar el mensaje de la sección 6.
2. Solo ese lote. Lo que aparezca fuera de alcance se anota.
3. Verificar: `npm run build -- --outDir <carpeta temporal>`, `npm run base:frontend` y recorrido en el navegador. El propietario inicia la sesión; Claude no recibe contraseñas.
4. Al cerrar: estado en la tabla, `../ESTADO.md` y el aviso **«Sesión N cerrada. Podés seguir con la N+1 usando Sonnet/Opus»**, con el mensaje para pegar. Si falta algo, se dice «Sesión N abierta» y qué falta.

## 5. Publicación
| Versión | Sesiones | Qué nota el cliente |
|---|---|---|
| 1.1.0 | 1 a 3 | Menú, nombres, Inicio y aspecto nuevo del marco |
| 1.2.0 | 4 a 6 | Producción completa |
| 1.3.0 | 7 y 8 | Stock y Compras |
| 1.4.0 | 9 a 12 | Resto y limpieza |

Commit y publicación los confirma el propietario. Guardar copia de `dist/` anterior para volver atrás.

## 6. Mensaje para iniciar cada sesión
Los mensajes de estas sesiones ya no hacen falta. Para pedidos nuevos: `docs/COMO_TRABAJAMOS.md`.

## 7. Skills de diseño
- **Ya instaladas y suficientes:** `frontend-design` (dirección estética, ajustada al proyecto) y `erp-diseno` (flujos y accesibilidad). Ambas apuntan a la guía.
- **Opcional para la sesión 12:** `web-design-guidelines`, de Vercel. Revisa accesibilidad y detalles de interfaz. Baja sus reglas de internet cada vez que se usa: leerla antes de instalarla.
  `npx skills add vercel-labs/agent-skills --skill web-design-guidelines`
- **No recomendada:** `ui-ux-pro-max`. Trae estilos genéricos y programas en Python (no está instalado en esta PC), y competiría con la guía propia.

## 8. Riesgos
| Riesgo | Cómo se controla |
|---|---|
| Repetir el rechazo del 30/11 | No se toca el sistema hasta aprobar la muestra |
| Usuarios acostumbrados a los nombres viejos | El buscador los reconoce, redirecciones y aviso en Actualizaciones |
| Una acción escondida en «Más acciones» que alguien usa seguido | Ficha por proceso en la sesión 4 y prueba con el cliente |
| Vidrio lento en tablets | Tope de superficies y medición en las sesiones 2 y 12 |
| Mezclar rediseño con cambios de función | Lotes separados y sin cambios de base |
