# Estado — 30/12/2026

Dónde quedamos hoy. Máximo 100 líneas: se reemplaza, no se acumula. Lo que falta está en `HOJA_DE_RUTA.md`.

## Resumen
- El sitio `erp.dromux.com` informa **1.0.9.1** (22/12; confirmar qué se subió). Los archivos locales dicen 1.0.9. El rediseño completo (sesiones 0 a 12) está guardado en GitHub (`04c8bdd`), **sin publicar**. Próxima versión: **1.4.0**.
- La base real tiene aplicados los cambios 001 a 026 (sin 014 ni 015). Próximo libre: **027**.
- El código local incluye las sesiones 1 a 10 de Ventas, **sin publicar** (la 9 y la 10, además, sin commit). La 1.0.9 publicada sigue andando para administradores; no crear usuarios Vendedor para usar en el sitio hasta publicar la 1.4.0.
- Todavía **no apta para datos reales**: faltan respaldos y revisiones (`LANZAMIENTO.md`). El cliente no la usa hasta el visto bueno del dueño.
- Desde hoy se trabaja con un plan por pedido: `docs/COMO_TRABAJAMOS.md`.

## Próximo paso
0. **Dueño:** imprimir un remito (Ventas › Pedidos, pedido Nº 2, botón PDF) y mirar Entregas por si algo no se entiende.
0. **Dueño:** hacer el commit de las sesiones 9 y 10 de Ventas.
0. **Ventas, sesión 11** (Sonnet): pantallas de facturación y PDF. Mensaje en `planes/ventas/sesiones.md`. Empezar con una factura C enviada desde Supabase, después del 31/12 a las 02:36 (antes, el pase de ARCA lo tiene la computadora). No correr `arca:probar` antes de esa prueba.
1. **Dueño:** aprobar `planes/publicar-1.4.0.md` y responder sus 2 decisiones. El commit del rediseño ya lo hizo el dueño el 22/12; falta el del menú lateral.
2. Sesión 1 de ese plan, con Sonnet: prueba de guardados en «Empresa de prueba».
3. **Dueño:** responder las 6 decisiones de `planes/compras.md`. Es lo que sigue después de publicar.
4. `planes/formulas-cliente.md`, cerrado. **Dueño:** pasarle al dueño del negocio `referencias/formulas-cliente/no-cargadas-para-el-dueno.xlsx`; con sus respuestas se cargan las 7 que faltan. El dólar de «Colorear» ($ 1.655) se actualiza a mano en Compras › Proveedores › Cotizaciones del dólar. «Colorear» es la empresa del cliente, con datos reales: no usarla para pruebas.
5. Finanzas: se espera el Excel del cliente y faltan 5 decisiones del dueño. Las decisiones de Ventas están todas respondidas.

## Último trabajo
- **30/12, fórmulas del cliente, sesión 5 cerrada.** En «Colorear»: 109 fórmulas iguales a la planilla (5 revisadas por el dueño), 52 materiales, stock 0, 2 controles, 12 proveedores, 50 precios en dólares y dólar Banco Nación a $ 1.655. 7 fórmulas sin cargar. Sin cambios en la base ni en la aplicación.
- **30/12, Ventas sesión 10 cerrada.** Conexión con ARCA en modo de prueba construida: cambio 026, función `facturar-arca` y comandos `arca:*`. Probada con ARCA simulado (`arca.mjs` y `base:probar` completo, sin fallas). El ARCA de prueba autorizó factura y notas C, también con cortes. 026 aplicado y verificado (9 huellas iguales). Función publicada en Supabase: responde y rechaza sin sesión; falta enviar un comprobante desde ahí.
- **30/12, Ventas sesión 9 cerrada.** Cambio 025 aplicado y verificado (9 huellas iguales): comprobantes, notas, puntos de venta y marca calculada; selector de marca en Nueva venta. Normas de ARCA verificadas. `facturacion.mjs` 245/245 y `base:probar` completo.
- **29/12, Ventas sesión 8 cerrada.** Pantalla Ventas › Cobranzas (reemplaza Cobros a clientes): vencido primero, recibo con varios medios y PDF, resumen de cuenta, anular, saldo a favor y devolución. Probada en copia local (221 deudores) y en «Empresa de prueba» (recibos 7 y 8, anulados; saldos iguales). Sin cambios en la base.
- **29/12, Ventas sesión 7 cerrada.** Cambio 024 aplicado y verificado (9 huellas iguales): total a cobrar con IVA según la marca, cuenta corriente, recibos con varios medios, señas, saldo a favor y cheques. `cobranzas.mjs` 168/168, `base:probar` completo y recorrido en navegador contra una copia local. Sin pantalla de cobranzas todavía; cobrar y anular probado en la base real con la 1.0.9; falta con dos personas a la vez.
- **29/12, Ventas sesión 6 cerrada.** Pantalla de Entregas, remito con quién recibió y devolución desde el pedido. Probada en copia local con datos inventados; sin cambios en la base. Probada también en la base real («Empresa de prueba»: pedido Nº 2, ventas 8 a 10, remitos 13 a 15). Falta imprimir en papel y tablet física.
- **29/12, Ventas sesión 5 cerrada.** Cambio 023 aplicado y verificado (9 huellas iguales): entregar pedidos por partes, remito unido al pedido, devolver o anular. `entregas.mjs` 175/175 y `base:probar` completo. Sin pantallas todavía; falta entregar en la base real y con dos personas a la vez.
- **29/12, Ventas sesión 4 cerrada.** Pantalla Ventas › Pedidos (pedidos y cotizaciones); «Presupuesto» pasa a «Cotización». Probada en copia local y en la base real («Empresa de prueba»; quedan cancelados el pedido Nº 1 y las OF 26 y 27). Sin cambios en la base.
- **29/12, Ventas sesión 3 cerrada.** Pantalla de Clientes con ficha, tipos, filtros e importación desde Excel. `clientes.mjs` 12/12 y `base:probar` completo. Probada con datos inventados; falta recorrerla con sesión real.
- **29/12, Ventas sesión 2 cerrada.** Cambio 022 aplicado y verificado (9 huellas iguales): ficha comercial del cliente, pedidos con precio guardado y mercadería apartada, autorizaciones y fabricar lo que falta. `pedidos.mjs` 198/198, `base:probar` completo sin fallas y revisión crítica con 8 correcciones. Sin pantallas todavía; falta crear pedidos en la base real y con dos personas a la vez.
- **29/12, Ventas sesión 1 cerrada.** Cambio 021 aplicado y verificado (9 huellas iguales). Permisos de Ventas por pantalla, ventas propias o de todos, venta sin Stock, cobros dentro de Ventas y tres plantillas de rol. `ventas.mjs` 93/93, `base:probar` completo sin fallas y circuito completo en navegador contra una copia local. Sin publicar. `base:probar` ahora corre todas las pruebas de a cuatro (cerca de un minuto) y acepta nombres: `npm run base:probar -- ventas`.
- **23/12, planes de Ventas y Finanzas.** Solo documentos: dos planes (17 y 16 sesiones), dos PDF y dos Excel para el cliente. Se leyeron `Tesoreria/`, la estructura de la base de DromuxCRM (sin datos de clientes), seis sistemas de la competencia y las normas de ARCA. Hallazgo: «Presupuesto» hoy es una cotización sin vender y el dueño lo pide como venta sin factura; el dueño aprobó llamar «Cotización» a lo primero. Pendiente de verificar en ARCA: remito, contingencia y MiPyME.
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
- Roles gerente de ventas, administración y supervisor con usuarios reales; dos usuarios a la vez en Compras y pagos.
- Pantallas de soporte, empresa suspendida y alta de empresa con el diseño nuevo.
- Compras y ventas con cientos de ítems reales; envasado con lotes; anulación con merma.
- Restaurar un respaldo y volver a una versión anterior.

## Entorno y autorización
- Base en uso: `nummzswhycklmzbgacnl` (`.env.local`; conector «Supabase nuevo», solo lectura). La vieja `drcexqsewiwfhiowrgtv` es el conector «Supabase Dromux — lectura»; «DromuxCRM» es otro proyecto. No tocar ninguna de las dos.
- Autorizado: cambios locales. Commit, publicación y borrado de datos: con confirmación. Los SQL los aplica el dueño en el SQL Editor.
- Publicar: el dueño sube a mano el contenido de `dist/` (con `.htaccess`) a Hostinger. Un solo número de versión en commit, `public/meta.json` y `public/updates.json`. `scripts/release.mjs` no admite versiones con puntos.
- Rama `main`, último commit `706fe07` (Ventas, sesión 8), igual que GitHub.

## Usuarios y datos de prueba
- «Colorear» es la empresa del cliente: datos reales, **no usarla para pruebas** ni crear órdenes de ensayo.
- `demo@dromuxerp.com` (administrador) y `operario@dromuxerp.com`, en «Empresa de prueba». Dos sesiones a la vez: `localhost` y `127.0.0.1`. Las inicia el dueño; nunca pedir contraseñas.
- «Empresa de prueba B» es la demostración, con la cuenta personal del dueño: **no modificar sus datos**. Guía en `docs/cliente/demo/`.
- En «Empresa de prueba»: ventas 1 a 7, rol «Vendedor de prueba» sin personas, órdenes 7 a 21, orden de compra Nº 3 recibida en parte, rol «Compras de prueba» sin personas y materiales `VOL-001` a `VOL-220` (generan muchos avisos), y 16 fichas `ENS-*` con 12 fórmulas del ensayo de importación, y 40 fichas `EF-*` con 6 fórmulas reales, stock de prueba y las órdenes 24 y 25 terminadas.

## Cuidados técnicos
- Toda función nueva de la base necesita `grant execute ... to authenticated`.
- Deshacer cambios en orden inverso. Deshacer 011 pierde el vínculo entre órdenes y etapas; deshacer 004 se niega si hay documentos largos.
- `npm run base:frontend` muestra 6 posibles restos conocidos: son valores de pantalla, no errores.
- En la terminal, evitar textos largos con comillas anidadas: usar un archivo temporal.
