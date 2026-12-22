# Plan maestro: borrar una empresa completa — EN PAUSA desde el 30/11/2026

El dueño no decidió si quiere poder borrar empresas. No hacer nada sin un pedido nuevo. Si se retoma, pasarlo al formato de `_PLANTILLA.md`. Reserva el número de cambio 014.

Análisis con Opus, solo lectura de `sql/`, `cambios/001–013` y `pruebas/`. [H] = hipótesis por confirmar.

## Inventario verificado en el código
- 76 tablas; 72 con `empresa_id`. Sin ella: `empresas`, `ajustes_permisos_catalogo` (global), `ajustes_perfiles`, `private.soporte_operadores`.
- Claves compuestas sin cascada ni diferibles. Dos de una sola columna que el ensayo debe revisar: `produccion_reservas_ubicaciones.lote_id`, `compras_pedidos_antiduplicado.pedido_id`.
- Sin cascada hacia `empresas`: empresas_perfil, ajustes_auditoria_accesos, ventas_precios_antiduplicado, ventas_listas_precios, ventas_precios_config, compras_pedidos_antiduplicado, compras_pedidos, ventas_presupuestos, compras_proveedores_ajustes_precio, private.soporte_accesos. Otras 38 cuelgan solo de otras tablas.
- 30 disparadores de protección frenan el borrado (`*_immutable`, `*_guard`, `supplier_preferred_protect`, `treasury_sale_accounts_immutable`; lista en `sql/03_permisos_y_datos.sql`). Apagar además `supplier_quote_cost_changed` (recalcula costos al borrar).
- Autorreferencias: `orden_madre_id` y `orden_raiz_id` (011), `produccion_ordenes_eventos.entrega_id`, `ventas_listas_precios.lista_base_id`: un solo `delete` por tabla.
- Sin Storage, Realtime, vistas ni tareas programadas. El logo es texto en `empresas_perfil`. [H] Respaldos y registros de Supabase conservan datos hasta vencer.

## Diseño
- `private.empresas_bajas` (constancia sin clave a `empresas`: id, empresa_id, nombre, identificador, fecha, quién, filas por tabla, resumen de soporte, cuentas sin empresa). RLS y sin permisos para la API.
- `private.empresa_baja_ensayo(p_empresa)`: solo lee; filas por tabla en orden, estado, soporte abierto, cuentas que quedan sin empresa, referencias cruzadas.
- `private.empresa_baja_completa(p_empresa, p_nombre_exacto)`: solo SQL Editor (`auth.uid()` nulo); bloquea la empresa; exige desactivada y nombre exacto; arma la lista leyendo el catálogo y se niega si una tabla nueva no está contemplada; `lock_timeout` 5 s; `alter table ... disable trigger` uno por uno en la misma transacción; borra hijo→padre; barrido final; reenciende y verifica; deja constancia; devuelve resumen. No borra cuentas de ingreso.
- No usar `session_replication_role` (apagaría cascadas y claves).
- `revoke all` a public, anon, authenticated y service_role. Ensayo real: `begin; select ...; rollback;` [H] confirmar en el editor con una empresa vacía.

## Deshacer y comprobaciones
Deshacer quita las funciones y la tabla solo si está vacía; una baja hecha solo se recupera con el respaldo. Comprobaciones: permisos, dueño `postgres` [H], ningún disparador apagado, ensayo sin referencias cruzadas. Registro, huellas y bitácora.

## Pruebas (`pruebas/baja.mjs`, en `base:probar`)
Dos empresas con todos los módulos; dueño sin superusuario; empresa B idéntica fila por fila; rechazos (activa, nombre, rol de la API); ensayo = baja; 0 filas en 72 tablas; fallo a mitad no cambia nada y deja disparadores encendidos; tabla futura incluida o rechazada; volumen. Sin prueba local: dos conexiones y `lock_timeout`. Después, revisión crítica Opus.

## Procedimiento de uso
Respaldo → avisar que nadie trabaje → buscar empresa → desactivarla → ensayo → baja con nombre exacto → comprobaciones y bitácora → borrar a mano las cuentas sobrantes si se quiere.

## Riesgos
Irreversible sin respaldo ([H] plan gratuito sin restauración probada); frena escrituras unos segundos; borra la auditoría de accesos de esa empresa (queda resumen), a aceptar expresamente.

## Decisiones del propietario (propuesta entre paréntesis)
1. Historial de soporte de la empresa borrada (cantidad y fechas / cada ingreso con motivo).
2. Constancia (nombre, fecha y cantidades / además correos de las cuentas).
3. Respaldo (`supabase db dump` desde la computadora / pasar antes a Pro).
4. Primer uso real (empresa vacía de prueba / empresa con datos).
