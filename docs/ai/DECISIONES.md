# Decisiones vigentes

## D-001 — Preservar el ERP existente
Mejorar por lotes sobre el código vigente. Evitar reescrituras generales. Agregar migraciones nuevas con pruebas; no editar migraciones históricas ya aplicadas. Verificar convención y numeración actuales antes de generar otra.

## D-002 — Memoria compacta y evidencia separada
CLAUDE.md guarda reglas; ESTADO.md, avance actual; PRODUCTO.md, requisitos; COBERTURA.md y HALLAZGOS.md, evidencia. No importar todos con @ desde CLAUDE.md. La memoria automática de Claude es complementaria y local, no la única fuente compartida.

## D-003 — Datos e historial
Identidad por ID; autorizaciones en backend; registrar reversión/archivo para operaciones con historial. Confirmar método de valuación, monedas, redondeos y unidades antes de modificar costos.

Agregar decisiones nuevas con fecha, problema, decisión y consecuencia; conservar solo las vigentes y enlazar detalle cuando haga falta.v

## D-005 — 23/11/2026 — Plazo, orden de trabajo y paleta por módulo
Problema: hay que cerrar la prueba del cliente y mejorar la experiencia sin perder control de la auditoría. Decisión: 15 días para pruebas del cliente y 15 más para mejoras. Orden: rediseño y funciones por módulo (ver `PLAN.md`), luego auditoría final. Paleta ampliada: fondo blanco y un acento propio por módulo, sobrio y con contraste WCAG AA (texto sobre blanco ≥ 4,5:1): Inicio índigo, Stock azul, Producción naranja, Compras violeta, Ventas verde, Tesorería/Finanzas verde azulado, Reportes gris azulado, Ajustes pizarra. El color nunca es la única señal: siempre va con ícono, texto o forma. Consecuencia: los tokens viven solo en `src/compartido/estilos/uiFoundation.css` (`--mod-*`); los módulos usan `var(--module-accent)` y no definen colores propios de acento.

## D-006 — 23/11/2026 — Producto multirrubro (no dirigido a una sola empresa)
Problema: el diseño y los ejemplos tendían a un rubro (pinturería). Decisión: el ERP debe adaptarse a cualquier pyme fabricante (metalúrgica, jabones, alimentos, textil, pinturería, etc.). Vocabulario neutro en toda la interfaz (material, insumo, producto, fórmula/receta, orden de fabricación, envase/presentación); ejemplos y datos de prueba genéricos o de rubros distintos; lo específico de cada empresa se resuelve con datos configurables (unidades, categorías, tipos de envasado, campos opcionales), nunca con código o textos fijos de un rubro. Consecuencia: cada lote de UX revisa textos y ejemplos con `rg` de términos de un rubro; los módulos que hoy asumen un caso (p. ej. densidad/rendimiento, envasados) deben ser opcionales y configurables.

## D-007 — 23/11/2026 — Diseño para volumen (fábricas grandes)
Problema: una fábrica grande puede tener fórmulas de 200 componentes o 200+ ítems con faltante; las tarjetas apiladas se vuelven interminables. Decisión: toda lista o detalle que pueda crecer usa resumen arriba, tabla compacta (tarjetas solo en móvil), urgentes/pendientes primero, búsqueda, filtros por estado, paginación y detalle plegable; componentes comunes en `src/compartido/componentes/ListPager.jsx`. Consecuencia: cada lote se prueba con 200+ filas simuladas; las pantallas de Producción (orden, fórmula, reposición, simulador) y luego Compras/Ventas/Stock se ajustan a esta regla.

## D-008 — 26/11/2026 — Nombres en español, carpetas por módulo y base ordenada
Problema: nombres en inglés (p. ej. `raw_material`), carpetas planas y tablas difíciles de leer complican corregir y buscar datos. Decisión del propietario: nombres en español en frontend y Supabase; carpetas `modulos/<modulo>/<submodulo>`; unificar tablas cuando convenga (módulos por empresa en `jsonb` dentro de empresas); quitar tablas sin uso; importación masiva desde Excel; botones para eliminar lo que no afecte historial. Reglas completas en CLAUDE.md. Aclaración del propietario (26/11): el cliente NO usa el sistema hasta que el propietario dé el visto bueno; primero van estos cambios. Consecuencia: se puede cortar el servicio sin afectar al cliente, pero cada cambio de base sigue requiriendo respaldo, autorización y publicación coordinada del frontend (revisa D-001: renombrar no autoriza reescribir la lógica).

## D-009 — 26/11/2026 — Base nueva desde cero
Problema: renombrar la base única es riesgoso. Decisión del propietario: crear una base nueva (organización Free nueva para no pagar un proyecto extra), con las tablas en español y ordenadas; las funciones pueden quedar en inglés. La base actual queda como respaldo; sus datos son de prueba y el propietario la borrará después. Consecuencia: no se migran datos; las invitaciones y las copias de deshacer se definen en el mapa de tablas; antes del uso real, pasar el proyecto a un plan con respaldos y sin pausa.

## D-004 — 20/11/2026 — Costos servidos solo por RPC con permiso
Problema: costos de producción y de referencia legibles por API con permisos no financieros (H-001). Decisión: costo de referencia del ítem para admin o `purchases:read`; costos de producción solo admin + `finance:read`; lecturas por RPC (`list_production_*`, `get_item_detail`) y revocación de SELECT por columna en `036`. Consecuencia: orden de despliegue 035 → frontend → 036; sin acceso a costos no se crean materias primas; toda tabla o columna con costos nueva debe seguir este patrón.

## 24/11/2026 — Alta de empleados, cuentas y empresas (HI-003 / HI-002)
Decisión del propietario: hasta el lanzamiento comercial el alta de empleados, cuentas y empresas se hace manualmente. La automatización (alta de cuentas, creación de empresas, invitaciones de empleados, cuota de `create_company`) se hará junto con la publicación de la página web y la integración de Stripe (pagos y suscripciones). Mientras tanto HI-002 y HI-003 quedan ACEPTADOS como riesgo conocido (proceso manual del propietario) y diferidos a esa etapa.

## 25/11/2026 — Estadística de producción y órdenes archivadas
Decisión del propietario: la estadística cuenta solo órdenes terminadas (se fabricó); las canceladas no. Verificado en código (`production_output_summary` / `production_output_by_product`, migración 043): filtran solo `status = 'completed'`, sin filtro de archivado, así que una orden terminada y luego archivada SIGUE contando (coincide con la decisión). Verificado: archivar solo pone `archived = true` (034), no cambia `status`.

## 25/11/2026 — Reposición/¿Alcanza? y permisos que van de la mano
Decisión del propietario: ¿Alcanza el stock? y Reposición (y ver órdenes con existencias) requieren poder ver Stock por depósito. Cada dueño de empresa asigna los accesos de sus empleados desde Roles (para no crear roles a medida desde soporte); la interfaz avisa las dependencias y ofrece agregarlas con un clic. Consecuencia: el servidor exige pantalla + Stock por depósito (048) y Roles muestra el aviso (PermissionsGrid, DEPENDENCIES).

## 27/11/2026 — D-010 — Operario de fabricación y cancelación de órdenes
Decisión del propietario: el operario (Órdenes: ver y editar + Stock por depósito: ver) inicia, entrega, devuelve y termina órdenes y carga controles, solo desde la orden; no mueve stock a mano ni crea órdenes, y NO cancela. Cancelar exige «Gestionar» en Órdenes (administradores y roles que crean y editan órdenes). Límite agregado por seguridad (diseño Opus): sin permiso completo solo entrega insumos de la fórmula o ya entregados. Queda por decidir un tope a la cantidad fabricada que declare un operario. Excepción acotada a la regla de «registrar con módulo completo». Aplicado en `cambios/003`.

## 27/11/2026 — Baja completa de empresa
Pedido del propietario: eliminar una empresa debe borrar todo lo asociado. Se hará después de las pruebas; diseño en `PLAN_REORGANIZACION.md`.
30/11: EN PAUSA; el propietario no decidió si quiere poder borrar. No implementar sin nuevo pedido (plan en `PLAN_ETAPA_2_BAJA_EMPRESA.md`; el número `cambios/014` queda reservado).

## 30/11/2026 — D-012 — Diseño visual
El propietario prefiere el diseño actual y rechazó un rediseño cuadrado, de letras rectas, antiguo y oscuro. Consecuencia: no cambiar la estética sin pedido; cualquier propuesta se muestra primero en una sola pantalla (redondeada, clara y suave).

## 30/11/2026 — D-013 — Semielaborados en disponibilidad y reposición
«¿Alcanza el stock?» calcula por defecto fabricando todas las etapas, como las órdenes. Un semielaborado con fórmula activa se trata como «se fabrica». Obligar a elegir si la mercadería vuelve al anular una venta se decide al planificar Ventas.

## 30/11/2026 — D-014 — Operaciones sin facturar
Pueden registrarse operaciones todavía sin facturar (presupuestos, pedidos, remitos, comprobantes internos), todo trazable. No se construye ocultamiento al fisco ni doble contabilidad. Ventas no empieza antes de la reunión del propietario con el dueño del cliente.

## 27/11/2026 — D-011 — Alta de empresa y acceso de soporte
Decisiones del propietario, pendientes de implementar:
- Crear empresa solo si la cuenta no está vinculada a ninguna; si ya lo está, entra a la suya. La pantalla ya lo hace; falta exigirlo en el servidor (`create_company`).
- El rol soporte (cuenta personal del propietario) debe tener acceso completo a cualquier empresa para resolver dudas o problemas. Hoy es solo lectura, sin costos, 30 minutos por motivo, y la base nueva no tiene ningún operador cargado. Cambia la regla «limitado» de `CLAUDE.md`; se mantiene que sea explícito (lista de operadores) y auditado (motivo y registro). Requiere diseño con Opus antes de escribirlo.
- Confirmado luego: una sola cuenta de soporte (la del propietario, que además administra una empresa), para todas las empresas actuales y futuras, sin figurar entre los usuarios ni mostrar su nombre o correo a ninguna empresa. Criterio de implementación: lo que haga queda registrado y la empresa lo ve como «Soporte Dromux» (no se oculta ni se atribuye a otra persona).
- Sin margen ni tope para el operario (cantidad fabricada y material entregado): un operario que trabaja solo no debe depender del administrador para registrar. Riesgo aceptado; cada registro guarda su autor.
- Sin segundo factor para la cuenta de soporte por ahora.
- Sitio: `erp.dromux.com` (provisorio). Supabase gratuito hasta producción plena; luego Pro (sin respaldos automáticos mientras tanto).

## 25/11/2026 — Stock: ver por pantalla, registrar con módulo completo
Problema: dar permisos de Stock pantalla por pantalla para registrar movimientos era confuso y exigía separar el control interno de los movimientos. Decisión del propietario: Ver se da por pantalla; Crear/Editar/Eliminar en cualquier pantalla de Stock otorga el módulo completo, porque todos los movimientos quedan registrados con quién los hizo (`actor_id`). Consecuencia: no se hace la migración 048b; Roles aplica la regla solo y la explica en pantalla.
