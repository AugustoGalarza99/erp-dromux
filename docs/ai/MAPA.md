# Dónde está cada cosa

Las carpetas siguen el menú. Si falla una pantalla: carpeta del módulo → carpeta de la pantalla.

## Código (`src/`)
| Carpeta | Contenido |
|---|---|
| `main.jsx` | Arranque |
| `aplicacion/` | `mapa.js` (nombre, dirección, permiso y ayuda de cada pantalla: fuente única), `App.jsx` (rutas) y `pantallas.js` (carga bajo demanda) |
| `compartido/componentes/` | Piezas de la guía visual. Se ven todas en `/piezas` al trabajar en local |
| `compartido/estilos/` | `variables.css` (únicos colores y medidas), `base.css`, `movimiento.css`, `capas.css` (estilos anteriores, en la capa `base`) |
| `compartido/utilidades/`, `servicios/`, `contextos/`, `hooks/`, `pendientes/` | Formatos, base de datos, sesión y avisos comunes |
| `compartido/valores.js` | Valores que se guardan en la base y su texto visible |
| `modulos/acceso`, `inicio`, `reportes`, `ayuda` | Módulos de una sola carpeta |
| `modulos/stock/` | `resumen`, `items` (con `importacion`), `existencias`, `movimientos`, `remitos` |
| `modulos/produccion/` | `resumen`, `ordenes-fabricacion`, `formulas`, `planificacion`, `disponibilidad` (¿Alcanza el stock?), `reposicion` (Faltantes), `envasado`, `envases`, `estadistica` |
| `modulos/compras/` | `resumen`, `pedidos-internos`, `ordenes-compra`, `proveedores`, `cuentas-proveedores` |
| `modulos/ventas/` | `resumen`, `presupuestos`, `pedidos`, `entregas`, `registrar-venta`, `mostrador`, `cobranzas`, `clientes`, `listas-precios`, `vendedores` (comisiones, liquidaciones y configuración) |
| `modulos/facturacion/` | `por-facturar`, `comprobantes` (con el PDF y el QR), `libro-iva`, `puntos-de-venta`, `compartido` (servicio, estados, marcas y la ventana para emitir) |
| `modulos/finanzas/` | `tesoreria`, `rentabilidad` |
| `modulos/ajustes/` | `usuarios`, `roles`, `catalogos` (depósitos, unidades, categorías), `documentos-produccion`, `archivados`, `perfil` |

Reglas: `compartido/` dentro de un módulo es lo que usan varias de sus pantallas; el servicio vive en el módulo dueño del dato; los archivos nuevos se nombran en español.

## Base de datos (`supabase/base_nueva/`)
| Carpeta | Contenido |
|---|---|
| `registro/` | **Empezar acá.** Tablas por módulo, funciones, bitácora y huellas |
| `cambios/` | Cada cambio posterior, con deshacer y comprobaciones. Próximo libre: 030 |
| `sql/` | Base inicial ya aplicada. No editar |
| `pruebas/` | Pruebas locales (`npm run base:probar` y `npm run base:frontend`) |
| `generador/`, `mapa.json`, `origen.csv` | Cómo se armó la base inicial. `mapa.json` lo usa `base:frontend` |

Particularidades: funciones, parámetros `p_*` y claves devueltas siguen en inglés; los valores guardados van en español. Trampas: `issue` es `egreso` en stock y `entrega` en órdenes; `cash` es `efectivo` como medio de pago y `caja` como tipo de cuenta; una orden queda `cancelada` y `terminada`, un plan `cancelado` y `terminado`.
