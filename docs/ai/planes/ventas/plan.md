# Plan maestro: Ventas y Facturación

- **Estado:** aprobado por el dueño el 29/12/2026. Sesión 1 cerrada (cambio 021 aplicado). Sesión 2 cerrada (cambio 022 aplicado). Sesión 3 cerrada (pantalla de Clientes; falta el recorrido del dueño). Sesión 4 cerrada (pantalla de Pedidos, probada también en la base real). Sesión 5 cerrada (cambio 023 aplicado). Sesión 6 cerrada (pantalla de Entregas, probada en la base real). Sesión 7 cerrada (cambio 024 aplicado). Sesión 8 cerrada (pantalla de Cobranzas; falta el recorrido del dueño). Sigue la 9.
- **Pedido del dueño (23/12/2026):** el proceso de venta completo, al nivel de Fidel o Contabilium: facturación en ARCA, puntos de venta, cuentas, pagos, listas por tipo de cliente, comisiones de vendedores y gerentes, y toda venta marcada «Facturado» o «Presupuesto». Los módulos se conectan, y si falta uno el resto sigue andando.
- **Versión prevista:** después de la 1.4.0; se publica por bloques.
- **Archivos:** sesiones y mensajes en [sesiones.md](sesiones.md); cómo cargar las respuestas en [correcciones.md](correcciones.md); PDF y Excel en `para-el-cliente/`. Sigue con [Finanzas](../finanzas/plan.md).

## 1. En simple
Hoy el sistema registra una venta de una sola vez: descuenta el stock y anota el cobro. Falta lo que pasa alrededor: cotizar, tomar el pedido, entregar por partes, facturar, cobrar en cuotas y pagar la comisión.
Antes: «vendí 10, ya salieron». Después: «el cliente pidió 10, entregué 6, facturé 6, me pagó la mitad y al vendedor le corresponden $ 25.000».

## 2. Cómo está hoy
[V] leído en código o base; [H] hipótesis.
- [V] Funcionan: clientes con lista asignada, listas (vigencia, derivadas, cambio masivo, simulador, importar), presupuestos con PDF, venta con tope de descuento, cobros parciales, devoluciones, reintegros y remito de venta.
- [V] **El vendedor no puede vender** (H-V01): `post_sale` exige permiso de crear en Stock (`sql/02b_funciones.sql:1395`). También impide vender a una empresa sin el módulo Stock.
- [V] La venta admite 40 renglones, solo productos terminados, y descuenta stock en el momento: no hay pedido, reserva ni entrega parcial.
- [V] La venta no guarda si se facturó, ni vendedor, ni condición de pago. No hay puntos de venta ni comprobantes fiscales.
- [V] «Presupuesto» hoy es una cotización que todavía no se vendió. Con el pedido nuevo significaría dos cosas (decisión 1).
- [V] Hay un único porcentaje general de comisión, que solo sirve para calcular precios. No hay comisión por vendedor.
- [V] Todo Ventas usa un solo permiso (`ventas`): no se puede separar quién cobra, factura o cambia precios.
- [V] Cobros está en Finanzas: sin ese módulo no se ven las deudas de clientes (H-D04).
- [V] Los módulos se prenden por empresa y el servidor lo respeta (`private.module_enabled`).

### Qué publican los otros sistemas (sitios leídos el 23/12/2026)
«No figura» quiere decir que no aparece en las páginas leídas, no que no lo tengan.
| Función | Fidel | Contabilium | Flexxus | Xubio | Contagram | Rojosoft | Este plan |
|---|---|---|---|---|---|---|---|
| Factura electrónica | Sí | Sí | Sí | Sí | Sí | Sí | Sí |
| Pedidos | Sí | Sí | Sí | No figura | No figura | Sí | Sí, con entregas parciales |
| Listas de precios | Sí | Sí | Sí | Por WhatsApp | No figura | Sí | Sí, por tipo de cliente |
| Comisiones | No figura | No figura | No figura | No figura | No figura | Sí | Sí, por lista y con gerente |
| Cuenta corriente y límite | Saldo | No figura | Sí | Por cobrar | Por cobrar | Con límite e interés | Sí, con límite |
| Mostrador | No figura | Sí, también sin internet | App | No figura | No figura | Tickets | Sí, con internet |
| Vendedor en la calle | App | No figura | App | No figura | No figura | App | Desde el celular; app aparte, después |
| Tiendas en línea | Sí | Sí | Sí | Sí | Sí | No figura | Etapa posterior |
| Fabricación conectada al pedido | No figura | No figura | No figura | No figura | No figura | Tiene producción | **Sí: nuestra ventaja** |

## 3. Alcance
- **Entra:** cotización → pedido → entrega → factura → cobro → comisión; clientes, cuenta corriente, notas de crédito y débito, puntos de venta, venta rápida de mostrador, Libro IVA Ventas, estadísticas y exportación.
- **Después, si el cliente lo pide:** abonos mensuales, promociones por cantidad y kits, reparto con hoja de ruta, portal de clientes, tiendas en línea, lector de tarjetas, ticket fiscal, venta sin internet, percepciones, exportación (E) y factura de crédito MiPyME. Cada uno suma una sesión o un plan.
- **No entra:** contabilidad (libro diario, balances), sueldos; caja, bancos y circuito de cheques (plan de Finanzas).

### Facturado y Presupuesto: cómo queda (D-014)
| Lo que se ve | Qué significa |
|---|---|
| **Facturado** | ARCA autorizó el comprobante (tiene CAE). Solo el sistema pone esta marca |
| **Por facturar** | Va con factura, pero todavía no se emitió o ARCA la rechazó |
| **Facturado en parte** | Una parte ya tiene factura |
| **Presupuesto** | Venta sin factura. Mueve stock, cuenta corriente, caja y comisión igual que las demás |

- La marca se ve en pedido, entrega, cuenta corriente, cobros, comisiones y reportes; siempre se puede filtrar y sumar por separado y en total.
- Un Presupuesto se puede facturar después. Un Facturado solo se deshace con nota de crédito.
- El PDF de Presupuesto dice «Documento no válido como factura» y nunca imita una factura.
- **Límite acordado en D-014:** no se construye nada para ocultar o borrar ventas, ni un doble juego de números. Quien tiene permiso ve el total real y queda registrado quién eligió cada opción. Vender sin factura cuando corresponde emitirla tiene consecuencias impositivas: lo decide la empresa con su contador.
- En pantallas y PDF no se usa «A y B»: se confunde con Factura A y Factura B de ARCA.

## 4. Decisiones
Las del negocio están en el Excel para el cliente. Estas son del dueño de Dromux:
| # | Pregunta en simple | Qué recomiendo y por qué | Respuesta |
|---|---|---|---|
| 1 | Si «Presupuesto» es una venta sin factura, ¿cómo se llama lo que hoy se cotiza y no se vendió? | «Cotización». Si no, la misma palabra diría «vendido» y «sin vender» | **Sí, «Cotización»** (23/12/2026) |
| 2 | ¿Facturación se vende aparte de Ventas? | Sí. Quien no factura con el sistema compra solo Ventas, y no ve las marcas | **Sí, interruptor aparte** (29/12/2026). Lo habitual será contratar las dos juntas; quien no quiera facturar usa solo Ventas |
| 3 | ¿Con qué permiso se conecta cada empresa a ARCA? | Delegación: el cliente autoriza a Dromux en la página de ARCA y no entrega claves. La otra forma es un certificado por empresa: más trámite y más claves que cuidar | |
| 4 | ¿Las comisiones van incluidas en Ventas? | Sí, con un interruptor por empresa. Es algo que casi ninguno publica | **Sí, incluidas y con interruptor** (29/12/2026) |
| 5 | ¿Los cobros de clientes pasan de Finanzas a Ventas? | Sí: así Ventas funciona sola. Con Finanzas, la plata además entra en la caja | **Sí** (29/12/2026). Al empezar cobra Administración; el vendedor ve lo que le deben sus clientes. Cada empresa puede cambiarlo |
| 6 | ¿El vendedor ve las ventas de los demás? | No. Un permiso aparte lo habilita | **Solo las suyas**; «Ver las ventas de todos» va aparte (29/12/2026) |

### Respuestas del cliente (Excel leído el 29/12/2026: 25 de 38)
Como el sistema es multirrubro, lo particular de este cliente se resuelve con opciones por empresa, no fijo en el código.
| Qué respondió | Cómo se adapta para cualquier empresa | Sesión |
|---|---|---|
| Consulta → presupuesto → aceptación → fabricación → aviso → despacho. Vende de stock y a pedido, con fecha estimada | Fabricar desde el pedido es opcional; la fecha estimada también | 2, 4 |
| Cliente nuevo: 50 % adelantado y 50 % al despachar. Recurrente: cuenta corriente | Condición de pago configurable: porcentaje de seña y plazo por cliente | 2, 7 |
| **Factura o Presupuesto anticipado y remitos aparte que descuentan el stock** (congela precios, retira por partes) | Una venta puede ir «cobrada o facturada sin entregar»: el stock baja en cada entrega. Sirve a cualquier rubro que venda por adelantado | 2, 5, 9 |
| La mercadería del pedido se aparta | Reserva, con opción de apagarla | 2 |
| **Una misma venta, mitad Facturado y mitad Presupuesto** (el plan recomendaba no) | Definir en la sesión 9: dos documentos unidos a un mismo pedido, cada uno con su marca. Se registra quién lo eligió (D-014) | 9 |
| Factura al cobrar, al salir el pedido o a fin de mes; tres puntos de venta y usa uno; Responsable Inscripto | «Por facturar» con el momento a elección; varios puntos de venta | 9 |
| La marca la acuerdan cliente y vendedor | Permiso: vendedor o solo Administración | 2 |
| Cotización vencida: se actualiza si cambió mucho; si no, se negocia | Aviso con la diferencia de precio y decisión de la persona | 4 |
| Pedidos muy largos; vendedor en la calle con celular o tablet | Ya previsto: 200 renglones y móvil | 4 |
| Transferencia del cliente **directo a un proveedor** | Medio «pago a un tercero»: baja las dos deudas sin pasar por la caja | 7 y Finanzas |
| Comisión sobre lo cobrado, sin IVA, por lista; también para Presupuesto; pago mensual después del 15 | Base, momento y día de pago configurables | 12 |
| El gerente cobra por su equipo y **los dueños cobran un porcentaje de lo cobrado** | «Participación sobre lo cobrado» para cualquier persona, además de vendedor y gerente | 12 |
| El vendedor no ve costos, ganancias ni caja; anula Administración | Ya resuelto en la sesión 1 | 1 |
| Quizá un segundo CUIT y un depósito en otra provincia con costo y venta aparte | No entra en este plan. Hoy: una empresa por CUIT. Se analiza cuando lo confirme | — |

**Respondido por el dueño el 29/12/2026:**
- **Listas (8):** un cliente puede tener una o varias listas. Al cotizar o vender se elige cuál se usa. Una lista puede tener solo algunos productos (por ejemplo, 15 de 100). Los tipos de cliente los crea cada empresa y sirven para agrupar y proponer listas; no son obligatorios.
- **Autorizar (9):** el dueño o el gerente. Interpretación para la sesión 2: entre las listas del cliente se elige libre; una lista que el cliente no tiene y da un precio menor pide autorización, con permiso propio y registro de quién autorizó.
- **Plazos (23):** los decide cada empresa y pueden cambiar cliente por cliente. Días libres por cliente, con un valor habitual por empresa, sin plazos fijos en el código. Mostrar cómo viene pagando el cliente para ayudar a decidir (sesiones 7 y 8).

- **Producto fuera de la lista elegida:** se puede agregar con el precio general y el aviso «Fuera de la lista»; cada empresa puede prohibirlo. Hoy `private.sale_resolve_price` toma ese precio sin avisar: se corrige en la sesión 2.

**Presupuesto sin IVA (17), respondido por el dueño el 29/12/2026:** una venta marcada Presupuesto no lleva IVA; se cobra el neto. Para la sesión 7: el total a cobrar, la cuenta corriente, el límite y el PDF usan el neto en los Presupuesto y el total con IVA en las ventas con factura; hoy el pedido muestra «Total con IVA» también en los Presupuesto y hay que corregirlo. Facturar después un Presupuesto (sesión 9) suma el IVA: definir ahí cómo se avisa.

**Falta responder:** antes de la 12, qué gerentes cobran y cuánto (31). Vacías sin urgencia: 10, 11, 21, 24, 25, 26, 33, 37 y las hojas «Listas y comisiones» y «Quiero agregar».

## 5. Principios aplicados a este plan
- **Buenas prácticas:** se amplían `ventas`, `ventas_clientes`, `ventas_presupuestos`, `stock_remitos` y los cobros actuales; no se crean ventas paralelas. Un solo cálculo de precio, IVA y saldo, en el servidor. Prueba nueva `pruebas/ventas.mjs` sumada a `base:probar`. Número de cambio: el próximo libre en `cambios/` al empezar cada sesión.
- **Seguridad en Supabase:** permisos separados para pedidos, clientes, precios, entregas, cobranzas, comisiones y facturación. El vendedor ve lo suyo; el gerente, su equipo. Nadie ve costos sin permiso. Reintentar nunca duplica pedido, entrega, factura ni cobro. La clave de ARCA vive solo en el servidor. Factura emitida: no se edita ni se borra.
- **Diseño:** `GUIA_VISUAL.md`, máximo seis pantallas por módulo:
  - **Ventas:** Resumen · Pedidos (cotizaciones, pedidos, entregas) · Cobranzas · Clientes · Precios · Vendedores.
  - **Facturación:** Por facturar · Comprobantes · Libro IVA · Puntos de venta.
  - Pedidos de 200 renglones, listas con 220 filas, 375 a 1920 px, teclado en mostrador.

### Conexión entre módulos
| Si la empresa… | Qué pasa |
|---|---|
| no tiene Stock | Vende igual; no reserva ni descuenta, y la entrega se marca a mano |
| no tiene Producción | Lo que falta se marca «sin stock»; no ofrece fabricar |
| no tiene Finanzas | Cobra y lleva la cuenta corriente; no elige caja. Al contratarla, los cobros viejos aparecen para asignar |
| no tiene Facturación | No aparecen las marcas, los puntos de venta ni el Libro IVA |
| no tiene Ventas | Stock, Producción, Compras y Finanzas siguen igual |
| contrata un módulo después | Desde ese día suma lo nuevo; lo anterior no se inventa ni se cambia |

## 6. Sesiones y progreso
| # | Sesión | Modelo | Resultado que se puede ver | Depende de | Estado |
|---|---|---|---|---|---|
| 1 | Permisos y módulos independientes | Opus | El vendedor puede vender; se vende sin Stock | Respuestas | **Cerrada** (29/12/2026) |
| 2 | Clientes y pedidos: base | Opus | Pruebas de pedido y reserva en verde | 1 | **Cerrada** (29/12/2026) |
| 3 | Clientes: pantalla | Sonnet | Ficha completa e importación | 2 | **Cerrada** (29/12/2026) |
| 4 | Cotizaciones y pedidos: pantalla | Sonnet | Cotización → pedido con un clic | 2 | **Cerrada** (29/12/2026) |
| 5 | Entregas y devoluciones: base | Opus | Entrega parcial sin doble descuento | 2 | **Cerrada** (29/12/2026) |
| 6 | Entregas y devoluciones: pantalla | Sonnet | Entregar, remito y devolver | 5 | **Cerrada** (29/12/2026) |
| 7 | Cuenta corriente y cobranzas: base | Opus | Un cobro cubre varias ventas | 5 | **Cerrada** (29/12/2026) |
| 8 | Cobranzas: pantalla y recibo | Sonnet | Pendientes primero, recibo y resumen | 7 | **Cerrada** (29/12/2026) |
| 9 | Facturación: base y puntos de venta | Opus | Comprobantes y marcas, sin ARCA | 5 | Pendiente |
| 10 | Conexión con ARCA, modo de prueba | Opus | Comprobante autorizado en pruebas | 9 | Pendiente |
| 11 | Facturación: pantallas y PDF | Sonnet | Factura, notas y QR | 10 | Pendiente |
| 12 | Comisiones: base | Opus | Cálculo por lista, cobro y gerente | 7 | Pendiente |
| 13 | Vendedores y comisiones: pantalla | Sonnet | Liquidación del mes en PDF | 12 | Pendiente |
| 14 | Venta rápida de mostrador | Sonnet | Vender y cobrar en una pantalla | 8, 11 | Pendiente |
| 15 | Libro IVA, estadísticas y exportación | Sonnet | Excel para el contador | 11, 13 | Pendiente |
| 16 | Revisión crítica completa | Opus | Matriz de roles y módulos aprobada | todas | Pendiente |
| 17 | ARCA real y publicación | Opus | Primera factura real | 16 y respaldos | Pendiente |

Las sesiones 1 a 8 sirven aunque el cliente no use Facturación. Antes de la 17 hace falta el plan de Protecciones (respaldos probados).

## 7. Reglas que se construyen
- **Precio:** se elige una de las listas del cliente (la principal viene marcada); si no tiene, la de su tipo o la general. Usar otra más barata la autoriza el dueño o el gerente. El precio y la lista quedan guardados en el pedido.
- **Comisión:** el porcentaje se busca por vendedor y lista; si no hay, por lista; si no hay, el general. Se guarda en la venta: cambiar la regla no toca lo anterior. Recomendado: sobre el neto y a medida que se cobra. Una devolución la descuenta.
- **Gerente:** porcentaje propio sobre su equipo, que se prende o apaga por gerente. No se le quita al vendedor.
- **Cobro:** un recibo puede tener varios medios y cubrir varias ventas; lo que sobra queda a favor. Un cheque se guarda en su registro definitivo, que Finanzas después completa.
- **ARCA sin respuesta:** antes de reintentar se consulta si el comprobante ya salió. Mientras tanto queda «Por facturar», nunca «Facturado».

### ARCA: qué está confirmado
- **Verificado en ARCA o Boletín Oficial:** el servicio WSFEv1 cubre A, B, C y M ([ARCA](https://www.afip.gob.ar/ws/documentacion/ws-factura-electronica.asp)); el QR es obligatorio ([ARCA](https://www.arca.gob.ar/fe/qr/)); en venta de bienes se emite hasta el último día del mes de la entrega, y desde $ 10.000.000 se identifica al consumidor final ([RG 5866/2026](https://www.boletinoficial.gob.ar/detalleAviso/primera/343656/20260629)).
- **Por prensa:** desde el 1/12/2026 se rechazan pedidos sin la condición de IVA del cliente ([nota](https://siap.blogdelcontador.com.ar/novedades/arca-rechazara-facturas-sin-condicion-iva-receptor-diciembre-2026/)). Se envía siempre.
- **Sin verificar, para la sesión 9 y el contador:** requisitos del remito que viaja con la mercadería, leyenda de la Ley 27.743, contingencia (CAEA), monto MiPyME y percepciones.

## 8. Riesgos y cómo volver atrás
| Riesgo | Cómo se controla |
|---|---|
| Emitir dos veces la misma factura | Pedido único, numeración en orden y consulta a ARCA antes de reintentar |
| Dos vendedores venden lo último que queda | Reserva con bloqueo en el servidor; entra uno |
| Cambia una norma impositiva | Se revisa en las sesiones 9 y 17; montos y alícuotas en datos, no en el código |
| Pagar comisión de más | Se liquida sobre lo cobrado, con copia de la regla y descuento por devolución |
| Falla un cambio de base | Va en un solo bloque, con deshacer y comprobaciones; lo aplica el dueño |
| El plan queda grande | Se publica por bloques: 1 a 8, 9 a 11 y 12 a 15 |

## 9. Resultado
### Sesión 1 (29/12/2026): cerrada
- **Base real:** cambio 021 aplicado por el dueño, 7 controles correctos y estructura igual a la probada (9 de 9 huellas).
- **Base (`021_ventas_permisos_y_modulos.sql`, con deshacer y 7 controles):** ocho permisos nuevos; vender, devolver y remitir con permisos de Ventas; el stock se mueve solo dentro de la venta o devolución que se está registrando; ventas propias o de todos; venta sin depósito si no hay módulo Stock; `facturacion` contratable y apagada; precios por permiso y no por rol administrador.
- **Pantallas:** Cobros a clientes pasó al menú de Ventas (misma dirección); remito, PDF y anulación desde la misma venta; cobro sin elegir cuenta para quien no maneja Finanzas (queda en «Cobros sin cuenta»); precios sin ver costos; plantillas Vendedor, Gerente de ventas y Administración.
- **Adelantado de las sesiones 7 y 8:** cobrar sin Finanzas y mover el menú. La carpeta `finanzas/cuentas-por-cobrar` se renombra en la 8.
- **Probado en copia local, no en la base real:** `ventas.mjs` 93/93 (primero reproduce H-V01), resto de `base:probar` sin fallas, deshacer deja la estructura igual. Navegador contra esa copia: 10 pantallas con seis usuarios, también a 375, 768 y 1024 px con vendedor y administración, 220 clientes y productos; circuito completo de vender, remitir, anular, cobrar, devolver y cambiar precio.
- **Probado en la base real, «Empresa de prueba» (29/12, ventas Nº 4 a 6, remito Nº 12):** con un usuario Vendedor: vende, remite y descarga el PDF; no ve ventas ajenas, costos ni cuentas; el servidor le rechaza mover stock, cobrar y anular. Con el administrador: cobro posterior, cobro al vender y anulación con vuelta al stock. Doble clic: una sola venta. Dos personas confirmando a la vez: números distintos y stock exacto.
- **Sin probar:** corte de internet, tablet física, empresa sin Stock y roles Gerente de ventas y Administración en la base real (sí en la copia local).
- Comisiones y Facturación ya figuran en Roles, pero todavía no tienen pantalla.

### Sesión 2 (29/12/2026): cerrada
- **Base real:** cambio 022 aplicado por el dueño, 8 controles correctos y estructura igual a la probada (9 de 9 huellas).
- **Probado en la base real, «Empresa de prueba» (29/12, administrador, pantallas locales):** editar un cliente; venta Nº 7 de 1 unidad con precio de su lista y stock de 50 a 49; revisar un pedido sin guardarlo (10 unidades: no falta; 60: faltan 11); el límite de crédito no se puede leer directo. Sin crear pedidos: no se pueden borrar y todavía no hay pantalla.
- **Base (`022_ventas_clientes_y_pedidos.sql`, con deshacer y 8 controles):** ficha comercial del cliente, tipos de cliente, varias listas por cliente, pedidos de hasta 200 renglones con precio guardado, mercadería apartada, autorizaciones y órdenes de fabricación desde lo que falta. 43 funciones nuevas (268 en total), 6 tablas y el permiso «Autorizaciones».
- **Reglas que quedaron:**
  - Se aparta por producto, no por depósito ni lote. Ni una salida de stock, ni una venta directa, ni fabricación pueden usar lo apartado. Lo que ingresa completa primero el pedido que se entrega antes; lo fabricado para un pedido va a ese pedido. Lo roto o perdido lo da de baja quien autoriza, con motivo.
  - Un pedido no se edita: se cancela con motivo y se rehace. El que espera autorización no aparta.
  - Esperan autorización: descuento sobre el tope, precio más barato que el de las listas del cliente, límite superado, más plazo o menos anticipo que el del cliente y, si la empresa quiere, la marca Presupuesto. El límite se vuelve a mirar al autorizar.
  - Las condiciones del cliente (listas, tipo, vendedor, plazo, anticipo, límite) las fija quien autoriza. El vendedor no ve el límite ni la deuda. Un cliente con vendedor asignado lo ve solo ese vendedor y quien ve las ventas de todos.
  - Una cotización aceptada conserva su precio para el primer pedido; si ese se cancela, vuelve a contar el vencimiento.
  - Límite y deuda se calculan sin IVA hasta la sesión 7. Las listas en dólares siguen sin poder usarse.
- **Pantallas:** solo el permiso nuevo en Roles y en la plantilla Gerente de ventas. Un rol de gerente ya creado lo recibe a mano.
- **Probado en copia local:** `pedidos.mjs` 198/198, `base:probar` completo sin fallas, deshacer deja la estructura igual y compila. Una revisión crítica aparte encontró 10 puntos: 8 corregidos con su prueba; de los otros quedan H-V02 y H-V03.
- **Sin probar:** dos personas a la vez con conexiones reales (la copia local usa una sola; en local se probó una después de la otra) y crear, autorizar y cancelar pedidos en la base real: se hace en la sesión 4, con las pantallas.
- **Para la sesión 4:** pantallas de pedidos, autorización, baja de lo apartado (`ventas_dar_de_baja_apartado`) y opciones. Hasta entonces no hay botón para crear pedidos, así que no se aparta nada. **Para la 3:** ocultar «asignar lista» a quien no autoriza.

### Sesión 3 (29/12/2026): cerrada
- **Base real:** sin cambios; usa lo aplicado con el 022.
- **Pantalla (`ventas/clientes/`):** ficha en tres partes (datos, precios y condiciones, contactos y direcciones), límite y deuda para quien autoriza, tipos de cliente, filtros, desactivar o eliminar. Las condiciones solo las edita quien autoriza.
- **Importación:** plantilla `public/plantillas/importacion-clientes.xlsx`, hasta 1000 filas, revisión por fila. Crea de a uno y saltea los que ya están (mismo documento, o mismo nombre si a alguno le falta); no modifica existentes. Si se corta, se repite el archivo.
- **Probado en copia local:** `clientes.mjs` 12/12 (reintento, corte, 220 filas, cada vendedor ve lo suyo), `base:probar` completo, `base:frontend` sin errores y compila. Navegador con datos inventados (no la base): 220 clientes, 375, 768, 1024 y 1920 px, vacío, error, vendedor, eliminar rechazado e importación de 2 y con fila mala.
- **Sin probar:** la pantalla con sesión real dentro del sistema y guardar en la base real; tablet física; dos personas importando a la vez clientes sin documento (podrían quedar dos).
- **Para después:** la búsqueda y los filtros trabajan sobre todos los clientes cargados en el equipo; con varios miles conviene buscar en el servidor.

### Sesión 4 (29/12/2026): cerrada
- **Muestra** aprobada por el dueño y ya borrada.
- **Base real:** sin cambios; usa lo aplicado con el 022.
- **Pantalla (`ventas/pedidos/`):** Ventas › Pedidos con las vistas Pedidos y Cotizaciones; cotización → pedido en una ventana con revisión del servidor (precios, faltantes, autorización); autorizar, cancelar, fabricar lo que falta, dar de baja lo apartado, pedido sin cotización, duplicar como cotización y opciones por empresa. «Presupuesto» pasó a «Cotización» en menú, PDF, permisos y ayuda; la dirección vieja redirige.
- **Probado en copia local, con el navegador:** cotización vencida con 3 precios nuevos → pedido; 200 productos con 40 faltantes; fabricar; autorizar; cancelar; vendedor con descuento que va a autorizar; duplicar; opciones; 375, 768, 1024 y 1440 px sin desborde. Compila y `base:frontend` sin errores.
- **Probado en la base real («Empresa de prueba», 29/12):** cotización Nº 4 vencida con precio nuevo → pedido Nº 1 con 49 apartadas y 11 faltantes → fabricar (OF 26 y 27) → pedido y órdenes cancelados, cotización reabierta. Se corrigió «Faltan 1» por «Falta 1».
- **Sin probar:** sin Producción, sin Stock y sin Facturación; guardar la baja de lo apartado y «Pedido» con lista elegida; descargar el PDF; tablet física; dos personas a la vez. El aviso del límite al autorizar se cambió y no se volvió a provocar.
- **Para después:** algunos mensajes del servidor todavía dicen «presupuesto» (H-V04).

### Sesión 5 (29/12/2026): cerrada
- **Base real:** cambio 023 aplicado por el dueño; estructura igual a la probada (9 de 9 huellas) y las 7 ventas anteriores sin cambios.
- **Base (`023_ventas_entregas_y_devoluciones.sql`, con deshacer y 7 controles):** entregar un pedido todo o por partes, remito unido al pedido, devolver o anular, quién recibió, lista de pedidos por entregar y hoja para preparar la entrega sin precios. 8 funciones nuevas (276 en total), sin tablas nuevas.
- **Reglas que quedaron:**
  - Cada entrega se guarda como una venta por lo que salió, con el precio del pedido, y su remito. Descuenta el stock y libera lo apartado en el mismo paso. Deuda, cobros y reportes la toman como cualquier venta. La venta es del vendedor del pedido y guarda aparte quién la despachó.
  - La entrega usa lo apartado de su pedido y lo libre; nunca lo de otro pedido ni lo de fabricación. Un producto puede salir de varios depósitos y lotes.
  - Al devolver o anular hay que responder dos cosas por producto: si vuelve al stock y si se vuelve a entregar. El remito de una entrega no se anula suelto.
  - Un pedido termina «entregado»; si se cancela lo que falta, «cerrado». Se reabre si hay algo para volver a entregar.
  - Entregar pide el permiso de Entregas; devolver y anular, «Gestionar» en Pedidos. Quien despacha lo de todos necesita además «Ver las ventas de todos».
- **Ventas de prueba:** no hizo falta convertirlas. Las 7 quedan como ventas directas, ya entregadas, sin modificar su historial.
- **Probado en copia local:** `entregas.mjs` 175/175 (reintento, partes, lotes, centavos, devolver de más, sin Stock, otra empresa, 200 renglones en unos 2 segundos), `base:probar` completo, `base:frontend` sin errores, compila y deshacer deja la estructura igual.
- **Revisión crítica:** hecha en la misma sesión, sin un segundo revisor. Corregido un cruce posible entre una devolución y otro movimiento del mismo producto.
- **Sin probar:** dos personas entregando a la vez con conexiones reales (la copia local usa una sola; se probó una después de la otra) y entregar en la base real. Se hace en la sesión 6, con las pantallas.
- **Para la sesión 6:** nombres «Entregado», «Cerrado» y «Entregado en parte»; las dos preguntas en Anular o devolver (`AjustarVenta.jsx` todavía no manda la segunda); sacar «Anular remito» de las entregas de pedidos; ayuda del permiso Entregas.

### Sesión 6 (29/12/2026): cerrada
- **Base real:** sin cambios; usa lo aplicado con el 023. Solo se consultó que los datos nuevos se puedan leer.
- **Pantalla (`ventas/entregas/`):** Ventas › Pedidos › Entregas (lo urgente primero, filtros, sin precios). Entrega por partes que reparte sola por depósito y lote o a mano, revisión y remito en PDF; quién recibió. En el pedido: estados «Entregado en parte», «Entregado» y «Cerrado», lo entregado y lo pendiente, y «Devolver o anular» con las dos preguntas. Quien solo despacha entra con el permiso de Entregas.
- **Además:** el remito de una entrega ya no se anula suelto; el remito muestra dirección y quién recibió, y la marca si hay Facturación.
- **Probado en copia local, con el navegador y datos inventados:** entrega parcial con dos depósitos y dos lotes, quién recibió, devolución, anulación de 160 productos, pedido de 200 con 40 sin mercadería, usuario que solo despacha (no ve importes), empresa sin Stock, 375, 768, 1024 y 1440 px, PDF de 220 renglones (10 hojas). El reparto, 9 casos. Compila y `base:frontend` sin errores.
- **Probado en la base real, «Empresa de prueba» (29/12, administrador):** pedido Nº 2 de 3 unidades; entrega de 2 (remito 13); quién recibió; devolución de 1 (vuelve al stock y al pedido); dos entregas enviadas a la vez por las 2 que quedaban: entró una sola (remito 14) y la otra fue rechazada; anulación de esa entrega; venta directa Nº 10 con su remito 15; Stock › Remitos; ficha de cliente. Stock de PT-001 de 49 a 47, como correspondía. El PDF del remito 13 se armó en memoria, sin descargarlo.
- **Sin probar:** descargar e imprimir en papel; tablet física; roles Vendedor y Despacho con la base real (sí en copia local); crear o importar clientes en la base real.
- **Para después:** la marca en el remito la ve solo quien puede ver el pedido (H-V06).

### Sesión 7 (29/12/2026): cerrada
- **Base real:** 024 aplicado por el dueño; 9 comprobaciones correctas y 9 huellas iguales. Las 10 ventas anteriores siguen sin IVA; los 5 cobros pasaron a recibos y el cheque anulado, al registro.
- **Archivo:** `cambios/024_ventas_cuenta_corriente_y_cobranzas.sql`, con deshacer y 9 comprobaciones. 3 tablas nuevas (`ventas_recibos`, `ventas_aplicaciones`, `finanzas_cheques`) y 7 funciones para la pantalla de Cobranzas. Si algún saldo anterior no cuadra, no se aplica nada.
- **Reglas:**
  - `ventas.total` sigue siendo el neto (reportes y comisiones); lo que se cobra es `total_a_cobrar`. Con factura suma IVA; Presupuesto, no. Sin marca, suma si la cotización mostraba IVA o si la empresa prende «Sumar el IVA» en Opciones de pedidos (apagada: se cobra como hasta hoy). La venta directa todavía no lleva marca y sigue esa opción.
  - Un recibo tiene hasta 20 medios y cubre hasta 200 ventas. Lo que sobra se confirma como seña de un pedido o saldo a favor. La seña queda reservada y se aplica sola a cada entrega; no frena la entrega si falta.
  - El cheque entra «en cartera», no se carga dos veces y suma en un banco recién al asignarlo. El pago a un tercero no entra en cajas ni baja todavía la deuda al proveedor (plan de Finanzas).
  - Con Finanzas, devolver dinero exige elegir la cuenta; sin Finanzas, no.
  - Ve la cuenta completa quien ve las ventas de todos o es el vendedor del cliente. El resto, solo sus ventas pendientes, sin saldo.
- **Pantallas tocadas:** totales de pedidos, entregas, ventas y ficha del cliente con el rótulo correcto; venta directa que suma IVA; opción nueva; «Cobros sin cuenta» nombra el recibo. La 1.0.9 publicada sigue usando las mismas funciones de cobro.
- **Probado en copia local:** `cobranzas.mjs` 168/168 (cobros anteriores, centavos, reintento, anular, señas, cheques, permisos, otra empresa, sin Finanzas, 233 operaciones al azar, 4.400 ventas, deshacer igual), `base:probar` completo, `base:frontend` sin errores y compila. Navegador con datos inventados: pedidos con y sin IVA, entrega con devolución, venta de $ 620,81 con dos alícuotas cobrada completa, Caja y bancos, y opciones a 375 px.
- **Revisión crítica:** hecha en la misma sesión, sin un segundo revisor. Corregido lo devuelto de una entrega, que se mostraba sin IVA.
- **Probado en la base real con el sitio publicado (1.0.9), «Empresa de prueba»:** cobro de $ 10 en la venta Nº 10 (deuda de 130 a 120, banco de 95.500 a 95.510) y su anulación (todo vuelve igual; queda el recibo Nº 6 anulado).
- **Sin probar:** recibos de varias ventas, señas y saldo a favor en la base real; dos personas cobrando a la vez con conexiones reales (la copia usa una sola); 768 y 1024 px.
- **Para la sesión 8:** el detalle actual de Cobros muestra lo cobrado, pero no lista los recibos que cubren varias ventas: usar `ventas_cuenta_cliente` y `ventas_detalle_recibo`. Faltan nombres para los estados del cheque y el origen de cada aplicación.

### Sesión 8 (29/12/2026): cerrada
- **Base real:** sin cambios; usa lo aplicado con el 024.
- **Pantalla (`ventas/cobranzas/`):** Ventas › Cobranzas reemplaza a Cobros a clientes (la dirección vieja redirige). Clientes con saldo, lo vencido primero, con filtros por situación, marca y vendedor. Cuenta del cliente: ventas pendientes, movimientos y cómo viene pagando. Recibo con hasta 20 medios (cheque y pago a un tercero incluidos), reparto automático o a mano, seña o saldo a favor, anulación, devolución de dinero, PDF del recibo y del resumen de cuenta. Se llega desde la venta, el pedido y la ficha del cliente.
- **Probado en copia local, con el navegador y datos inventados:** 221 deudores; un cobro para 10 ventas y su anulación; efectivo más cheque con seña; saldo a favor y devolución de dinero; vendedor (sin botón de cobrar) y quien cobra sin permiso de Finanzas; 375, 768 y 1024 px y escritorio. PDF de ejemplo revisados. `base:frontend` sin errores, compila y `cobranzas.mjs` 168/168.
- **Probado en la base real, «Empresa de prueba» (29/12, administrador, pantalla local):** cobro de $ 10 (recibo 7) con su descarga y anulación; cobro de $ 500 con efectivo y cheque, $ 370 a favor (recibo 8), y anulación; PDF del recibo y del resumen de cuenta; accesos desde la venta, la ficha y el pedido. Deuda ($ 460) y saldos de banco y caja quedaron como antes; quedan los recibos 7 y 8 anulados.
- **Corregido al probar:** después de cobrar desde una venta, el cobro siguiente volvía a apuntar solo a esa venta.
- **Sin probar:** seña de un pedido abierto, varios clientes, usar saldo a favor y devolver dinero en la base real (sí en copia local); empresa sin el módulo Finanzas o sin Facturación; pago a un tercero guardado desde la pantalla; roles Vendedor y cobrador en la base real; recibo impreso en papel; 1440 px; un cliente con más de 200 ventas pendientes; tablet física.
