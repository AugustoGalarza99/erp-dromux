# Plan maestro: Ventas y Facturación

- **Estado:** aprobado por el dueño el 29/12/2026. Sesión 1 cerrada (cambio 021 aplicado). Sesión 2 cerrada (cambio 022 aplicado). Sesión 3 cerrada (pantalla de Clientes; falta el recorrido del dueño). Sesión 4 cerrada (pantalla de Pedidos, probada también en la base real). Sesión 5 cerrada (cambio 023 aplicado). Sesión 6 cerrada (pantalla de Entregas, probada en la base real). Sesión 7 cerrada (cambio 024 aplicado). Sesión 8 cerrada (pantalla de Cobranzas; falta el recorrido del dueño). Sesiones 9 a 12 cerradas (cambios 025, 026 y 027 aplicados). Sesión 13 cerrada (pantalla de Vendedores; falta el recorrido del dueño). Sesión 14a cerrada (cambio 028 aplicado). Sesión 14b cerrada (pantalla de Mostrador, probada en la base real; faltan impresora y lector físicos). Sesión 15 cerrada (cambio 029 aplicado; Libro IVA y estadísticas probados en la base real). Sesión 16 cerrada (cambio 030 aplicado). Sigue la 17, con respaldos probados antes.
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
| 3 | ¿Con qué permiso se conecta cada empresa a ARCA? | Delegación: el cliente autoriza a Dromux en la página de ARCA y no entrega claves. La otra forma es un certificado por empresa: más trámite y más claves que cuidar | **Delegación: cada empresa autoriza a Dromux** (30/12/2026) |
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

**Gerentes (31), respondido por el dueño el 31/12/2026:** nada fijo, cada empresa trabaja distinto. Puede no tener gerente, tener uno o varios, y cada uno con su porcentaje. Cada gerente se prende o se apaga; quién es y cuánto cobra lo carga la empresa. Sin cantidades, nombres ni porcentajes en el código.

**Falta responder:** nada para la 12. Vacías sin urgencia: 10, 11, 21, 24, 25, 26, 33, 37 y las hojas «Listas y comisiones» y «Quiero agregar».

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
| 9 | Facturación: base y puntos de venta | Opus | Comprobantes y marcas, sin ARCA | 5 | **Cerrada** (30/12/2026) |
| 10 | Conexión con ARCA, modo de prueba | Opus | Comprobante autorizado en pruebas | 9 | **Cerrada** (30/12/2026) |
| 11 | Facturación: pantallas y PDF | Sonnet | Factura, notas y QR | 10 | **Cerrada** (31/12/2026) |
| 12 | Comisiones: base | Opus | Cálculo por lista, cobro y gerente | 7 | **Cerrada** (31/12/2026) |
| 13 | Vendedores y comisiones: pantalla | Sonnet | Liquidación del mes en PDF | 12 | **Cerrada** (31/12/2026) |
| 14a | Mostrador: base (cliente y producto sin cargar) | Opus | Vender y cobrar en un solo paso, sin ficha | 8, 11 | **Cerrada** (31/12/2026) |
| 14b | Mostrador: pantalla | Sonnet | Vender y cobrar en una pantalla | 14a | **Cerrada** (31/12/2026) |
| 15 | Libro IVA, estadísticas y exportación | Sonnet | Excel para el contador | 11, 13 | **Cerrada** (31/12/2026) |
| 16 | Revisión crítica completa | Opus | Matriz de roles y módulos aprobada | todas | **Cerrada** (31/12/2026) |
| 17 | ARCA real y publicación | Opus | Primera factura real | 16 y respaldos | Pendiente |

Las sesiones 1 a 8 sirven aunque el cliente no use Facturación. Antes de la 17 hace falta el plan de Protecciones (respaldos probados).

## 7. Reglas que se construyen
- **Precio:** se elige una de las listas del cliente (la principal viene marcada); si no tiene, la de su tipo o la general. Usar otra más barata la autoriza el dueño o el gerente. El precio y la lista quedan guardados en el pedido.
- **Comisión:** el porcentaje se busca por vendedor y lista; si no hay, por lista; si no hay, el general. Se guarda en la venta: cambiar la regla no toca lo anterior. Recomendado: sobre el neto y a medida que se cobra. Una devolución la descuenta.
- **Gerente:** opcional. Una empresa puede no tener, o tener uno o varios; cada uno con porcentaje propio sobre su equipo, que se prende o apaga. No se le quita al vendedor.
- **Cobro:** un recibo puede tener varios medios y cubrir varias ventas; lo que sobra queda a favor. Un cheque se guarda en su registro definitivo, que Finanzas después completa.
- **ARCA sin respuesta:** antes de reintentar se consulta si el comprobante ya salió. Mientras tanto queda «Por facturar», nunca «Facturado».

### ARCA: qué está confirmado
- **Verificado en ARCA o Boletín Oficial:** el servicio WSFEv1 cubre A, B, C y M ([ARCA](https://www.afip.gob.ar/ws/documentacion/ws-factura-electronica.asp)); el QR es obligatorio ([ARCA](https://www.arca.gob.ar/fe/qr/)); en venta de bienes se emite hasta el último día del mes de la entrega, y desde $ 10.000.000 se identifica al consumidor final ([RG 5866/2026](https://www.boletinoficial.gob.ar/detalleAviso/primera/343656/20260629)).
- **Verificado el 30/12/2026 en la norma o el manual oficial:**
  - Condición de IVA del cliente obligatoria desde el 1/12/2026; Factura A solo con CUIT; tipos y numeración por punto de venta; tolerancia de un centavo por alícuota; una nota siempre dice qué comprobante corrige ([manual WSFEv1 v4.8](https://www.arca.gob.ar/fe/ayuda/documentos/wsfev1-RG-4291.pdf)).
  - Leyenda de la Ley 27.743: «Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)», con «IVA Contenido» y «Otros Impuestos Nacionales Indirectos», en ventas a consumidor final ([RG 5614/2024](https://www.argentina.gob.ar/normativa/nacional/norma-407183/texto)).
  - Notas de crédito y débito: dentro de los 15 días corridos del hecho que las motiva ([RG 4540/2019](https://biblioteca.afip.gob.ar/dcp/REAG01004540_2019_07_31)).
- **Remito** ([RG 5678/2025](https://www.argentina.gob.ar/normativa/nacional/resoluci%C3%B3n-5678-2025-411918/texto), leída en resumen): puede ser digital, pero sigue exigiendo un código de ARCA (CAI). El remito del sistema no lo tiene: sirve como control interno (H-V09).
- **Por prensa:** la contingencia (CAEA) queda solo para emergencias desde el 1/8/2026 ([nota](https://blog.aconpy.com/2026/05/29/facturacion-uso-del-caea-limitaciones-en-su-uso-y-prorroga/)); factura MiPyME desde $ 5.549.862 ([nota](https://blog.aconpy.com/2026/04/10/factura-de-credito-electronica-mipyme-monto-minimo-a-partir-del-14-de-abril-2026/)). El sistema avisa, pero no emite MiPyME.
- **Para el contador:** remito con CAI; si le toca MiPyME; si un producto con IVA 0 es «exento» o «no gravado»; si a la empresa le corresponde «Factura A con leyenda»; percepciones.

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

### Sesión 9 (30/12/2026): cerrada
- **Base real:** 025 aplicado por el dueño; 8 comprobaciones correctas y 9 huellas iguales. Las 10 ventas anteriores siguen sin marca y sin IVA; ninguna empresa tiene Facturación prendida. Ventas, Nueva venta, Pedidos, Cobranzas y Resumen abren sin errores (administrador, sin guardar).
- **Archivo:** `cambios/025_facturacion_comprobantes_y_puntos_de_venta.sql`, con deshacer y 8 comprobaciones. 5 tablas nuevas y 30 funciones nuevas. Con el módulo Facturación apagado (hoy, todas las empresas) no cambia nada de lo que se ve.
- **Reglas:**
  - La marca no se guarda: se calcula con los comprobantes autorizados. Enviar y autorizar son funciones solo del servidor; ningún usuario, ni el administrador, puede poner «Facturado».
  - Se factura un pedido (aunque no se haya entregado) o una venta directa, todo o por cantidades. **Mitad Facturado, mitad Presupuesto:** se factura una parte y el resto sigue siendo Presupuesto; queda guardado quién lo hizo.
  - Facturar un Presupuesto suma su IVA a la cuenta del cliente como un «cargo»; hay que confirmar el importe antes. Facturar algo que ya iba con IVA no cambia la deuda.
  - Tipo A, B o C según la condición de IVA de las dos partes. Faltan datos del cliente o de la empresa: no deja facturar y dice qué falta.
  - **IVA según quién factura (recordado por el dueño):** si la empresa es monotributista o exenta, emite C y no suma IVA. Si es Responsable Inscripto y el cliente es consumidor final, emite B: el IVA está dentro del precio final y se informa como «IVA contenido». Se quitó de Opciones «Sumar el IVA en las ventas directas» cuando hay Facturación: ya lo decide la marca.
  - Un comprobante emitido no se modifica ni se borra: se corrige con nota de crédito (por productos o por importe) o de débito. Devolver algo ya facturado deja el aviso «falta la nota de crédito».
  - De a un envío por punto de venta y tipo. Sin respuesta de ARCA sigue «Por facturar». Si la cuenta del cliente no se puede actualizar, la autorización igual queda guardada, con un aviso y un reintento.
  - Todo empieza en modo de prueba; pasar a real no se puede desde la aplicación (sesión 17).
- **Venta directa (H-V07):** con Facturación activa se elige «Por facturar» o «Presupuesto». **Quien despacha (H-V06)** ya puede consultar la marca, sin importes; mostrarla es de la sesión 11.
- **Probado en copia local, con ARCA simulado:** `facturacion.mjs` 245/245 (tipos por condición de IVA, centavos por partes, facturar de más, doble clic, rechazo, corte, notas, permisos, otra empresa, 172 operaciones al azar, 3.000 ventas por facturar en menos de medio segundo, 200 renglones, deshacer igual), `base:probar` completo, `base:frontend` sin errores y compila. Nueva venta en el navegador con la marca simulada (escritorio y 375 px): $ 157,30 con factura y $ 130 como Presupuesto; el guardado se bloqueó a propósito.
- **Revisión crítica:** hecha en la misma sesión, sin un segundo revisor. Corregido: anular una venta ya bonificada con nota devolvía dos veces la bonificación.
- **Sin probar:** crear un comprobante o una venta con marca en la base real (Facturación está apagada); dos personas facturando a la vez con conexiones reales (la copia usa una sola; se probaron los turnos uno detrás de otro); 768 y 1024 px.
- **Para la sesión 10:** resolver H-V11 en su cambio de base (026); confirmar con el servicio los códigos de alícuota (3, 4, 5, 6, 8 y 9). Usar `facturacion_iniciar_envio` (fija número y fecha; si ya estaba enviado, hay que consultar) y `facturacion_registrar_respuesta` (autorizado, rechazado o no_enviado).
- **Para la sesión 11:** `facturacion_opciones`, `_revisar`, `_crear`, `_pagina_por_facturar`, `_pagina_comprobantes`, `_detalle` (trae las leyendas) y `_marcas` (hasta 500 por vez).

### Sesión 10 (30/12/2026): cerrada
Construida y probada con el ARCA de prueba verdadero (facturas y notas C) desde la computadora. La función está en Supabase; el primer comprobante enviado desde ahí queda para la sesión 11.
- **Base:** `cambios/026_facturacion_conexion_con_arca.sql`, con deshacer y 6 comprobaciones. **Aplicado por el dueño el 30/12:** 6 comprobaciones correctas y 9 huellas iguales. Anota cada intento de envío, guarda el pase de ARCA solo para el servidor y resuelve H-V11 (con Facturación activa no se vende «con factura» sin la condición de IVA de la empresa).
- **Función del servidor:** `supabase/functions/facturar-arca/`. **Publicada por el dueño el 30/12;** responde y rechaza pedidos sin sesión, con sesión falsa o desde otro sitio. Comprueba sesión, empresa y permiso; firma; pide número y autorización; traduce los errores. Solo conoce las direcciones de prueba de ARCA.
- **Reglas:**
  - El número se fija y se guarda antes de salir. Sin respuesta, se consulta ese número; si ARCA no lo tiene, se repite el mismo: solo uno puede entrar.
  - Un rechazo o un «no lo recibí» no es definitivo si otro envío quedó sin respuesta hace menos de 10 minutos.
  - Problema de la empresa (sin autorización, punto de venta mal): vuelve a pendiente. Problema del comprobante: queda rechazado, con el motivo.
  - ARCA da un solo pase cada 12 horas aproximadamente. Si `arca:probar` lo pidió desde la computadora, Supabase puede tener que esperar a que venza.
- **Comandos del dueño** (`scripts/arca.mjs`): `arca:pedido`, `arca:certificado`, `arca:probar`, `arca:subir`. La clave queda en su carpeta de usuario, fuera del proyecto, y no se muestra.
- **Probado:** `arca.mjs` sin fallas (1138 y 1263 comprobaciones en dos corridas; parte es al azar) con cortes antes y después de llegar, respuestas tardías, varios a la vez, permisos, otra empresa y deshacer igual. `base:probar` completo sin fallas. `base:frontend` sin errores y compila. La firma la acepta OpenSSL y el ARCA de prueba verdadero la lee bien (rechazó, como corresponde, un certificado inventado). Comandos ensayados con una carpeta de mentira, salvo la carga en Supabase.
- **ARCA de prueba verdadero (`arca:probar`, 30/12):** autorizó factura, nota de crédito y nota de débito C. Corte después de autorizar y corte antes de llegar: una sola factura en los dos. Rechazó a una empresa que no autorizó a Dromux. Códigos de IVA 3, 4, 5, 6, 8 y 9 confirmados. **Dato:** autorizó una C a un cliente con un CUIT que no existe, sin avisar: ARCA no controla eso por nosotros.
- **Revisión de seguridad:** hecha en la misma sesión, sin un segundo revisor. Hallazgo nuevo H-V12, que bloquea la sesión 17.
- **Sin probar:** facturas y notas A y B con el ARCA verdadero (solo simuladas); un comprobante enviado desde la función en Supabase, con su certificado guardado ahí; dos personas a la vez con conexiones reales.
- **Límite:** un monotributista solo emite C. Para A y B con el ARCA de prueba hace falta el CUIT de una empresa Responsable Inscripto, con permiso de su dueño: `npm run arca:probar -- CUIT`.
- **Para la sesión 11:** empezar enviando una factura C desde Supabase en «Empresa de prueba» (después del 31/12 a las 02:36, cuando vence el pase de la computadora; no correr `arca:probar` antes de esa prueba). La pantalla llama a `facturar-arca` con `empresa_id` y `comprobante_id`, y vuelve a consultar lo que quedó esperando.

### Sesión 11 (31/12/2026): cerrada
Pantallas y PDF construidos y probados con la base real en modo de prueba. El dueño leyó el QR con su teléfono: abre la página de ARCA.
- **Hecho:** `src/modulos/facturacion/` (Por facturar, Comprobantes, Puntos de venta, ventana para emitir, PDF con QR y leyendas), marcas en Pedidos, Ventas, Entregas, Cobranzas y Remitos (H-V06), aviso de fin de mes en Inicio y en Por facturar, ayuda de la pantalla. Sin cambios en la base. Se agregó la biblioteca `qrcode-generator` (aprobada por el dueño).
- **Probado en una copia local** (base en memoria, función verdadera y ARCA simulado): 230 ventas por facturar, rechazo de ARCA, pedido de 200 renglones, factura A, B y A a monotributista, nota de crédito total, marca del pedido de «Por facturar» a «Facturado», rol que solo mira, 375, 768, 1024 y 1440 px, sin resultados y sin conexión. PDF mirado por dentro (7 hojas con 200 renglones). Compila y `base:frontend` sin errores (6 restos conocidos).
- **Probado en la base real (31/12, «Empresa de prueba»):** venta 11, factura C 00001-00000005 y nota de crédito C 00001-00000002 autorizadas por ARCA de prueba, enviadas desde la función en Supabase. La marca pasó a «Facturado» en Ventas y Cobranzas, y volvió a «Por facturar» con la nota. El sistema frenó antes de emitir por falta de condición de IVA y por un CUIT inventado del cliente de prueba (se le puso consumidor final sin número).
- **Corregido al probar:** el resumen de Cobranzas llamaba «Por facturar» a la marca elegida al vender, aun ya facturada; ahora dice «Con factura».
- **Sin probar:** compartir con el botón; nota de crédito o factura por parte de las cantidades; nota de débito; la marca después de facturar en Ventas, Entregas, Cobranzas y Remitos; Puntos de venta cargando datos desde cero.

### Sesión 12 (31/12/2026): cerrada
Construida y probada en una copia local. El dueño aplicó el 027 en la base real: 7 comprobaciones correctas y 9 huellas iguales a las del proyecto.
- **Archivo:** `cambios/027_ventas_comisiones.sql`, con deshacer y 7 comprobaciones. 8 tablas y 23 funciones nuevas (354 en total) y la acción «Gestionar» en el permiso Comisiones. Empieza apagado en todas las empresas: no cambia nada de lo que se ve.
- **Reglas:**
  - Al registrar una venta o entrega se guarda quién cobra y con qué porcentaje. Cambiar después un porcentaje, un equipo o una opción no toca lo anterior. Las ventas anteriores a encender las comisiones no generan nada, salvo que alguien las asigne a mano.
  - Porcentaje, de más a menos específico: persona y lista, persona, lista, general. **Interpretación:** el propio de la persona gana al de la lista. Rige desde hoy o una fecha futura. En un pedido vale el del día de cada entrega.
  - Gerentes: ninguno, uno o varios, con equipo y porcentaje propios, que se prenden o apagan. «Participación» es lo mismo sobre todas las ventas (los dueños). Un gerente no cobra como gerente por lo que vende él, salvo que la empresa lo elija.
  - Siempre sobre el neto sin IVA, a medida que se cobra (o al vender, opción por empresa). Presupuesto da comisión salvo que la empresa lo apague. El IVA de facturar después y las notas de débito no dan comisión.
  - La venta es de quien figura en ella si está cargado como vendedor; si la registró la administración, del vendedor del cliente. Se puede corregir con motivo.
  - Una liquidación paga lo ganado hasta un día menos lo ya liquidado. Un cobro anulado o una devolución posterior se descuentan solos en la siguiente. Si alguien queda en contra, no se liquida: pasa al período siguiente.
  - Con Finanzas, el pago sale de una caja o banco; sin Finanzas, queda anotado. Se paga entera y una sola vez; un pago se puede anular y el dinero vuelve a la cuenta.
  - Cada uno ve lo suyo; el gerente, además, la comisión por ventas de su equipo (no sus pagos). Configurar («Editar») y liquidar («Gestionar») son permisos separados; quien tiene uno de los dos ve las de todos.
- **Probado en copia local:** `comisiones.mjs` 278/278 (ejemplo del PDF, cobro en partes, cobro anulado después de liquidar, cambio de porcentaje, gerente que vende, listas mezcladas, IVA, doble clic, permisos, otra empresa, 260 operaciones al azar contra una cuenta aparte, 50 vendedores con 6.000 ventas en 0,2 segundos, deshacer igual), `base:probar` completo, `base:frontend` sin errores (6 restos conocidos) y compila.
- **Revisión crítica:** hecha en la misma sesión, sin un segundo revisor. Corregido: el resumen tardaba 28 segundos con 6.000 ventas.
- **Sin probar:** los cálculos con datos en la base real (comisiones apagadas; se recorren con la pantalla, sesión 13); dos personas liquidando o pagando a la vez con conexiones reales (la copia usa una sola).
- **Límites:** solo cobran comisión personas con usuario en la empresa. Corregir una venta vieja usa el equipo de hoy.
- **Para la sesión 13:** `ventas_opciones_comisiones`, `_guardar_opciones_comisiones`, `_guardar_vendedor`, `_guardar_porcentajes`, `_resumen_comisiones`, `_detalle_comisiones`, `_comision_de_venta`, `_corregir_comision`, `_liquidar_comisiones` (se manda el importe visto: si cambió, no liquida), `_pagina_liquidaciones`, `_detalle_liquidacion` (trae todo para el PDF), `_pagar_liquidacion` y las dos de anular. Sumar Comisiones a las plantillas de rol, corregir el texto del permiso y aclarar que el porcentaje de comisión de Precios es otra cosa: solo sirve para calcular precios.

### Sesión 13 (31/12/2026): cerrada
- **Base real:** sin cambios; usa lo aplicado con el 027.
- **Pantalla (`ventas/vendedores/`):** Ventas › Vendedores con Comisiones (lo de cada persona; el gerente, su equipo), Liquidaciones (pagar, anular, PDF) y Configuración (opciones, quién cobra, equipos y porcentajes por lista en una tabla). En el detalle de una venta, «Comisión» muestra quién cobra y deja cambiar el vendedor con motivo.
- **Además:** plantillas de rol Vendedor y Gerente de ventas ven su comisión; Administración además liquida y paga. Los roles ya creados lo reciben a mano. Texto del permiso corregido y aclarado el porcentaje de comisión de Precios.
- **Probado en copia local, con el navegador y datos inventados:** 53 personas y 260 ventas; liquidar 53 juntas; pagar una desde un banco; anular una liquidación; cambiar un porcentaje; cambiar el vendedor de una venta; el vendedor ve solo lo suyo y el gerente su equipo; 375, 768, 1024 y 1440 px sin desborde. PDF de 140 ventas generado (5 hojas). Compila y `base:frontend` sin errores (6 restos conocidos).
- **Corregido al probar:** al pagar, la pantalla saltaba a otra liquidación; quien solo ve lo suyo entra directo a sus ventas; casillas de las ventanas.
- **Recorrido en la base real (31/12, «Empresa de prueba», usuario Demo):** activar, marcar vendedor, 5 %, venta Nº 12 cobrada ($ 6.530 → $ 326,50), liquidar, pagar desde «Caja de prueba», anular el pago y la liquidación Nº 1; la caja muestra salida y devolución. PDF mirado (armado con los mismos datos). Quedan las comisiones encendidas en esa empresa y $ 326,50 por liquidar.
- **Sin probar:** pagar sin Finanzas; con datos reales solo se entró como administrador (vendedor y gerente, en la copia local); rol Administración; sin conexión; tablet física; impresión en papel.

### Sesión 14a (31/12/2026): cerrada
- **Base real:** cambio 028 aplicado por el dueño y verificado: 8 controles correctos y 9 huellas iguales.
- **Sin cliente cargado:** la venta lleva el nombre y el documento que se escriban, o «Consumidor final», y se cobra entera en el mismo paso. Por dentro usa un cliente oculto por empresa: no aparece en Clientes, no se edita y no admite pedidos, cotizaciones ni saldo a favor. Cada recibo paga una sola venta, para que el dinero de una persona no pague lo de otra.
- **Si se anula ese cobro,** la venta vuelve a quedar por cobrar, en Cobranzas, como «Consumidor final»; se encuentra por el nombre escrito. El dinero de una devolución se devuelve por venta.
- **Producto sin cargar:** nombre, unidad, cantidad, precio e IVA (si falta, el habitual de la empresa). Sirve en venta, cotización y pedido, y se entrega y se factura. No descuenta stock ni vuelve al stock, no se fabrica, y la rentabilidad lo cuenta como «sin costo». Da la comisión general o la de la persona.
- **Permiso nuevo «Vender productos sin cargar»:** al aplicar lo recibe solo el administrador; la plantilla Gerente de ventas lo trae para roles nuevos. Quien no lo tiene puede pasar a pedido una cotización vigente que ya los incluya, sin cambiar el precio.
- **Factura:** sin ficha siempre es a consumidor final (B o C). Por importe alto pide documento, que se puede indicar al facturar. La Factura A necesita ficha.
- **Probado en copia local:** `mostrador.mjs` 147/147 (con 20.000 ventas de mostrador, vender tarda menos de 0,1 s), `base:probar` completo sin fallas, deshacer deja la base igual, `base:frontend` con los 6 restos conocidos y compila.
- **Revisión crítica:** permisos, otra empresa, reintentos, dinero entre personas y costos, sin fallas pendientes. Corregido al construir: consultar el saldo de una venta recorría todas las del cliente.
- **Sin probar:** dos cajas vendiendo a la vez con conexiones reales (la copia usa una sola); vender en la base real, que se hace con la pantalla (14b).
- **Límites:** una cotización hecha sin cliente no pasa sola al mostrador: para pedido hace falta ficha. El mostrador usa la lista general. Hasta 200 renglones por venta (antes 40).

### Sesión 14b (31/12/2026): cerrada

- **Qué quedó:** Ventas › Ventas tiene dos vistas, «Ventas» y «Mostrador». Mostrador busca por nombre, código o código de barras, permite escribir un producto sin cargar, cobra con varios medios, muestra el vuelto y ofrece ticket de 80 mm («no válido como factura») y factura. Teclas: F2 buscar, F8 importe, Enter agrega o cobra.
- **Reglas de pantalla:** sin ficha se cobra todo en el momento; con ficha puede quedar todo o parte por cobrar. El vuelto sale solo del efectivo. Depósito, lote y cuenta se proponen solos y se pueden cambiar. Si se corta la conexión al cobrar, la venta queda bloqueada y solo se puede reintentar la misma.
- **Adaptado:** cotización, pedido, entrega, detalle de venta, devolución de dinero, Cobranzas (cobro de a una venta, sin saldo a favor) y factura (nombre y documento de quien compró). Los productos para vender ya no se cortan en 500.
- **Archivos:** `ventas/mostrador/`, `ventas/compartido/{ProductoSinCargar,refrescarVentas,ticketPdf}`. Sin cambios de base.
- **Pruebas sin guardar (respuestas simuladas):** tres envíos seguidos mandan uno; corte y reintento con datos idénticos; error de la base sin perder lo cargado; 200 renglones y tope; 375, 768, 1280 y 1440 px. Compila; `base:frontend` con los 6 restos conocidos.
- **Pruebas en «Empresa de prueba»:** venta de mostrador Nº 14 ($ 180, vuelto $ 20, dos Enter: una sola venta), anulación y nuevo cobro, devolución de un producto sin cargar y de su dinero; cotización Nº 5, pedido Nº 3, remito Nº 16 y venta Nº 15 con un producto sin cargar. Stock 45 → 43, correcto. Factura revisada, sin emitir.
- **Segunda ronda, hecha por Claude a pedido del dueño (31/12/2026):** recorrido completo con teclado y código de barras escrito como lo manda el lector (venta Nº 16, con lote y producto sin cargar); dos pestañas cobrando en el mismo milisegundo las últimas 3 unidades de un lote: entró una (Nº 17) y la otra recibió el aviso, sin stock negativo. «Ver como» Vendedor de prueba. Con permisos y módulos simulados en el navegador: sin cobrar, sin productos sin cargar, sin vender y sin Finanzas. Factura con DNI válido e inválido, sin emitir; 1024 px. `base:probar`: las 21 pruebas bien.
- **Corregido en esa ronda:** el lote propuesto no cambiaba si dejaba de alcanzar; «Mostrador» se mostraba a quien no puede crear ventas (`accion` optativa por vista en `mapa.js`); el importe podía quedar tapado por el vuelto; el botón decía «Cobrar» a quien no cobra.
- **Límite conocido:** un producto va en un solo renglón, así que una cantidad repartida en dos lotes se vende en dos ventas.
- **Datos que quedaron en «Empresa de prueba»:** producto PT-LOTES con código de barras 7790001000015 y precio $ 100 en la lista.
- **Sin probar:** impresora de tickets y lector físicos; usuarios limitados con su propia sesión en la base real (en la copia local, sí).

### Sesión 15 (31/12/2026): cerrada
- **Cambio de base (`029_ventas_libro_iva_y_estadisticas.sql`, con deshacer y 3 controles):** dos consultas de solo lectura, sin tablas ni datos modificados. **Aplicado por el dueño el 31/12:** 3 controles correctos y 9 huellas iguales.
- **Pantallas:** Facturación › Libro IVA (totales, IVA por alícuota, comprobantes y Excel) y Reportes › Ventas (por cliente, vendedor, producto, lista y facturación, comparado con el período anterior, y Excel). En un entorno sin el 029, las dos avisan que todavía no están activas.
- **Reglas:** el libro incluye solo comprobantes autorizados, por su fecha; las notas de crédito restan; pide ver Facturación y «las ventas de todos». Las estadísticas van sin IVA, por fecha de venta, menos devoluciones; quien no ve las ventas de todos suma solo las suyas. Se compara con los mismos días del mes anterior. Ningún costo. Al descargar se vuelve a consultar al servidor.
- **Probado en copia local:** `libro.mjs` 33/33 (totales iguales a los comprobantes al centavo, un año con 6.000 ventas en menos de 0,1 s, permisos, otra empresa, deshacer), `base:probar` completo sin fallas, `base:frontend` sin errores (6 restos conocidos) y compila. Navegador con datos inventados: 240 filas, vacío, error y sin el 029; 375, 768, 1024 y 1440 px. Excel abierto con Microsoft Excel.
- **Revisión crítica:** hecha en la misma sesión, sin un segundo revisor.
- **Probado en la base real, «Empresa de prueba» (31/12, administrador, solo lectura):** Libro IVA con la factura y la nota de crédito de prueba (total $ 0, igual que la base); Ventas $ 8.610 en 14 ventas contra $ 120 el mes anterior, igual que una consulta directa; los cinco agrupamientos; los dos Excel armados y leídos sin guardarlos; 375 y 1280 px sin desborde.
- **Sin probar:** roles limitados en la base real (sí en copia local); tablet física; que el contador acepte las columnas del Excel; un libro con IVA (la empresa de prueba emite C).
- **Límites:** las estadísticas usan el vendedor que figura en la venta, no una corrección hecha después en Comisiones. El archivo del libro no es el de presentación digital de ARCA: es una planilla para el contador.

### Sesión 16 (31/12/2026): cerrada
- **Cambio de base (`030_ventas_revision_critica.sql`, con deshacer y 6 controles):** **aplicado por el dueño el 31/12:** 6 controles correctos y 9 huellas iguales. No modifica datos guardados.
- **Fallas reproducidas en copia local y corregidas:**
  - Permisos: quien solo despacha leía el total y los precios por producto de una venta consultando la base directo (H-V05 decía que los precios no se veían: era incorrecto).
  - Dinero: devolver un producto después de una bonificación por nota de crédito podía devolver de más (ejemplo: $ 100 de más y el cliente se quedaba con otro producto casi gratis). Ahora el tope es por alícuota.
  - Dinero: una devolución hecha con una nota de crédito en curso dejaba la nota autorizada por ARCA sin llegar a la cuenta. Ahora se pide terminar o descartar la nota primero.
  - Dinero: un cobro aceptaba fechas futuras o de hace décadas, y el efectivo podía entrar en un banco.
- **Corregidas por lectura del código y probadas después del cambio:** anular un cobro o el pago de una comisión con Finanzas apagada; ganancia inflada por bonificaciones; clasificación del IVA 0 en la nota de crédito.
- **Dos usuarios a la vez:** se ordenaron los turnos en órdenes de fabricación, liquidaciones y activación de lotes. Leído en el código; **no reproducido**, la copia local tiene una sola conexión.
- **Pantallas:** Vendedores › «Ver cuáles» lista las ventas sin vendedor y permite asignarlas (H-V16); Tesorería ofrece solo cajas para el efectivo; los remitos muestran número y cliente a quien despacha.
- **Probado en copia local:** `revision_ventas.mjs` 362/362: 9 roles y otra empresa en 12 operaciones, 16 combinaciones de módulos con venta, pedido, entrega, cobro y anulación completos, reintentos, costos, deshacer. `base:probar` completo (23 pruebas), `base:frontend` sin errores (6 restos conocidos) y compila. Listado nuevo con 230 ventas inventadas a 375, 768, 1024 y 1440 px.
- **Base real, administrador de «Empresa de prueba», solo mirando:** 13 pantallas de Ventas, Facturación, Stock, Finanzas y Reportes sin pedidos con error.
- **Base real, vendedor con su propia sesión («Empresa de prueba»):** ve solo sus ventas (2 de 17), sin costos, cajas ni comprobantes; la base rechaza cobrar, anular cobros, devolver, cambiar precios, liquidar, ganancias, Libro IVA y ventas sin vendedor. Registró la venta Nº 18 ($ 130, sin cobrar) con doble toque en «Confirmar»: una sola venta y una sola baja de stock. Esa venta queda cargada.
- **Base real, antes de aplicar:** funciones y reglas iguales al proyecto; ninguna venta, cobro o nota dañada por estas fallas.
- **Segunda revisión:** `erp-revisor-critico`, 9 hallazgos: 7 corregidos y 2 en `HALLAZGOS.md`.
- **Sin probar:** en la base real, los demás roles (despacho, cobranzas, facturación) con su propia sesión: se probaron en copia local. Dos personas a la vez y tablet física.
- **Decisión pendiente (no bloquea):** si hubo una bonificación y después devuelven una parte, hoy se devuelve el precio entero hasta agotar lo que queda. La alternativa es en proporción a la bonificación; cambia también la nota de crédito.
