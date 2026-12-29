# Plan maestro: publicar la versión 1.4.0

- **Estado:** esperando visto bueno del dueño.
- **Pedido del dueño:** poner en el sitio todo el rediseño.
- **Versión:** 1.4.0. El sitio está en 1.0.9: esta versión reúne lo previsto para 1.1.0, 1.2.0, 1.3.0 y 1.4.0.

## 1. En simple
El diseño nuevo está solo en tu computadora. Se revisó mirando, pero nunca se guardó nada con las pantallas nuevas. Primero se prueban los guardados con datos inventados; después se publica.

## 2. Cómo está hoy
- [V] Compila. El cambio de base 018 ya está aplicado; al sitio publicado le faltan las pantallas que lo usan.
- [V] Nada está guardado en GitHub desde la 1.0.9: si se rompe la computadora, se pierde el rediseño. **Por eso la sesión 1 empieza por el commit.**
- [V] `npm run release` no acepta versiones con puntos: el número se cambia a mano o se corrige el programa.

## 3. Alcance
- **Entra:** guardar en GitHub, probar guardados, corregir lo que falle, publicar.
- **No entra:** funciones nuevas ni cambios de base. H-V01 (el vendedor no puede vender) va en el plan de Ventas.
- **Antes de publicar (29/12):** el código ya incluye la sesión 1 de Ventas y necesita el cambio 021, aplicado el 29/12. Sumar a la prueba: vender, remitir y cobrar con un usuario Vendedor.

## 4. Decisiones del dueño
| # | Pregunta en simple | Qué recomiendo | Respuesta |
|---|---|---|---|
| 1 | ¿Guardo ya en GitHub lo hecho, antes de probar? | Sí: guardar no es publicar y protege el trabajo | |
| 2 | ¿Se hace la prueba con el cliente antes o después de publicar? | Antes, en tu computadora, con `docs/cliente/prueba_cinco_tareas.md` | |

## 5. Principios aplicados a este plan
- **Buenas prácticas:** copia del sitio anterior antes de subir; un solo número de versión en commit, `public/meta.json` y `public/updates.json`.
- **Seguridad en Supabase:** pruebas solo en «Empresa de prueba»; repetir con administrador y operario. Sin claves en el commit.
- **Diseño:** cada guardado muestra confirmación, aviso y resultado; mirar también en una tablet real.

## 6. Sesiones y progreso
| # | Sesión | Modelo | Resultado | Estado |
|---|---|---|---|---|
| 1 | Guardar en GitHub y probar guardados | Sonnet | Lista de guardados probados, con lo que falló corregido | Pendiente |
| 2 | Publicar | Sonnet | El sitio muestra 1.4.0 | Pendiente |

## 7. Detalle y mensaje de cada sesión
### Sesión 1: guardar en GitHub y probar guardados (Sonnet)
- **Qué se hace:** commit con confirmación del dueño. Después, en «Empresa de prueba»: orden (crear, entregar, devolver, terminar, cancelar), envasado, fórmula, plan; ítem, entrada y salida de stock, remito, importación; pedido, orden de compra, recepción parcial y pago; cliente, presupuesto, venta, ajuste y cobro; movimiento de caja; rol y usuario.
- **Cómo se prueba:** comparar saldos antes y después; doble clic; operario real en órdenes; recepción con el rol de compras.
- **Queda cerrada si:** cada guardado de la lista se probó y lo que falló quedó corregido o anotado con tu visto bueno.
- **Qué hace el dueño:** confirma el commit e inicia sesión con cada usuario cuando se le avise.

```
Sesión 1 del plan docs/ai/planes/publicar-1.4.0.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 2: publicar (Sonnet)
- **Qué se hace:** novedades en simple (incluye los nombres nuevos del menú), número de versión, armado de `dist`, commit y comprobación del sitio.
- **Queda cerrada si:** el sitio responde 1.4.0, se puede entrar con administrador y operario, y recargar una pantalla interna no da error.
- **Qué hace el dueño:** 1) guarda copia de lo que hay hoy en Hostinger; 2) sube el contenido de `dist`, con `.htaccess`; 3) entra y avisa.

```
Sesión 2 del plan docs/ai/planes/publicar-1.4.0.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

## 8. Riesgos y cómo volver atrás
| Riesgo | Cómo se controla |
|---|---|
| Algo falla en el sitio | Volver a subir la copia anterior. La 1.0.9 ya convive hoy con el cambio 018 aplicado |
| Usuarios confundidos con los nombres nuevos | El buscador reconoce los viejos y Actualizaciones los explica |

## 9. Resultado
Sin empezar.
