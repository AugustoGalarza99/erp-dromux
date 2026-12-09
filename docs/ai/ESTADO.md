# Estado — cierre del 30/11/2026: 1.0.7 sin publicar; Compras planificado, sin empezar

## Objetivo siguiente
Publicar la 1.0.7 y cerrar Compras según `PLAN_COMPRAS.md`, un lote por vez. La base NO está lista para datos reales (faltan respaldos y revisiones). El cliente NO usa el sistema hasta el visto bueno del propietario.

## Rama, commit y cambios
- `main` = `origin/main` en `85f6ae2` «DromuxERP 1.0.7». Cada versión usa un solo número en commit, `public/meta.json` y `updates.json`; próxima 1.0.8.
- SIN commit al cerrar (lo hace el propietario; mensaje sugerido «DromuxERP 1.0.7 (notas, carga por pantalla y plan de Compras)»): `docs/ai/`, `.claude/skills/frontend-design/`, `src/aplicacion/{App.jsx,pantallas.js}`, `AdminLayout.jsx`, `CargaPantalla.*`, `LimitePantalla.jsx`, `estilos/modulos.js`, `main.jsx`, `vite.config.js`.
- `dist/` conserva la 1.0.7 del commit `85f6ae2`. `npm run build` la reemplaza e incluye la carga bajo demanda.

## Entorno y autorización
- Base NUEVA `nummzswhycklmzbgacnl` (`.env.local`; conector «Supabase nuevo», solo lectura). Base VIEJA `drcexqsewiwfhiowrgtv` sin uso; «Supabase Dromux — lectura» es la vieja y «DromuxCRM» otro proyecto.
- Autorizado: cambios locales. Los SQL los aplica el propietario. Commit y publicación requieren su confirmación.
- Sitio `erp.dromux.com`: el propietario sube a mano el contenido de `dist/` (con `.htaccess`) a Hostinger. `scripts/release.mjs` no admite versiones con puntos.
- Usuarios de prueba: `demo@dromuxerp.com` (administrador) y `operario@dromuxerp.com` en «Empresa de prueba»; «Empresa de prueba B» es de la cuenta personal del propietario. Dos sesiones: `localhost` y `127.0.0.1`.

## Realizado y verificado el 30/11
- 1.0.6 publicada: 18 archivos idénticos a `dist` y rutas internas 200 (sin recorrido con sesión).
- 1.0.7 (`PLAN_1_0_7.md`): materiales de todos los niveles, reposición «comprar/fabricar», plurales, envasado, Fórmulas, nota en venta anulada, desborde en celular.
- `cambios/013` aplicado por el propietario: 4/4 controles, huellas 9 de 9, registro y bitácora. Local: flujo 66/66, cambios 661/661, etapas 787/787, niveles 715/715. Opus sin P1.
- Carga bajo demanda: compila, `base:frontend` sin errores, 2207 reglas de estilo iguales a las anteriores, 13 pantallas revisadas en computadora. Una hoja de módulo nueva se agrega a `estilos/modulos.js`.
- Rediseño probado y descartado por el propietario; estilos revertidos (D-012).

## Propuesto, sin aprobar ni implementar
- `PLAN_COMPRAS.md`: 8 lotes, 6 decisiones del propietario. Cambios de base desde el 015.
- `PLAN_ETAPA_2_BAJA_EMPRESA.md`: EN PAUSA; el 014 queda reservado.
- `PLAN_FORMULA_PROCESOS.md` (07/12): procesos internos en Fórmulas. IMPLEMENTADO LOCAL, sin aplicar ni commitear: `cambios/016` (+deshacer, comprobaciones), `pruebas/procesos.mjs` 144/144 (en `base:probar`; flujo 66, cambios 661, etapas 787, niveles 715 sin regresión), `ProcesosFormula.jsx`, `FormulasPage.jsx`, `production.js/css`; compila y `base:frontend` sin errores. Las líneas actuales siguen siendo el total (stock no cambia).
  - 016 APLICADO por el propietario (07/12): 6/6 controles, 9 huellas iguales, registro y bitácora al día. Probado en navegador con demo en «Empresa de prueba» (PT-001): tildar, 2 procesos con el mismo material (total 5+2,5=7,5 comprobado en base), guardar, reabrir, destildar y celular 375 px sin desborde; PT-001 restaurado (versión 3, mismas 3 líneas). Falta probar: operario/solo lectura, 200+ componentes en pantalla, tablet.
  - 08/12 PDF de la orden: `productionJobPdf.js` agrupa los materiales por proceso (título «PROCESO n: nombre», instrucciones, cantidades repartidas en proporción para que la suma = lo previsto; lo que no esté en ningún proceso va a «Otros materiales»). La orden recibe la fórmula vigente desde `ProductionOrdersPage.jsx`; no hay snapshot de procesos en la orden (si se editan los procesos después, el PDF usa los vigentes). Probado con script (3 y 240 líneas, 2 procesos) y compila; SIN probar en navegador con la cuenta de «Empresa de prueba B» ni con OK por línea.
  - Con el 016 aplicado ya se puede publicar el frontend (commit y publicación los hace el propietario). «OK» por línea y avance por proceso = lote aparte. Usé 016 (014 y 015 reservados) y tope de 20 procesos: confirmar.
  - Cuidado: la cuenta personal solo ve «Empresa de prueba B» (demostración) y para entrar a «Empresa de prueba» ofrece «Entrar como soporte»; usar `demo@dromuxerp.com`.

## Hallazgos abiertos
- P1: no se reciben las líneas 100–200 de una orden de compra; el rol compras no puede recibir (H-C01, H-C02).
- Resto de Compras en `HALLAZGOS.md` (H-C03 a H-C08).
- El sitio sigue sin cabeceras de seguridad.

## Bloqueos y pendientes del propietario
- Hacer el commit y subirlo; publicar la 1.0.7 (copia previa del sitio).
- Responder las 6 decisiones de Compras.
- Ventas: no empezar antes de la reunión con el dueño (`docs/cliente/preguntas_reunion_ventas.md`).
- Pasar Supabase a Pro antes de datos reales; restauración sin probar.

## Próximo paso ejecutable
1. `git status`, `git log -3` y versión en `https://erp.dromux.com/meta.json`.
2. Publicar o verificar la 1.0.7.
3. Mostrar en simple el lote 1 de Compras, esperar visto bueno, crear `cambios/015` y `pruebas/compras.mjs`; `npm run base:probar` y `npm run base:frontend`; revisión crítica Opus.

## Orden acordado después de Compras
Protecciones (cabeceras en `public/.htaccess`; segundo factor en Supabase, Hostinger y GitHub) → ordenamiento (nombres en español, importaciones Excel, eliminar o archivar; se recomendó pasarlo después de Ventas, sin decidir) → Ventas completa tras la reunión (ventas, cobros, pagos, cuentas corrientes, cheques, finanzas y facturación).

## No probado
Operario en las pantallas nuevas de la 1.0.7; dos usuarios a la vez sobre una familia de órdenes; corte de internet en un cierre; roles vendedor y compras; compras y ventas con cientos de ítems; 500 líneas; tablet física; celular tras revertir el diseño; restaurar respaldo; volver a una versión anterior; vencimiento de soporte a las 4 horas.

## Demostración y datos de prueba
- «Empresa de prueba B»: demostración cargada y comprobada (`docs/cliente/demo/`); NO modificar sus datos. La base nueva ya muestra la reposición nueva también en el sitio 1.0.6.
- «Empresa de prueba»: OF 7–17 (15 y 17 activas), remito Nº 6, `PT-ETAPAS`, materiales `VOL-001`–`VOL-220` y `VOL-PT` (generan muchos avisos de mínimo).

## Cuidados
- 005: un lote que vence no refresca reservas de OTROS materiales hasta que se muevan, cambie una orden o se use «Recalcular».
- 010: toda función nueva de la aplicación necesita `grant execute ... to authenticated`.
- Deshacer en orden inverso (013, 012, 011); deshacer 011 pierde el vínculo entre órdenes y etapas. Deshacer 004 se niega si hay documentos largos.
- Soporte: una sola sesión por cuenta; la empresa no ve el historial de ingresos; sin segundo factor.

## Observaciones abiertas (no bloquean)
- Anular una venta no obliga a elegir si la mercadería vuelve (se resuelve en Ventas).
- Devolver de más se avisa después de confirmar. Componentes de fórmula sin orden fijo.
- «Depósito Depósito central» en el cierre; decimales con punto; «Disponible» sin unidad.
- Cuentas por cobrar avisa «cobros anteriores a la devolución» aun reintegrado. Inicio puede tardar ~1 min.
- Grilla de permisos no marca módulos no contratados. Plantilla Excel de un solo rubro (D-006). Zona horaria fija.
- Operario ve precios de venta y permisos de otros roles; «Movimientos»/«Ver historial» lo llevan a pantalla restringida.
- Anteriores: H-UX4 y Roles en 360 px; `post_stock_operation` a fondo; H-011b; H-008, H-010, H-012, H-003, H-002; P2 de la 047 y 048; revisión crítica de Ventas.

## Decisiones vigentes (detalle en `DECISIONES.md`)
D-005 paleta; D-006 multirrubro; D-007 volumen; D-008/D-009 español y cambios de base solo en `cambios/`; D-010 operario; D-011 soporte y una empresa por cuenta; D-012 diseño; D-013 etapas y reposición; D-014 operaciones sin facturar. Opus analiza y planifica; Sonnet ejecuta. Etapas: cada una fabrica la cantidad completa. Órdenes de pago y ventas limitadas a 40 ítems; precios sin IVA.

## Datos de sesión
- Nunca pedir ni recibir contraseñas. El propietario usa VS Code (Commit sin mensaje abre `COMMIT_EDITMSG` y queda a medias). Explicar en lenguaje simple.
- En el shell NO usar heredocs, `cat >` sin entrada, `awk` con `exit` ni `node -e` largos con comillas anidadas.

## Regla de mantenimiento
Reemplazar este resumen al avanzar; máximo 100 líneas. No marcar algo resuelto sin evidencia.
