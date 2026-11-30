# Estado — 30/11/2026: 1.0.6 lista en local (órdenes por etapas), falta commit y publicar; en línea sigue la 1.0.5

## Resumen en una frase
La 1.0.5 está publicada en `erp.dromux.com` sobre la base nueva (con datos de prueba). NO está lista para datos reales: faltan respaldos y revisiones. El cliente NO usa el sistema hasta el visto bueno del propietario.

## Publicación (29/11, consulta de solo lectura, sin ingresar)
- Commit `fd1dc9f` «DromuxERP 1.0.5», igual que `origin/main`. Nombre de commit = versión de `public/meta.json` y `updates.json`.
- Publicado: `meta.json` y `updates.json` 1.0.5; el programa apunta solo a la base nueva, sin `sb_secret_`/`service_role` ni mapa de código; rutas internas 200; `.env`, `.git/config` y `.htaccess` responden 403.
- `public/meta.json` del proyecto decía 1.0.5.2: igualado a lo publicado (sin commit).
- Faltan cabeceras `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` y HSTS (agregar en `public/.htaccess` y probar). Comprobado otra vez tras volver a subir el sitio: siguen sin enviarse.
- El propietario informa (29/11): ingreso probado en el sitio publicado y direcciones cargadas en Supabase.

## Retomar en otra PC
Ver `CAMBIO_DE_PC.md`. Prompt: `PROMPT_PROXIMA_SESION.md` (actualizado 29/11).

## Evidencia y entorno
- Base NUEVA `nummzswhycklmzbgacnl` (desde el 29/11 en `.env.local`; conector Supabase de solo lectura). Base VIEJA `drcexqsewiwfhiowrgtv` intacta (configuración guardada en `.env.vieja.local`, sin uso); el código ya no funciona contra ella.
- 29/11: `npm run dev` y `npm run build` usan la base nueva; se quitaron `dev:nueva` y `build:nueva`. Lo que más abajo cita esos nombres o el puerto 5174 es anterior al cambio.
- `cambios/001`–`010` aplicados por el propietario; 27/11 `base:registro` y 9 huellas iguales (205 funciones, 81 políticas).
- Local (27/11): `base:probar` flujo 66/66 y cambios 661/661; `base:frontend` sin errores; `build:nueva` correcto.
- **Publicar con `npm run build`**. El propietario sube a mano el contenido de `dist/` (incluido `.htaccess`) a `erp.dromux.com` (provisorio).
- Usuarios de prueba: `demo@dromuxerp.com` (administrador) y `operario@dromuxerp.com` en «Empresa de prueba». «Empresa de prueba B» la administra la cuenta personal del propietario. Dos sesiones a la vez: `localhost:5173` y `127.0.0.1:5173`.

## PC nueva (revisada 29/11, `D:\Augusto\Dromux\erp-dromux`)
- Correcto: Git al día en `037e399` («1.0.5.1»), `.env.nueva.local` (base nueva, clave publicable), conector «Supabase nuevo» en solo lectura con 9 huellas iguales, `build:nueva` (armado en carpeta temporal; sin clave `sb_secret_`). Node 22.19.0 (antes 26.13.1).
- El propietario corrió `npm ci` y `base:probar`: flujo 66/66, cambios 661/661, 0 fallas (9 avisos del revisor estático).
- El conector «Supabase Dromux — lectura» es la base vieja; «DromuxCRM» es otro proyecto.
- 29/11: **soporte cargado y verificado** (1 operador activo = cuenta del propietario, única administradora de «Empresa de prueba B»).

## Soporte probado por pantalla (29/11, `localhost:5174`, base nueva)
- Correcto: motivo obligatorio, insignia «acceso completo», costos visibles, no figura en Usuarios, presupuesto Nº 4 y pedido interno Nº 4 firmados «Soporte Dromux», sesión vencida en la base al volver a la empresa propia y al cerrar sesión, 3 ingresos registrados.
- **Corregido** (`AuthContext.jsx`, sin commit): al volver de soporte quedaba «Preparando tu espacio…» decenas de segundos (un segundo borrado de datos pisaba la carga de permisos). Repetido: carga en menos de 3 s; `build:nueva` correcto.
- No probado: vencimiento a las 4 horas estando dentro (misma limpieza, otra rama); dos pestañas.
- Administrador (`demo`, 29/11): solo ve su empresa, sin insignia de soporte, Usuarios/presupuestos/pedidos/órdenes/Inicio cargan, ve lo de soporte como «Soporte Dromux»; al cerrar sesión vuelve al ingreso, una ruta interna redirige y no queda nada en el navegador salvo la versión. Un error 400 en consola alrededor del ingreso, no repetido al recargar (hipótesis: intento de contraseña fallido).
- A revisar: en Rentabilidad la venta anulada Nº 1 muestra costo $114 y ganancia −$114 (¿anulación sin devolver stock?). Presupuestos 1–3 figuran «Usuario» aunque el perfil hoy dice «Demo» (hipótesis: creados antes del 002).

- Operario (29/11): ve solo su empresa; Inicio sin importes; bloqueados costos, presupuestos, usuarios, fórmulas, órdenes de compra y movimientos; órdenes y stock sin importes ni costos; ve solo sus pedidos; cierre de sesión limpio. Solo se revisaron pantallas, no respuestas del servidor (eso queda cubierto por pruebas locales y la revisión del 27/11). Menor: le aparecen botones «Movimientos»/«Ver historial» que llevan a pantalla restringida.

## Hosting (29/11, consulta de solo lectura a `erp.dromux.com`)
- Hostinger (hPanel). `http` redirige a `https`; rutas internas responden 200 con la página (no hay 404 al recargar). Página sin caché.
- `.htaccess` del servidor (pasado por el propietario) copiado sin cambios en `public/.htaccess`.
- El sitio anterior (1.0.4.1) usaba la base vieja; volver atrás = restaurar la copia de esos archivos (si el propietario la guardó).
- `scripts/release.mjs` no admite versiones con puntos (se edita a mano).

## Pendiente inmediato (orden pedido el 30/11; plan con Opus y visto bueno por etapa)
1. **Etapa 1 hecha en local (30/11), sin aplicar, sin publicar y sin commit** (detalle: `PLAN_ETAPAS_SEMIELABORADOS.md`). Órdenes por etapas (`cambios/011`), logo en remitos (`cambios/012`), PDF de orden y remito rehechos.
   - Probado en local: flujo 66/66, cambios 661/661, `etapas.mjs` 787/787, `base:frontend` sin errores, compila; PDF revisados a la vista; pantallas con 220 materiales y 40 etapas simuladas (computadora, 768 y 375). Revisión Opus: 1 P1 y 3 P2, corregidos y con prueba.
   - 30/11: el propietario aplicó 011 y 012 (comprobaciones 6/6 y 2/2); registro regenerado, huellas iguales 9 de 9, `BITACORA.md` anotada.
   - 30/11, recorrido con sesión de administrador (base real, «Empresa de prueba»): vista previa, OF 12 con etapas 13 y 14, OF 14 terminada y sus 5 kg reservados para la 12, cancelación de la 12 (canceló la 13, dejó la 14, liberó reservas); sin errores en consola. Corregido: la orden madre tomaba el color de borde de una etapa.
   - Datos creados: fórmulas de SE-001 y SE-MASA, ítem y fórmula `PT-ETAPAS`.
   - 30/11, operario (pantalla y servidor): ve la familia sin costos; sin «Nueva orden», cancelar ni eliminar; vista previa de etapas rechazada (403, esperado); inició, entregó y terminó OF 16 y sus 2 kg quedaron reservados para OF 15. Quedan activas OF 15 y 17 (datos de prueba).
   - 30/11: el propietario revisó los PDF con su logo (conforme). A pedido suyo, el envasado sale solo si la orden lo lleva. Versión 1.0.6 en `meta.json` y `updates.json`; `base:frontend` sin errores; `dist/` armado con la 1.0.6 (sin claves secretas; solo base nueva).
   - **Próximo:** confirmar commit «DromuxERP 1.0.6», subir `dist/` a Hostinger y probar en el sitio; después, etapa 2 (baja completa de empresa).
   - Sin probar: dos usuarios a la vez sobre una familia; tiempos en la base real con volumen (local: 31 órdenes 0,7 s; remito de 110 ítems con 40 órdenes abiertas +30 %); PDF y logo con sesión real.
   - Visto, previo: en Fórmulas, «¿Aplica factor de rendimiento?» se superpone con la unidad en pantallas angostas; contadores en plural con un solo ítem («1 insumos»).
2. Baja completa de empresa (diseño en `PLAN_REORGANIZACION.md`; probar en local; recordar respaldo).
3. Ordenamiento por etapas: nombres en español, importaciones Excel, botones de eliminar o archivar.
4. Protecciones: cabeceras en `public/.htaccess` y segundo factor en Supabase/Hostinger/GitHub (no verificado).
- Después: revisión crítica (Opus) de ventas, compras, finanzas, Storage, disparadores y vistas; empezar por la venta anulada con pérdida; roles vendedor y compras.
- Respaldos: decisión del propietario, pasar a Pro cuando el sistema esté listo. Hasta entonces no cargar datos reales; restauración sin probar.
- Web comercial, Instagram y posicionamiento: para el futuro (carpeta y repositorio aparte).

## Hecho el 27/11
- Órdenes, doble clic, dos usuarios a la vez, volumen (220 componentes; remito de 110 ítems 1,3 s), tablet simulada y texto de 5 PDF: correcto. Detalle en `LANZAMIENTO.md` y `BITACORA.md` (004–010).
- Dos revisiones de seguridad y dos diseños con Opus; sin P0.

## Cuidados
- 005: un lote que vence no refresca reservas de OTROS materiales hasta que se muevan, se cree/cierre/cancele una orden o «Recalcular».
- 010: toda función nueva que use la aplicación necesita `grant execute ... to authenticated`.
- Soporte: una sola sesión por cuenta; con dos pestañas la primera sigue diciendo «acceso completo» aunque el servidor ya la cortó. La empresa no ve el historial de ingresos. Sin segundo factor.
- Deshacer 004 se niega si hay documentos largos.

## No probado
Corte de internet en un cierre; roles vendedor y compras; documentos de compras/ventas con cientos de ítems; 500 líneas; «ya fabricada» con 500 insumos; muchas órdenes abiertas; aspecto visual de PDF; tablet física; restaurar respaldo; volver a la versión anterior.

## Datos de prueba
OF 7–11 cerradas, remito Nº 6; materiales `VOL-001`–`VOL-220` y producto `VOL-PT` (generan muchos avisos de mínimo; archivar o borrar con la baja de empresa).

## Observaciones abiertas (no bloquean)
- Devolver de más se avisa después de confirmar. Componentes de fórmula sin orden fijo.
- «Depósito Depósito central» en el cierre; decimales con punto («10.000000 kg»); «Disponible» sin unidad.
- Cuentas por cobrar avisa «cobros anteriores a la devolución» aun reintegrado. Inicio puede tardar ~1 min.
- Grilla de permisos no marca módulos no contratados. Plantilla Excel de un solo rubro (D-006). Zona horaria fija.
- Operario ve precios de venta (no costos) y permisos de otros roles.
- Pendiente anterior: H-UX4 y Roles en 360 px; `post_stock_operation` a fondo; H-011b; H-008, H-010, H-012, H-003, H-002; P2 de la 047 y 048; `docs/cliente`; revisión crítica de Ventas.

## Decisiones vigentes
- D-008/D-009: español en tablas, columnas y valores; funciones en inglés. Cambios de base solo como archivo en `cambios/`. Opus analiza y planifica; Sonnet ejecuta.
- D-010: operario entrega y termina desde la orden; cancelar exige «Gestionar».
- D-011: una cuenta, una empresa; soporte completo y visto como «Soporte Dromux»; sin tope para el operario; sin segundo factor.
- El propietario aplica los SQL y hace o confirma los commits. Altas de usuarios y empresas manuales. Empresa nueva: `stock` y `produccion`.
- Ventas y órdenes de pago siguen limitadas a 40 ítems a propósito. IVA: precios sin IVA, informativo en la venta.
- D-005 paleta, D-006 multirrubro, D-007 volumen.

## Datos de sesión
- Nunca pedir ni recibir contraseñas: el propietario inicia sesión en el panel del navegador. Usa VS Code (Commit sin mensaje abre `COMMIT_EDITMSG` y queda a medias).
- Explicar en lenguaje simple. En el shell NO usar heredocs, `cat >` sin entrada, `awk` con `exit` ni `node -e` largos con comillas anidadas.

## Regla de mantenimiento
Reemplazar este resumen al avanzar; máximo 100 líneas. No marcar algo resuelto sin evidencia.
