# Decisiones vigentes

Lo que el dueño ya decidió. No volver a discutirlo salvo que él lo pida. Formato: número, fecha, decisión y consecuencia.

## Producto
- **D-006 (23/11/2026) — Multirrubro.** Sirve a cualquier pyme que fabrique. Vocabulario neutro y ejemplos variados; lo específico de cada empresa es configurable, nunca código.
- **D-007 (23/11) — Volumen.** Fórmulas de 200 componentes y 200+ filas: resumen arriba, filas compactas, pendientes primero, búsqueda, filtros y páginas. Se prueba con 200+ filas simuladas.
- **D-001 (20/11) — Preservar lo que existe.** Mejorar por partes, sin reescrituras generales. Un cambio de base ya aplicado no se edita: se corrige con otro.
- **D-003 (20/11) — Datos e historial.** Identidad por ID, permisos en el servidor y reversión o archivo para lo que tiene historial. Confirmar valuación, monedas, redondeos y unidades antes de tocar costos.
- **D-014 (30/11) — Operaciones sin facturar.** Se permiten y son trazables. No se construye ocultamiento fiscal ni doble contabilidad. Ventas no empieza antes de la reunión con el cliente.
- **D-017 (23/12) — Cotización y Presupuesto.** «Cotización» es lo que todavía no se vendió; «Presupuesto» es una venta sin factura. No se usa «A y B» para eso. El cambio en pantallas se hace en la sesión 4 de Ventas.

## Costos y permisos
- **D-004 (20/11) — Costos en el servidor.** Se entregan solo por funciones que revisan el permiso; una tabla o columna nueva con costos sigue ese patrón. Sin acceso a costos no se crean materias primas.
- **24/11 — El administrador decide cada permiso.** «Ver costos de materiales» y «ver costos de producción» son permisos aparte. El precio de proveedor es costo. Compras los ve por plantilla; Vendedor no.
- **24/11 — Lo restringido se muestra bloqueado, con candado y explicación;** no se esconde. «Ver como rol» es solo de pantalla.
- **24/11 — Usuarios y roles: solo el administrador,** con historial de cambios.
- **25/11 — Stock: ver por pantalla, registrar con el módulo completo.** Cada movimiento guarda quién lo hizo.
- **25/11 — ¿Alcanza el stock? y Faltantes necesitan ver Stock actual.** Roles avisa la dependencia y ofrece agregarla.
- **D-010 (27/11) — Operario.** Inicia, entrega, devuelve y termina órdenes, solo desde la orden. No crea ni cancela órdenes, no mueve stock a mano y no ve costos. Cancelar exige «Gestionar». Sin tope de cantidad: queda su autoría.

## Producción
- **25/11 — La estadística cuenta órdenes terminadas,** aunque después se archiven; las canceladas no.
- **D-013 (30/11) — Etapas.** Un semielaborado con fórmula activa se fabrica. Disponibilidad y faltantes se calculan por todas las etapas; cada etapa fabrica la cantidad completa.
- **07/12 — «Proceso» no es «etapa».** Los procesos son pasos dentro de una fórmula y no cambian el stock: las líneas siguen siendo el total.
- **14/12 — Envasado.** Cada presentación es un producto; envasar descuenta el granel, admite merma y se puede anular.

## Empresas, cuentas y soporte
- **24/11 — Alta manual** de empresas y empleados hasta el lanzamiento comercial; se automatiza junto con la página web y los pagos.
- **D-011 (27/11) — Una empresa por cuenta y soporte del dueño.** Una sola cuenta de soporte entra a cualquier empresa con motivo, por 4 horas y con registro; se la ve como «Soporte Dromux». Sin segundo factor por ahora. No crear accesos ocultos.
- **30/11 — Borrar una empresa completa: en pausa.** El número de cambio 014 queda reservado.

## Base, código y nombres
- **D-008 (26/11) — Español y carpetas por módulo.** Reglas en `CLAUDE.md`.
- **D-009 (26/11) — Base nueva desde cero.** La anterior queda sin uso y el dueño la borrará. Antes del uso real, plan con respaldos.
- **27/11 — El cliente no usa el sistema** hasta el visto bueno del dueño.

## Diseño
- **D-005 (23/11) — Un color por módulo,** sobrio y con contraste AA; nunca es la única señal.
- **D-012 (30/11) — Redondeado, claro y suave.** Se rechazó un diseño cuadrado y oscuro. Un cambio de estética se muestra primero en una sola pantalla.
- **D-015 (22/12) — Rediseño aprobado.** `diseno/GUIA_VISUAL.md` es norma para toda pantalla.

## Forma de trabajo
- **D-016 (22/12) — Planes por pedido.** Cada pedido nuevo que no sea un cambio chico tiene un plan maestro en `planes/`, con sesiones, modelo, progreso y mensajes; Opus planifica y revisa, Sonnet ejecuta. Reemplaza a D-002: no se crean más archivos de avance, evidencia o prompts sueltos. Principios fijos: buenas prácticas, seguridad en Supabase y diseño profesional y ordenado. Todo se explica al dueño con contexto y paso a paso.

## Ventas: permisos y módulos
- **D-018 (29/12) — Ventas, Facturación y cobros.** Facturación es un módulo aparte, aunque lo habitual sea contratarlo con Ventas; las comisiones van dentro de Ventas con interruptor. Los cobros a clientes son de Ventas y al empezar los registra Administración. Cada vendedor ve solo sus ventas; «Ver las ventas de todos» es un permiso aparte. Sin Finanzas se cobra sin elegir cuenta.
- **D-019 (30/12) — La marca se calcula.** «Facturado» sale solo de comprobantes autorizados por ARCA; no se guarda ni se escribe. Vender mitad y mitad es facturar una parte de un Presupuesto. Facturarlo suma el IVA a la cuenta del cliente, con aviso previo. Es una elección técnica de la sesión 9: el dueño puede cambiarla antes de la 11.
- **D-020 (30/12) — Conexión con ARCA por delegación.** Cada empresa autoriza a Dromux en la página de ARCA y no entrega claves. Hay un solo certificado, el de Dromux, guardado únicamente en el servidor.
