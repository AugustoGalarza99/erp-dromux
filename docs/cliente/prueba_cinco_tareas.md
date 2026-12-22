# Prueba con el cliente: cinco tareas sin ayuda

Sirve para ver si el sistema se entiende solo. No se evalúa a la persona: se evalúa el sistema. Dura unos 40 minutos.

## Antes de empezar
Prepararlo el día anterior, en «Empresa de prueba». No usar datos reales.

- [ ] La persona no vio antes estas pantallas y usa el equipo de todos los días (tablet, computadora o celular).
- [ ] Un producto con fórmula de 3 a 5 materiales, con stock para fabricar una tanda.
- [ ] Una orden de fabricación en cola, con todos sus materiales en stock (tarea 2).
- [ ] Un material por debajo de su mínimo y con proveedor (tarea 3).
- [ ] Una orden de compra emitida, con dos materiales y sin recibir (tarea 4).
- [ ] Una venta sin cobrar y una cuenta en Caja y bancos (tarea 5).
- [ ] El propietario hizo antes las cinco tareas completas, con guardado incluido.
- [ ] Alguien toma notas. Si la persona acepta, grabar la pantalla.

**Usuario:** administrador de prueba para las cinco tareas. Repetir la tarea 2 con el operario, que ve otra ventana: entrega un material por vez.
Todavía no usar un usuario vendedor: hay un problema de permisos pendiente (H-V01).

## Cómo se toma
1. Decir: «Quiero ver si el sistema se entiende. Contame en voz alta lo que pensás. Si algo no se entiende, el problema es del sistema».
2. Empezar cada tarea desde **Inicio** y leer la consigna tal cual, sin nombrar botones ni pantallas.
3. No ayudar ni señalar. Si pregunta, responder: «¿Qué harías si yo no estuviera?».
4. Dar una pista solo después de dos minutos sin avanzar, y anotarla.
5. Al terminar cada una, preguntar: «¿Cómo sabés que quedó hecho?» y «Del 1 al 5, ¿qué tan fácil fue?».

## Las tareas
Leer en voz alta solo la consigna. El camino es para quien toma notas.

### 1. Crear una orden
**Consigna:** «Hay que fabricar 10 unidades de [producto]. Dejalo cargado para que el taller lo haga».

- **Camino:** Producción → Órdenes → nueva orden → producto, cantidad y depósito → Seguir → Seguir → Crear orden.
- **Quedó bien si:** la orden aparece en la lista, en cola, con esa cantidad.
- **Mirar:** si entiende «Dejar en cola» y «Ya está fabricado», y si duda con el depósito de destino.
- **Tiempo de referencia:** 2 minutos.

### 2. Entregar los materiales
**Consigna:** «El taller va a empezar la orden [número]. Dales los materiales y que quede anotado».

- **Camino:** Producción → Órdenes → la orden → Entregar materiales → revisar → confirmar.
- **Quedó bien si:** la orden dice «Los materiales están completos» y bajó el stock.
- **Mirar:** si «Entregá 3 de 3 materiales» le parece algo pendiente o algo ya hecho. Con el operario, si entiende por qué tiene que elegir el depósito.
- **Tiempo de referencia:** 2 minutos; con el operario, 1 minuto por material.

### 3. Ver qué falta
**Consigna:** «Decime qué material te está faltando y cuánto habría que conseguir».

- **Camino:** Producción → Faltantes. También puede llegar desde Inicio.
- **Quedó bien si:** nombra el material y la cantidad sugerida. No hace falta que compre.
- **Mirar:** si va primero a Stock, y si distingue «Libre», «Alcanza para» y «Sugerido».
- **Tiempo de referencia:** 1 minuto.

### 4. Recibir una compra
**Consigna:** «Llegó el pedido de [proveedor]. Del primer material vino todo; del segundo, la mitad. Cargalo».

- **Camino:** Compras → Órdenes de compra → la orden → Recibir mercadería → depósito y cantidades → revisar → Sí, recibir.
- **Quedó bien si:** entró lo que llegó y la orden muestra que falta una línea.
- **Mirar:** si usa «Llegó todo lo pendiente» y después corrige, y si entiende que lo demás queda esperando.
- **Tiempo de referencia:** 3 minutos.

### 5. Cobrar una venta
**Consigna:** «[Cliente] te pagó en efectivo la mitad de lo que debe. Registralo».

- **Camino:** Finanzas → Cobros a clientes → la venta → Registrar cobro → monto y cuenta → Registrar cobro. También puede entrar por Ventas.
- **Quedó bien si:** la venta dice «En parte» y el saldo es la mitad.
- **Mirar:** si entra por Ventas o por Finanzas, y si nota que el botón está apagado porque falta elegir la cuenta.
- **Tiempo de referencia:** 2 minutos.

## Planilla
Resultado: **S** sola, **P** con pista, **N** no pudo.

| Tarea | Resultado | Tiempo | Primer lugar donde tocó | Dónde dudó (qué dijo o buscó) | Facilidad 1 a 5 |
|---|---|---|---|---|---|
| 1. Crear una orden | | | | | |
| 2. Entregar materiales | | | | | |
| 2 b. Con el operario | | | | | |
| 3. Ver qué falta | | | | | |
| 4. Recibir una compra | | | | | |
| 5. Cobrar una venta | | | | | |

Al final, preguntar:
1. ¿Qué palabra no entendiste o dirías de otra manera?
2. ¿Qué te hizo dudar de haberlo hecho bien?
3. ¿Qué es lo primero que buscarías mañana al llegar?

## Qué hacer con el resultado
- **Una N, o la misma duda en dos personas:** corregir antes de que el cliente use el sistema.
- **Una P o más del doble del tiempo de referencia:** anotar y revisar textos u orden de la pantalla.
- **Alguien cree que guardó y no guardó, o guarda dos veces:** corregir siempre, aunque pase una sola vez.

Con tres personas de tareas distintas (taller, compras y administración) alcanza para encontrar lo principal. Los tiempos de referencia son una estimación: ajustarlos con lo que tarde el propietario.
