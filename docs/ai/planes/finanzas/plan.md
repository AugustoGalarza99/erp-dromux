# Plan maestro: Finanzas y Tesorería

- **Estado:** esperando las respuestas del cliente y el visto bueno del dueño. No se tocó el sistema.
- **Pedido del dueño (23/12/2026):** traer al ERP la Tesorería de DromuxCRM (carpeta `Tesoreria/`), igual o mejor, conectada con los demás módulos y que funcione aunque falte alguno.
- **Versión prevista:** después de Ventas. Se publica por bloques.
- **Archivos:** sesiones y mensajes en [sesiones.md](sesiones.md); cómo cargar las respuestas en [correcciones.md](correcciones.md); PDF y Excel en `para-el-cliente/`. Antes va [Ventas](../ventas/plan.md).

## 1. En simple
Hoy el ERP sabe cuánta plata hay en cada caja y banco. Falta saber si es la que realmente hay, qué cheques vencen, qué se debe y si la plata alcanza el mes que viene. Todo eso ya está resuelto en DromuxCRM: se trae la forma de trabajar y se rehace por dentro con las reglas del ERP.

## 2. Cómo está hoy
[V] leído en código o base; [H] hipótesis.

### En el ERP
- [V] Cuentas con saldo inicial, ingresos, egresos, transferencias, cobros de ventas, pago a proveedores y rentabilidad.
- [V] Los movimientos no se editan ni se borran. Las cuentas no guardan moneda: todo es en pesos.
- [V] El saldo suma movimientos y cobros de ventas desde lugares distintos; cada función nueva tendría que acordarse de sumar los dos.
- [V] No hay categorías, cheques, cierre de caja, vencimientos, gastos fijos, préstamos ni flujo de fondos.
- [V] Todo Finanzas usa un solo permiso. Rentabilidad es solo del administrador.
- [V] Compras ya tiene deudas y pagos a proveedores, con fallas anotadas en su plan (no se anula un pago, saldos trabados).

### En DromuxCRM
Se leyeron las pantallas y la estructura de la base (22 tablas de finanzas y sus funciones). No se leyeron ni copiaron datos de sus clientes.
| Pantalla de DromuxCRM | Qué se hace en el ERP |
|---|---|
| Cajas y bancos | Se trae: banco, CBU, alias y moneda (pesos o dólares) |
| Movimientos | Se trae con categorías y pendientes. **Cambia:** no se edita ni se borra; se anula y se carga bien |
| Cierre de caja | Se trae completo: contar billetes, diferencia con motivo, PDF y aviso si algo cambió después |
| Cheques | Se trae completo: propios, de terceros, eCheq, recorrido, rechazo explicado y reemplazo. **Cambia:** no se borran solos a los 75 días; se archivan |
| Dinero y cheques | Se une a Cheques y Movimientos como «Ver recorrido» |
| Flujo de fondos | Se trae: 30, 60 y 90 días, reserva, gastos fijos y «¿Y si…?» |
| Visión 360 y Resumen | Se unen en Finanzas › Resumen |
| Cuentas corrientes | Ya están en Ventas (sesiones 7 y 8). No se duplican; se suma cobrar en dólares |
| Proveedores | Los proveedores son los de Compras; se suman los gastos sin orden de compra |
| Planes de pago | Se trae: cuotas a clientes, entregas y cobro con cheque |
| Créditos empresa | Se trae: préstamos que tomó la empresa y sus cuotas |
| Exportar a Excel e Instrucciones | Se traen a Reportes y a la ayuda de cada pantalla |

No se traen: vehículos, patentes, «gasto agencia» ni «capital en autos». En su lugar: ventas, órdenes de compra, «retiro de socios» y stock valorizado (con permiso de costos).

## 3. Alcance
- **Entra:** todo lo de la tabla, más dos cosas que ofrecen otros sistemas y DromuxCRM no tiene: conciliación con el extracto del banco (Flexxus, Xubio, Rojosoft) y acreditación de tarjetas con su comisión (Flexxus controla cupones).
- **Después, si el cliente lo pide:** retenciones y percepciones, conexión directa con bancos, pago en lote, leer facturas con foto, centros de costo.
- **No entra:** contabilidad formal, sueldos (se cargan como gasto), pasar datos de DromuxCRM. El sistema no mueve plata de verdad: registra lo que la empresa hizo.

## 4. Decisiones
Las del negocio están en el Excel para el cliente. Estas son del dueño de Dromux:
| # | Pregunta en simple | Qué recomiendo y por qué | Respuesta |
|---|---|---|---|
| 1 | En DromuxCRM un movimiento se puede editar. ¿Acá también? | No: se anula con motivo y se carga bien. Así el cierre de caja siempre cierra | |
| 2 | ¿Un período de caja cerrado se puede tocar? | Solo con permiso especial y motivo; el cierre queda marcado | |
| 3 | ¿Finanzas se vende en uno o dos niveles? | Uno solo. Dos niveles complican la venta y las pruebas | |
| 4 | ¿Se hacen antes las sesiones 1, 2 y 5 de Compras? | Sí: corrigen los pagos a proveedores que Finanzas va a usar | |
| 5 | ¿La carpeta `Tesoreria/` se sube a GitHub? | No hace falta. Se conserva en la computadora y se borra al terminar, con su visto bueno | **No se sube.** La quita ahora y la repone para Finanzas (23/12/2026) |

## 5. Principios aplicados a este plan
- **Buenas prácticas:** un **libro único de dinero** (`finanzas_movimientos`): cada peso que entra o sale es un renglón con su origen (venta, compra, cheque, gasto, cuota). El saldo se calcula, no se guarda aparte. De DromuxCRM se toman reglas y textos, no se copia el código: usa otros nombres, otra base y otros estilos. Prueba nueva `pruebas/finanzas.mjs`. Número de cambio: el próximo libre.
- **Seguridad en Supabase:** permisos separados para cajas, movimientos, cierre, cheques, deudas, flujo y resumen; cada persona puede limitarse a sus cajas. Todo por funciones del servidor que revisan empresa y permiso, sin duplicar por reintento y ordenando a dos usuarios a la vez. Costos y ganancias, solo con permiso.
- **Diseño:** `GUIA_VISUAL.md`, seis pantallas:
  - Resumen · Caja y bancos (cuentas, movimientos, cierre, conciliación) · Cheques · Por pagar y cobrar (gastos, planes, préstamos) · Flujo de fondos · Rentabilidad.
  - Vencido primero, 220 filas, pesos y dólares siempre separados, celular y tablet.

### Conexión entre módulos
| Si la empresa… | Qué pasa |
|---|---|
| no tiene Ventas | Los ingresos se cargan a mano; planes de pago usan el mismo listado de clientes |
| no tiene Compras | Las deudas se cargan como gasto; el listado de proveedores está disponible igual |
| no tiene Stock o Producción | No muestra stock valorizado ni costo de fabricación |
| tiene Facturación | Cada cobro muestra «Facturado», «Por facturar» o «Presupuesto» según su venta |
| no tiene Finanzas | Ventas y Compras funcionan sin elegir caja |
| la contrata después | Elige fecha y saldos de arranque; lo anterior no se inventa |

## 6. Sesiones y progreso
| # | Sesión | Modelo | Resultado que se puede ver | Depende de | Estado |
|---|---|---|---|---|---|
| 1 | Libro único de dinero, monedas y permisos | Opus | Saldos iguales antes y después | Ventas 1 a 8 | Pendiente |
| 2 | Caja y bancos, movimientos y categorías: pantalla | Sonnet | Cuentas en pesos y dólares | 1 | Pendiente |
| 3 | Cheques: base | Opus | Los cinco casos de rechazo probados | 1 | Pendiente |
| 4 | Cheques: pantalla | Sonnet | Cartera, avisos y recorrido | 3 | Pendiente |
| 5 | Cierre de caja: base | Opus | Diferencia y anulación probadas | 1 | Pendiente |
| 6 | Cierre de caja: pantalla y PDF | Sonnet | Contar billetes y PDF para firmar | 5 | Pendiente |
| 7 | Gastos, deudas y gastos fijos: base | Opus | Una sola deuda por proveedor | 3, Compras 1, 2 y 5 | Pendiente |
| 8 | Gastos y deudas: pantalla | Sonnet | Qué vence y pagar | 7 | Pendiente |
| 9 | Planes de pago y préstamos: base | Opus | Cuotas exactas y cobro con cheque | 3 | Pendiente |
| 10 | Planes de pago y préstamos: pantalla | Sonnet | Cuotas vencidas primero | 9 | Pendiente |
| 11 | Flujo de fondos: base | Opus | Nada contado dos veces | 7, 9 | Pendiente |
| 12 | Flujo de fondos y Resumen: pantalla | Sonnet | Gráfico y «¿Y si…?» | 11 | Pendiente |
| 13 | Conciliación bancaria y tarjetas | Opus | Extracto comparado con el sistema | 2 | Pendiente |
| 14 | Exportar, avisos y ayuda | Sonnet | Excel del período | 12, 13 | Pendiente |
| 15 | Revisión crítica completa | Opus | Matriz de roles y módulos aprobada | todas | Pendiente |
| 16 | Publicación | Sonnet | Finanzas en el sitio | 15 y respaldos | Pendiente |

## 7. Reglas que se construyen
- **Cheque:** la caja se mueve recién cuando se cobra o se debita. Recibirlo baja la deuda del cliente; si se rechaza, la deuda vuelve. El mismo cheque no se usa dos veces.
- **Rechazo:** antes de confirmar se muestra en palabras simples qué pasa con la caja, el cliente y el proveedor. No se deshace: se carga el reemplazo.
- **Transferencia propia:** no cuenta como ingreso ni gasto.
- **Cierre:** saldo inicial + entradas − salidas = esperado. Toda diferencia lleva motivo. Un movimiento con fecha de un período cerrado lo deja marcado.
- **Flujo de fondos:** lo que se debe y venció cuenta como hoy; lo que nos deben y venció va aparte, porque no es seguro. Lo que no tiene fecha no entra en la línea. No es un consejo de inversión.
- **Dólares:** nunca se suman con pesos. Una deuda en pesos se puede cobrar en dólares guardando la cotización usada.

## 8. Riesgos y cómo volver atrás
| Riesgo | Cómo se controla |
|---|---|
| Contar dos veces la misma plata al unir los libros | Comparar cada saldo antes y después; si uno difiere, no se aplica |
| Dos deudas para la misma compra | La orden de compra es dueña de su deuda; un gasto no puede repetirla |
| Cheque usado dos veces | Bloqueo en el servidor y prueba con dos usuarios |
| Copiar fallas de DromuxCRM | Se traen reglas, no código; cada una con su prueba |
| Falla un cambio de base | Un solo bloque, con deshacer; lo aplica el dueño |

## 9. Resultado
*Se completa al cerrar cada sesión.*
