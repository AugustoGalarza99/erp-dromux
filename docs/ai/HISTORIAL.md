# Historial

Resumen de lo terminado y de los archivos que se quitaron. El detalle está en Git.

## Fórmulas del cliente (22 al 30/12/2026)
Cinco sesiones: litros a kilos y controles de la hoja (019, 020), importador desde Excel y carga en «Colorear»: 109 fórmulas, 52 materiales, 12 proveedores y precios en dólares. Quedan 7 fórmulas por respuesta del dueño del negocio. Detalle en `planes/formulas-cliente.md`.

## Cómo recuperar algo viejo
Todo lo borrado el 22/12/2026 está en el commit `c8878a8` (versión 1.0.9, subido a GitHub). Para ver un archivo sin cambiar nada:
```powershell
git show c8878a8:docs/ai/PLAN.md
```
Excepción: `SESIONES_DISENO.md` nunca se había guardado en Git; solo tenía los mensajes de las sesiones ya hechas.

## Lo hecho
| Fecha | Qué |
|---|---|
| 20 al 25/11/2026 | Auditoría de la base vieja, costos protegidos, límites para fábricas grandes, listas de precios, presupuestos, cierre de producción, permisos por pantalla e historial de accesos |
| 26 y 27/11 | Carpetas por módulo y base nueva en español. La aplicación se adaptó y se probó con dos empresas, operario, doble clic, dos usuarios a la vez y 220 materiales |
| 27 al 30/11 | Una empresa por cuenta, soporte con registro, órdenes por etapas, disponibilidad y reposición por niveles, logo. Versiones 1.0.5 a 1.0.7 |
| 07/12 | Procesos dentro de una fórmula (016). Versión 1.0.8 |
| 14/12 | Envasado por presentación (017), código de ítem opcional. Versión 1.0.9 |
| 22/12 | Recepción de compras corregida (018). Rediseño visual, sesiones 0 a 12, sin publicar. Limpieza de documentos y método por planes |

## Qué se quitó el 22/12/2026
| Antes | Ahora |
|---|---|
| Guías de versión 030 a 033, SQL `018` a `048`, `linea_base`, `reparacion`, `verificaciones`, `operaciones` | Eran de la base vieja, sin uso. Se conservó el guion de pruebas de roles en `base_nueva/pruebas/por_traducir/` |
| 19 evidencias de noviembre | Resumidas arriba; pendientes en `HOJA_DE_RUTA.md` y `LANZAMIENTO.md` |
| `PLAN`, `AVANCE_FASES`, `HOJA_DE_RUTA_PRODUCCION`, `FASE1_GUIA_RECORRIDO`, `AUDITORIA_FASE2_3`, `COBERTURA` | `HOJA_DE_RUTA.md`, `HALLAZGOS.md` y `LANZAMIENTO.md` |
| `PLAN_1_0_7`, `PLAN_ADAPTACION`, `PLAN_REORGANIZACION`, `PLAN_ETAPAS_SEMIELABORADOS`, `PLAN_FORMULA_PROCESOS`, `PLAN_SOPORTE_Y_TOPES`, `DISENO_045`, `DISENO_048` | Planes ya hechos; las reglas quedaron en `DECISIONES.md` |
| `MAPA_BASE`, `MAPA_CARPETAS` | `MAPA.md` |
| `VENTAS_PLAN`, `PROMPT_VENTAS_L5`, `PROMPT_PROXIMA_SESION`, `SESIONES_DISENO` | `planes/ventas/plan.md` y `docs/COMO_TRABAJAMOS.md` |

## Base vieja
El proyecto `drcexqsewiwfhiowrgtv` sigue existiendo en Supabase, sin uso y con datos de prueba. Borrarlo lo decide y lo hace el dueño. Sus SQL y sus «deshacer» están en el commit de arriba.
