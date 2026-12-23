# Estado — 22/12/2026

Dónde quedamos hoy. Máximo 100 líneas: se reemplaza, no se acumula. Lo que falta está en `HOJA_DE_RUTA.md`.

## Resumen
- El sitio `erp.dromux.com` tiene la **1.0.9**. El rediseño completo (sesiones 0 a 12) está guardado en GitHub (`04c8bdd`), **sin publicar**. Próxima versión: **1.4.0**.
- La base real tiene aplicados los cambios 001 a 020 (sin 014 ni 015). Próximo libre: **021**.
- Todavía **no apta para datos reales**: faltan respaldos y revisiones (`LANZAMIENTO.md`). El cliente no la usa hasta el visto bueno del dueño.
- Desde hoy se trabaja con un plan por pedido: `docs/COMO_TRABAJAMOS.md`.

## Próximo paso
1. **Dueño:** aprobar `planes/publicar-1.4.0.md` y responder sus 2 decisiones. El commit del rediseño ya lo hizo el dueño el 22/12; falta el del menú lateral.
2. Sesión 1 de ese plan, con Sonnet: prueba de guardados en «Empresa de prueba».
3. **Dueño:** responder las 6 decisiones de `planes/compras.md`. Es lo que sigue después de publicar.
4. `planes/formulas-cliente.md`: sesiones 1 y 2 cerradas; la 3 (importar desde Excel) también; la 4 (revisión y ensayo) cerrada; sigue la 5 (carga en Colorear) con Sonnet, después de que revisen las 6 fórmulas de ensayo. En paralelo, el dueño del negocio responde `referencias/formulas-cliente/revision-para-el-dueno.xlsx` (fuera de Git); hace falta antes de la sesión 5.

## Último trabajo
- **22/12, fórmulas del cliente, sesión 4 cerrada.** Cambio 020 aplicado y verificado (9 huellas iguales). 7 fallas corregidas; las principales: órdenes rechazadas por decimales y «Terminar» trabado después de entregar. Las 112 fórmulas coinciden con el Excel; 6 cargadas en «Empresa de prueba» y dos órdenes completas (100 L → 99 kg).
- **22/12, fórmulas del cliente, sesión 3 cerrada.** Importar fórmulas desde Excel: `importar.mjs` 14/14 y probado guardando en «Empresa de prueba» (corte, reintento, reemplazo, 200 componentes).
- **22/12, fórmulas del cliente, sesión 2 cerrada (PDF aprobado).** Pantallas y PDF con unidad de carga y controles por empresa. Probado con datos simulados; nada guardado en la base. No cargar unidades de carga en datos reales antes de publicar: la 1.0.9 las mostraría en kilos.
- **22/12, fórmulas del cliente, sesión 1 cerrada.** Cambio 019 aplicado y verificado (9 huellas iguales): unidad de carga por fórmula (se carga en litros, sale en kilos) y controles de la hoja por empresa. Prueba nueva `carga.mjs` 100/100 y `base:probar` completo sin fallas. Sin cambios en pantallas.
- **22/12, plan de fórmulas del cliente.** Excel de 117 fórmulas leído y controlado: 112 listas y 5 apartadas. Solo documentos; nada cargado.
- **22/12, menú lateral nuevo.** Cada módulo despliega sus pantallas con línea en árbol; un botón en el borde lo angosta a íconos con panel flotante (se recuerda en el equipo). Mismos permisos y candados. Probado con usuario simulado a 375, 1024 y 1280 px, teclado y toque simulado; falta verlo con sesión real y en tablet física. En computadora ya no hay pestañas de módulo: el título dice módulo › pantalla. El sistema usa todo el ancho del monitor.
- **22/12, limpieza y método.** 115 archivos viejos quitados (base anterior, evidencias y planes cumplidos), recuperables según `HISTORIAL.md`. Documentos unidos en pocos archivos, plantilla de plan y skills `erp-planificar`, `erp-sesion` y `erp-cerrar`. El código no tenía archivos sin uso. Sin cambios en la aplicación ni en la base.
- **22/12, sesión 12 del rediseño.** Recorrido de 40 pantallas de 360 a 1440 px, operario real y cinco roles simulados, teclado, red lenta, error de red y 220 filas simuladas. Correcciones de contraste, tamaños, botón de confirmar ilegible y datos que no correspondían al rol.
- **22/12, recepción de compras.** Cambio 018 aplicado y probado en la app con el rol de compras.

## Sin probar
- Guardados con las pantallas nuevas: solo probados importar ítems y fórmulas, y una orden con entrega y cierre.
- Tablet física, lector de pantalla y corte de internet durante un cierre.
- Roles vendedor, finanzas y supervisor con usuarios reales; dos usuarios a la vez en Ventas, Compras y pagos.
- Pantallas de soporte, empresa suspendida y alta de empresa con el diseño nuevo.
- Compras y ventas con cientos de ítems reales; envasado con lotes; anulación con merma.
- Restaurar un respaldo y volver a una versión anterior.

## Entorno y autorización
- Base en uso: `nummzswhycklmzbgacnl` (`.env.local`; conector «Supabase nuevo», solo lectura). La vieja `drcexqsewiwfhiowrgtv` es el conector «Supabase Dromux — lectura»; «DromuxCRM» es otro proyecto. No tocar ninguna de las dos.
- Autorizado: cambios locales. Commit, publicación y borrado de datos: con confirmación. Los SQL los aplica el dueño en el SQL Editor.
- Publicar: el dueño sube a mano el contenido de `dist/` (con `.htaccess`) a Hostinger. Un solo número de versión en commit, `public/meta.json` y `public/updates.json`. `scripts/release.mjs` no admite versiones con puntos.
- Rama `main`, último commit `04c8bdd` (1.0.9 UX/UI), igual que GitHub.

## Usuarios y datos de prueba
- `demo@dromuxerp.com` (administrador) y `operario@dromuxerp.com`, en «Empresa de prueba». Dos sesiones a la vez: `localhost` y `127.0.0.1`. Las inicia el dueño; nunca pedir contraseñas.
- «Empresa de prueba B» es la demostración, con la cuenta personal del dueño: **no modificar sus datos**. Guía en `docs/cliente/demo/`.
- En «Empresa de prueba»: órdenes 7 a 21, orden de compra Nº 3 recibida en parte, rol «Compras de prueba» sin personas y materiales `VOL-001` a `VOL-220` (generan muchos avisos), y 16 fichas `ENS-*` con 12 fórmulas del ensayo de importación, y 40 fichas `EF-*` con 6 fórmulas reales, stock de prueba y las órdenes 24 y 25 terminadas.

## Cuidados técnicos
- Toda función nueva de la base necesita `grant execute ... to authenticated`.
- Deshacer cambios en orden inverso. Deshacer 011 pierde el vínculo entre órdenes y etapas; deshacer 004 se niega si hay documentos largos.
- `npm run base:frontend` muestra 6 posibles restos conocidos: son valores de pantalla, no errores.
- En la terminal, evitar textos largos con comillas anidadas: usar un archivo temporal.
