# Órdenes de semielaborados por etapas (diseño con Opus, 30/11/2026)

Estado: **visto bueno del propietario (30/11) con las 4 recomendaciones; implementado y probado en local. Falta aplicar `011` y `012` en la base real.** (V) = verificado leyendo código o con prueba local; (H) = hipótesis.

## Cómo quedó (diferencias con el diseño inicial)
- La creación usa `produccion_crear_orden_con_etapas` sin parámetro `p_etapas`: sin la casilla se usa la función de siempre.
- Reservas: la madre solo tiene prioridad sobre lo que fabricaron sus etapas (con lotes, solo esos lotes). En el reparto general, dentro de una familia las etapas más profundas reservan antes que su madre.
- Se pueden cancelar las etapas en cola de una orden ya terminada o cancelada.
- Pedido agregado: el PDF de la orden principal muestra las etapas y separa materias primas e insumos de semielaborados; remito con logo (`empresa_logo_documentos`, cambio 012).
- Órdenes de compra y de pago siguen sin logo (no pedido).

## Pedido agregado del propietario (30/11)
PDF de producto terminado con la creación de sus semielaborados y sus materiales aparte; cada orden de semielaborado con sus materiales; revisar PDF con logo; remitos con logo.

## Pedido
Al ordenar un producto terminado, crear en el mismo paso las órdenes de sus semielaborados (todos los niveles) y seguir el avance por etapas hasta el producto final.

## Estado actual
- (V, prueba local) Una orden de un producto con 5 semielaborados crea una sola orden; los 5 quedan sin reserva.
- (V) `create_production_work_order` (sql/02a) no crea órdenes hijas y `produccion_ordenes` no tiene vínculo entre órdenes.
- (V) `reserve_new_production_job` recalcula todas las reservas en cada alta. El recálculo por material vigente está en `cambios/005`; prioriza `fecha_limite` y después `creado_en`.
- (V) `prepare_production_document` toma el envasado de `dromux.work_options`: limpiarlo antes de insertar hijas.
- (V) Los ciclos y los 15 niveles se controlan al guardar la fórmula (`production_unit_cost`).
- (V) `list_production_jobs` trae las 70 órdenes más recientes; las órdenes activas no se paginan en pantalla.
- (H) Semielaborado sin fórmula o con stock infinito: se trata como material, sin orden hija.

## Decisiones del propietario (aprobada la opción entre paréntesis, 30/11)
1. Cantidad de cada hija (la completa que pide la madre; alternativa: solo lo que falta descontando stock libre).
2. Terminar la madre con etapas incompletas (permitir con aviso; alternativa: bloquear).
3. Cancelar la madre (cancela hijas pendientes sin entregas; las que tienen material siguen activas y marcadas).
4. Mismo semielaborado en dos ramas (una orden por rama; alternativa: unificar).

## Base: `cambios/011_produccion_ordenes_por_etapas.sql` + deshacer + comprobaciones
- Columnas en `produccion_ordenes`: `orden_madre_id`, `orden_raiz_id` (FK compuestas con `empresa_id`, sin cascada), `nivel`; checks e índices.
- `private.produccion_crear_etapas` recursiva: planificada = requerida / factor de rendimiento, redondeo hacia arriba a 6 decimales; consumos redondeados a 6; mismo depósito y fecha; nota «Etapa de OF N»; `solicitud_id` determinístico; topes: ciclo, 15 niveles, 50 órdenes por familia; errores que nombran el semielaborado.
- `public.produccion_crear_orden_con_etapas` (parámetros de `create_production_work_order` + `p_etapas`): atómica e idempotente; omite el recálculo por alta y hace uno solo al final. Permiso crear órdenes; grant solo a `authenticated`.
- Reserva dirigida en `rebalance_production_reservations_item` (y el recálculo completo pasa a usarla): primero la madre reserva lo que fabricaron sus hijas, después el reparto actual. Sin vínculos, resultado idéntico (probarlo).
- `public.produccion_previsualizar_etapas` (solo lectura, sin costos).
- `public.produccion_cancelar_orden_con_etapas` (exige gestionar). `cancel_production_job` no cambia.
- `list_production_jobs`: agrega `parent_id`, `root_id`, `level`; el tope de 70 cuenta madres y trae todas sus hijas.
- `cleanup_preview`: no retirar una madre con hijas no canceladas.
- Planificación: el plan sigue siendo de la madre; las hijas nacen al convertirlo en orden. «Ya está fabricado» no crea hijas. Órdenes existentes quedan sin etapas.

## Pantalla
- Al crear: casilla «Crear órdenes de semielaborados (N)» marcada, vista previa plegable y paginada.
- Orden madre: «Etapas 3 de 5», lista compacta (pendientes primero, mostrar más, enlace a cada orden, «faltan X» si rindió menos).
- Lista agrupada por familia, filtro de etapas sueltas y paginación de órdenes activas.
- Orden hija: «Etapa de OF N». PDF de la madre con tabla de etapas sin costos.

## Pasos (Sonnet)
1. `cambios/011`, `deshacer/011`, `comprobaciones/011` partiendo de las versiones vigentes (005, 003, 02a, 02b).
2. Pruebas en `supabase/base_nueva/pruebas/cambios.mjs`, incluido deshacer y reaplicar.
3. Frontend: `compartido/productionDocuments.js`, `ProductionOrdersPage.jsx`, `ProductionJobCard.jsx`, `productionJobPdf.js`, `ProductionPlanningPage.jsx`; si la función nueva no existe, usar la creación actual.
4. Probar local y simulado con 200+ filas; el propietario aplica el SQL; regenerar registro, comparar huellas, `BITACORA.md` y `ESTADO.md`.

## Criterios de aceptación
- 5 semielaborados, uno con otro adentro: 7 órdenes con madre, raíz y nivel correctos.
- Reintento: no duplica; misma solicitud con otros datos: error.
- Rendimiento 0,8 y consumos con 7 decimales: correctos.
- Ciclo o más de 50 órdenes: error claro y nada creado.
- Una orden ajena más antigua no toma lo fabricado por la hija; sin vínculos, reservas iguales que antes.
- Cancelación en cascada según decisión 3; madre con hijas no se borra.
- Operario no crea; anónimo sin acceso; otra empresa no ve ni vincula; sin costos en vista previa.
- 80 familias sin cortes; 200+ componentes y 30 etapas en menos de 8 s.
- La app 1.0.5 sigue creando órdenes simples con el 011 aplicado.

## Riesgos
Límite de 8 s con fórmulas grandes; cambio en el núcleo de reservas; diferencias mínimas por redondeo; deshacer pierde los vínculos; con la app vieja, cancelar una madre deja hijas activas.
