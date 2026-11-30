# Estado — 30/11/2026: 1.0.6 publicada; 1.0.7 lista en la computadora, sin commit ni publicar

## Resumen en una frase
La base nueva tiene 001–013 y el sitio la 1.0.6. NO está lista para datos reales: faltan respaldos y revisiones. El cliente NO usa el sistema hasta el visto bueno del propietario.

## Evidencia y entorno
- Commit `ea99b2d` «DromuxERP 1.0.6», igual que `origin/main`; la 1.0.7 está sin commit. Cada versión usa un solo número en commit, `public/meta.json` y `updates.json`.
- 30/11: `erp.dromux.com` = 1.0.6 (18 archivos idénticos a `dist`, rutas internas 200); siguen sin enviarse las cabeceras de seguridad. Falta recorrido con sesión en el sitio.
- Base NUEVA `nummzswhycklmzbgacnl` (`.env.local`; conector «Supabase nuevo», solo lectura). Base VIEJA `drcexqsewiwfhiowrgtv` intacta y sin uso; «Supabase Dromux — lectura» es la vieja y «DromuxCRM» otro proyecto.
- `npm run dev` y `npm run build` usan la base nueva. El propietario sube a mano el contenido de `dist/` (incluido `.htaccess`) a Hostinger. `scripts/release.mjs` no admite versiones con puntos.
- Usuarios de prueba: `demo@dromuxerp.com` (administrador) y `operario@dromuxerp.com` en «Empresa de prueba». «Empresa de prueba B»: cuenta personal del propietario (única administradora y operadora de soporte). Dos sesiones a la vez: `localhost` y `127.0.0.1`.

## Hecho el 30/11 para la 1.0.7 (`PLAN_1_0_7.md`, aprobada)
- Disponibilidad por todos los niveles, Reposición «comprar/fabricar», plurales, envasado oculto sin envases, columnas de Fórmulas, nota en venta anulada y tabla de disponibilidad sin desborde en celular.
- `cambios/013` aplicado por el propietario: 4/4 controles, huellas 9 de 9, registro y bitácora actualizados.
- Local: flujo 66/66, cambios 661/661, etapas 787/787, niveles 715/715, `base:frontend` sin errores, compila. Opus: sin P1; P2 y P3 principales corregidos (aceptados en `PLAN_1_0_7.md`).
- Pantallas con sesión `demo@` (solo lectura) y simuladas con 220 materiales, 40 etapas y 260 filas de reposición en computadora y 375 px; enlace «Crear orden» precarga producto y cantidad. Sin probar: operario en pantallas nuevas, 768 px en disponibilidad/reposición, tablet física.
- Armada en `dist/` (meta 1.0.7), lista para commit y subir.

## Hecho el 30/11 (1.0.6)
- Órdenes por etapas (`cambios/011`), logo en documentos (`cambios/012`), PDF de orden y remito rehechos; envasado en el PDF solo si la orden lo lleva. Detalle: `PLAN_ETAPAS_SEMIELABORADOS.md`.
- Local: flujo 66/66, cambios 661/661, `etapas.mjs` 787/787, `base:frontend` sin errores. Revisión Opus: 1 P1 y 3 P2, corregidos con prueba. Pantallas con 220 materiales y 40 etapas simuladas (computadora, 768, 375).
- Base real: comprobaciones 6/6 y 2/2, huellas iguales 9 de 9, bitácora anotada.
- Recorrido real: administrador (crear, terminar etapa, reserva para la madre, cancelar en cascada) y operario (sin costos ni crear/cancelar; vista previa rechazada; entregó y terminó una etapa). El propietario revisó los PDF con su logo.
- Sin probar: dos usuarios a la vez sobre una familia; tiempos reales con volumen.

## Demostración para el cliente (cargada y comprobada el 30/11)
- «Empresa de prueba B»: 14 ítems, 5 fórmulas, OF 1–5 terminadas, pedido en curso OF 6–10 (7 cajones en proceso, 10 estructura en cola), 2 remitos. Recorrida en pantalla sin confirmar nada; saldos y reservas iguales a la prueba local; pasos en vivo ensayados en base local.
- Archivos en `docs/cliente/demo/` y `docs/cliente/preguntas_reunion_ventas.md` (sin commit). Datos de ejemplo pedidos por el propietario; no cambian la regla multirrubro del programa.
- Lo visto en la demo (un solo nivel, semielaborados como compra, «1 etapas») queda corregido en la 1.0.7. La base ya muestra la reposición nueva también en el sitio 1.0.6.

## Pendiente (en orden; plan con Opus y visto bueno por etapa). Prompt: `PROMPT_PROXIMA_SESION.md`
1. 1.0.7: confirmar commit y push, subir `dist/` a Hostinger (copia previa del sitio) y verificar.
2. Baja completa de empresa (diseño en `PLAN_REORGANIZACION.md`; incluir columnas de etapas; respaldo previo).
3. Compras al 100%: revisión de seguridad e integridad, roles compras y vendedor, documentos largos, logo en órdenes de compra y de pago.
4. Protecciones: cabeceras en `public/.htaccess`; segundo factor en Supabase/Hostinger/GitHub (no verificado).
5. Ordenamiento por etapas: nombres en español, importaciones Excel, botones de eliminar o archivar.
6. Ventas: **no empezar** antes de la reunión con el dueño. Alcance pedido: ventas, cobros, pagos, cuentas corrientes, cheques, finanzas completas y facturación. Operaciones sin facturar se registran y quedan trazables; no se construye ocultamiento al fisco ni doble contabilidad.
- Respaldos: pasar a Pro cuando el sistema esté listo; hasta entonces no cargar datos reales; restauración sin probar.
- Web comercial, Instagram y posicionamiento: para el futuro.

## Cuidados
- 005: un lote que vence no refresca reservas de OTROS materiales hasta que se muevan, se cree/cierre/cancele una orden o «Recalcular».
- 010: toda función nueva que use la aplicación necesita `grant execute ... to authenticated`.
- 011: deshacer en orden inverso (012, 011); deshacer 011 pierde el vínculo entre órdenes y sus etapas.
- Soporte: una sola sesión por cuenta; con dos pestañas la primera sigue diciendo «acceso completo» aunque el servidor ya la cortó. La empresa no ve el historial de ingresos. Sin segundo factor.
- Deshacer 004 se niega si hay documentos largos.

## No probado
Corte de internet en un cierre; roles vendedor y compras; documentos de compras/ventas con cientos de ítems; 500 líneas; «ya fabricada» con 500 insumos; tablet física; restaurar respaldo; volver a la versión anterior; vencimiento de soporte a las 4 horas.

## Datos de prueba en «Empresa de prueba»
OF 7–17 (15 y 17 activas), remito Nº 6; ítem `PT-ETAPAS`; materiales `VOL-001`–`VOL-220` y producto `VOL-PT` (generan muchos avisos de mínimo; archivar o borrar con la baja de empresa).

## Observaciones abiertas (no bloquean)
- Venta anulada Nº 1 en Rentabilidad con costo $114 y ganancia −$114 (¿anulación sin devolver stock?).
- «Envasado previsto» aparece al crear una orden aunque la empresa no tenga envases.
- Fórmulas: «¿Aplica factor de rendimiento?» se superpone con la unidad en pantallas angostas; contadores en plural con un solo ítem.
- Devolver de más se avisa después de confirmar. Componentes de fórmula sin orden fijo.
- «Depósito Depósito central» en el cierre; decimales con punto; «Disponible» sin unidad.
- Cuentas por cobrar avisa «cobros anteriores a la devolución» aun reintegrado. Inicio puede tardar ~1 min.
- Grilla de permisos no marca módulos no contratados. Plantilla Excel de un solo rubro (D-006). Zona horaria fija.
- Operario ve precios de venta (no costos) y permisos de otros roles; botones «Movimientos»/«Ver historial» lo llevan a pantalla restringida.
- Pendiente anterior: H-UX4 y Roles en 360 px; `post_stock_operation` a fondo; H-011b; H-008, H-010, H-012, H-003, H-002; P2 de la 047 y 048; revisión crítica de Ventas.

## Decisiones vigentes
- D-008/D-009: español en tablas, columnas y valores; desde el 26/11 lo nuevo nace en español, funciones incluidas. Cambios de base solo como archivo en `cambios/`. Opus analiza y planifica; Sonnet ejecuta.
- D-010: operario entrega y termina desde la orden; cancelar exige «Gestionar».
- D-011: una cuenta, una empresa; soporte completo y visto como «Soporte Dromux»; sin tope para el operario; sin segundo factor.
- Etapas (30/11): cada etapa fabrica la cantidad completa; la madre puede terminarse con etapas pendientes; cancelar la madre cancela las etapas en cola sin entregas; una orden por cada uso.
- El propietario aplica los SQL y hace o confirma los commits. Altas de usuarios y empresas manuales. Empresa nueva: `stock` y `produccion`.
- Ventas y órdenes de pago siguen limitadas a 40 ítems a propósito. IVA: precios sin IVA, informativo en la venta.
- D-005 paleta, D-006 multirrubro, D-007 volumen.

## Datos de sesión
- Nunca pedir ni recibir contraseñas: el propietario inicia sesión en el panel del navegador. Usa VS Code (Commit sin mensaje abre `COMMIT_EDITMSG` y queda a medias).
- Explicar en lenguaje simple. En el shell NO usar heredocs, `cat >` sin entrada, `awk` con `exit` ni `node -e` largos con comillas anidadas.

## Regla de mantenimiento
Reemplazar este resumen al avanzar; máximo 100 líneas. No marcar algo resuelto sin evidencia.
