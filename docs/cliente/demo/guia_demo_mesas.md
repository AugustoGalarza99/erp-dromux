# Demostración: fábrica de mesas

Ejemplo para mostrar el sistema: una fábrica que arma **mesas de escritorio con 2 cajones**.
Son datos cargados en una empresa, no forman parte del programa.

## Cargar (una sola vez, en una empresa vacía)
1. Supabase → proyecto nuevo → **SQL Editor**.
2. Pegar y ejecutar `cargar_demo_mesas.sql`. Al final muestra una tabla con 10 órdenes.
3. Si la empresa no es «Empresa de prueba B», cambiar el nombre en la línea marcada y en el resumen final.

## Cómo está armado el producto
```
Mesa de escritorio con 2 cajones (PT-001)
├── Tapa de mesa terminada (SE-001) ........ tablero, lija, laca
├── Estructura con patas (SE-002) .......... listón, tornillos, cola, laca
├── 2 × Cajón armado (SE-004) .............. panel, corredera, tornillos, cola
│   └── Frente de cajón con manija (SE-003)  tablero, manija, laca
└── Tornillos para el armado final
```

## Qué queda cargado
| Órdenes | Qué muestran |
|---|---|
| 1 a 5 | Un pedido de **2 mesas terminado**: todas las etapas y 2 mesas en stock |
| 6 a 10 | Un pedido de **4 mesas en curso**: tapa y frentes terminados, cajones en proceso, estructura y mesa en cola |
| Remitos 1 y 2 | Entrega de materiales a una orden, con el logo |

## Recorrido sugerido (15 a 20 minutos)
Los números de orden son los de la carga en «Empresa de prueba B» (comprobada el 30/11). En otra carga pueden variar entre las etapas.

1. **Stock → Ítems:** materias primas, insumos, semielaborados y el producto. «Todo se identifica con un código y una unidad».
2. **Stock → Stock por depósito:** cuánto hay de cada cosa; las correderas figuran «En mínimo».
3. **Producción → Fórmulas:** abrir la mesa y luego el cajón. «La receta se carga una vez y sirve para cualquier cantidad».
4. **Producción → ¿Alcanza el stock?:** consultar **50 tapas de mesa**: faltan tablero, laca y lija.
5. **Producción → Órdenes:** en el pedido de **4 mesas (orden 6)** mostrar «Etapas: 2 de 4 terminadas».
6. **Nueva orden:** elegir 1 mesa y mostrar que anuncia **5 órdenes**. Se puede crear o cerrar sin crear.
7. Terminar el pedido de 4 mesas delante del cliente:
   - Abrir la **orden 7** (cajones, ya con materiales) → **Terminar fabricación**.
   - Abrir la **orden 10** (estructura) → **Iniciar** → **Remito de entrega** → **Terminar fabricación**.
   - Terminar la **orden 6**: antes, entregar sus materiales; salen 4 mesas al stock.
8. **PDF del proceso** de la orden principal y de una etapa; y un **remito** en Stock → Remitos.
9. **Producción → Reposición:** las correderas figuran para comprar.

## Mensajes para el cliente
- Una sola orden arma todo el proceso, etapa por etapa.
- Lo que se fabrica para un pedido queda reservado para ese pedido.
- Cada entrega descuenta stock una sola vez y deja constancia de quién la hizo.
- Cada persona ve lo que le corresponde: el operario trabaja las órdenes sin ver costos.

## A tener en cuenta
- Hoy **¿Alcanza el stock?** mira solo el primer nivel: para una mesa muestra los semielaborados que faltan, no sus materiales. Por eso el ejemplo usa las tapas.
- Hoy **Reposición** lista como urgentes los semielaborados sin stock, aunque se fabrican y no se compran. Si preguntan, se resuelven con sus órdenes.
- Lo que se haga durante la demostración queda guardado y mueve el stock de ejemplo. Ensayar **sin confirmar** nada en las órdenes 6, 7 y 10, porque no se puede volver atrás.
- La carga no se puede repetir en la misma empresa. Para empezar de cero hace falta otra empresa vacía, o la baja completa de empresa (pendiente).
- Para mostrar la vista del operario hay que crear un usuario operario en esa empresa.
- Antes de la reunión: cargar el logo en **Ajustes → Documentos de producción** y probar el recorrido una vez.
