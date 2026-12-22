# Lista de lanzamiento — controles del 30/11/2026, revisada el 22/12/2026

Estado: **1.0.9 publicada con datos de prueba. Todavía no apta para datos reales** (respaldo pendiente). «No probado» nunca significa «funciona».

## Antes de publicar (obligatorio)
- [x] Cambios 001 a 018 (sin 014 ni 015) aplicados en la base nueva y verificados (9 huellas iguales).
- [x] Decisiones de seguridad (tabla de abajo).
- [x] Cuenta de soporte cargada y soporte probado por pantalla (29/11; se corrigió la demora al volver a la empresa propia, ya publicado).
- [x] Ingreso y salida de administrador y operario repetidos (29/11).
- [x] Supabase: Site URL `https://erp.dromux.com` y Redirect `https://erp.dromux.com/**` (29/11, informado por el propietario).
- [ ] Copia de respaldo: el propietario pasa a Pro cuando el sistema esté listo. Sin respaldo no se cargan datos reales.
- [x] El servidor (Hostinger) no da error al recargar una ruta interna (29/11, sitio actual).
- [x] `.htaccess` del servidor incorporado como `public/.htaccess` (29/11; viaja en `dist/`).
- [x] Versión 1.0.5 publicada y `public/meta.json` igualado (29/11).
- [x] Commit «DromuxERP 1.0.5» subido a GitHub.
- [ ] Copia del sitio anterior guardada, para poder volver (sin confirmar).
- [x] Armado con `npm run build` y subido a mano; verificado sin ingresar (base nueva, `.htaccess` activo).
- [x] Ingreso en el sitio publicado (29/11, informado por el propietario).
- [ ] Pruebas de roles y dos empresas traducidas a la base nueva y corridas (`supabase/base_nueva/pruebas/por_traducir/`).
- [ ] Guardados probados con las pantallas de la 1.4.0 (`planes/publicar-1.4.0.md`).
- [ ] Cabeceras de seguridad en `public/.htaccess` (el sitio todavía no las envía).

## Seguridad (revisión con Opus)
Sin fugas entre empresas, sin costos expuestos al operario ni claves secretas en el sitio. Esquema `private` no expuesto; registro público y anónimo desactivados.

| N.º | Tema | Resultado (27/11) |
|---|---|---|
| S1 | El operario declara cualquier cantidad fabricada | Aceptado: sin tope (queda el autor) |
| S2 | Cualquiera podía crear empresas | Corregido (006) |
| S3 | Editar controles de una orden terminada perdía «sin envasar» | Corregido (007); se sigue pudiendo editar |
| S4 | Funciones futuras nacían abiertas | Corregido (010) |
| S5 | Soporte | Acceso completo con motivo, 4 horas y registro (008); visto como «Soporte Dromux» (009). Sin segundo factor |
| S6 | Sin tope al entregar material | Aceptado |
| S7 | Operario ve precios de venta y permisos de otros roles | Sigue igual |

Riesgos aceptados a revisar con clientes reales: la empresa no ve el historial de ingresos de soporte; conviene mencionar el acceso de soporte en las condiciones del servicio; la cuenta de soporte abre todas las empresas (contraseña única y fuerte).

Sin revisar: gran parte de las funciones de ventas, compras y finanzas; archivos adjuntos (Storage); disparadores y vistas.

## Probado el 27/11 en la base nueva (empresa de prueba)
- Orden: crear, iniciar, remito parcial, entrega sin remito, devolver, terminar con ajustes, cancelar. Saldos exactos.
- Rechazos correctos: devolver de más, cancelar con materiales entregados, anular remito de orden terminada.
- Doble clic al emitir y al terminar: una sola operación.
- Dos usuarios a la vez: por el último stock entra uno; cerrar la misma orden, uno; 3 reintentos iguales, un movimiento.
- 220 materiales y fórmula de 220 componentes: fórmula, orden, remito de 110 ítems, cierre y PDF.
- Tablet 768 y 1024 de ancho (simulada): sin desbordes tras las correcciones.
- PDF (texto): remito, orden de fabricación sin costos, presupuesto, orden de compra, orden de pago.

## No probado
- Vencimiento de soporte a las 4 horas; corte de internet durante un cierre; roles vendedor y compras reales.
- Órdenes de compra, recepciones, ventas y presupuestos con cientos de ítems en pantalla; 500 líneas.
- Aspecto visual de los PDF (se revisó el texto) y tablet física.
- Restaurar un respaldo, volver a la versión anterior, vigilancia de errores y responsable del piloto.
