# Hoja de ruta y progreso

Actualizada el 31/12/2026. Es la lista única de lo hecho y lo que falta. El detalle de cada pedido está en su plan (`docs/ai/planes/`). Cómo pedir cosas: `docs/COMO_TRABAJAMOS.md`.

El dueño estima que el sistema va por un 30 %. No es una medición: las funciones que faltan se conocen, pero todavía no están todas planificadas.

## Planes maestros
| Orden | Plan | Qué logra | Modelo que sigue | Estado |
|---|---|---|---|---|
| — | [Rediseño visual](planes/rediseno-visual.md) | Sistema más claro y profesional | — | Cerrado: 13 de 13 sesiones |
| 1 | [Publicar 1.4.0](planes/publicar-1.4.0.md) | Rediseño guardado, probado y en el sitio | Sonnet | Espera visto bueno: 0 de 2 |
| 2 | [Compras al 100 %](planes/compras.md) | Importes por rol, anulaciones y logo | Opus | Espera 6 decisiones: 1 de 8 |
| 3 | Protecciones | Cabeceras de seguridad, segundo factor, respaldos y prueba de restaurar | Opus | Sin plan |
| 4 | [Ventas y Facturación](planes/ventas/plan.md) | Cotizar, tomar pedidos, entregar, facturar en ARCA, cobrar y pagar comisiones | Opus | En curso: 16 de 17; la 17 (Opus) espera respaldos probados (Protecciones) |
| 4 bis | [Finanzas y Tesorería](planes/finanzas/plan.md) | Cajas, cheques, cierre, deudas, préstamos y flujo de fondos | Opus | Espera respuestas del cliente y 5 decisiones: 0 de 16 |
| 5 | Orden interno | Nombres en español, importar desde Excel, eliminar o archivar | Opus | Sin plan |
| 6 | Lanzamiento con datos reales | Cumplir `LANZAMIENTO.md` | Opus | Sin plan |
| 7 | Alta comercial | Página web, alta de empresas y empleados, suscripciones | Opus | Sin plan; después del lanzamiento |
| A definir | [Fórmulas del cliente](planes/formulas-cliente.md) | 109 fórmulas cargadas (7 esperan respuesta), litros a kilos y PDF con controles | Sonnet | 5 de 5; faltan 7 fórmulas, esperan respuesta |
| — | [Borrar una empresa](planes/baja-de-empresa.md) | Baja completa con todo lo suyo | Opus | En pausa |

El orden 1 a 3 es el acordado. Entre 4 y 5 se recomendó hacer primero Ventas; lo decide el dueño. Recomendado el 23/12: Ventas antes que Finanzas; las sesiones 1, 2 y 5 de Compras antes de la 7 de Finanzas; y Protecciones antes de la primera factura real.

## Cómo está cada módulo
| Módulo | Funciona hoy | Falta |
|---|---|---|
| Inicio | Pendientes, cifras y accesos según el rol | Qué hizo el equipo, comparación con el mes anterior |
| Stock | Ítems, saldos, lotes, movimientos, remitos, importación de ítems | Conteo de inventario, etiquetas, filtro de bajo mínimo en el servidor, importar stock inicial |
| Producción | Fórmulas con procesos, órdenes con etapas, planificar, faltantes, envasado, estadística | Horas de mano de obra, avance por proceso, reposición por niveles, importar fórmulas |
| Compras | Pedidos, órdenes, recepción, proveedores, pagos | Plan de Compras |
| Ventas | Presupuestos, ventas, clientes, listas de precios | Plan de Ventas (pedidos, entregas por partes, ARCA, cuenta corriente y comisiones) |
| Finanzas | Cobros, caja y bancos, rentabilidad | Plan de Finanzas (cheques, cierre de caja, dólares, vencimientos, flujo de fondos y conciliación) |
| Reportes | Por período y producción | Exportaciones con permiso verificado |
| Ajustes | Usuarios, roles, listas, documentos, archivados | Alta de empleados desde el sistema |

## Pendientes sueltos (sin plan todavía)
Cuando toque uno, hacerlo directo si es chico o planificarlo con `erp-planificar`.

**Producción y Stock**
- Decidir si el operario envasa y si ve el precio de venta.
- Envasado: no descuenta materiales con lote ni convierte litros a kilos; muestra los primeros 25 envases activos.
- La orden usa los procesos vigentes de la fórmula; no guarda copia de los que tenía al crearse.
- Avisar al operario cuando se resuelve su pedido de compra. Fecha prevista y alerta de atraso en la orden de compra.
- Un lote que vence no refresca las reservas de otros materiales hasta que se muevan o se use «Recalcular».

**Pantallas**
- Presentaciones sin páginas (H-D05) y tres pantallas sin «Reintentar» (H-D06).
- «Entregá 3 de 3 materiales» puede sonar a terminado: confirmarlo en la prueba con el cliente.
- Emparejar con el estilo de referencia (skill `erp-diseno`) lo que conserva tamaños y esquinas sueltos: Envasado, Remitos, campana de avisos, buscador y diálogos. Es terminación, no rediseño; antes, mirar todo con datos reales a 1920 px o más.
- Regenerar los PDF del manual y la presentación con el diseño nuevo.

**Orden interno**
- Traducir y correr las pruebas de roles y dos empresas: `supabase/base_nueva/pruebas/por_traducir/`.
- `npm run release` no acepta versiones con puntos.
- Zona horaria y moneda por empresa sin uso; `HALLAZGOS.md` junta el resto.

**Depende del dueño**
- Respuestas a las 6 decisiones de Compras.
- Excel de Ventas: respondido lo necesario (`planes/ventas/plan.md`, sección 4). Falta traer el de Finanzas (`planes/finanzas/para-el-cliente/`).
- Prueba de las cinco tareas con el cliente (`docs/cliente/`).
- Pasar Supabase al plan Pro antes de cargar datos reales.
