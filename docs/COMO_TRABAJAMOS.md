# Cómo trabajamos

Guía para el dueño del sistema. No hace falta saber programar. Si algo de acá no se entiende, el error es de la guía: pedile a Claude que lo corrija.

## La idea en una imagen
```
Pedido  →  Plan maestro  →  Tu visto bueno  →  Sesión 1, 2, 3…  →  Probás vos  →  Publicar
 (vos)      (Opus)            (vos)             (una por vez)       (vos)          (vos)
```
Cada pedido grande se parte en **sesiones** chicas. Cada sesión es una conversación nueva, con una sola tarea y un modelo. Así Claude no se mezcla, gasta menos y siempre sabés en qué punto estás.

## Paso a paso para un pedido nuevo

### Paso 1. Pedir el plan
1. En Claude, abrí una **sesión nueva** en la carpeta `C:\Augusto\erp-dromux`.
2. Elegí el modelo **Opus** en el selector de modelo.
3. Pegá este mensaje, con tu pedido escrito con tus palabras:

```
Pedido nuevo: [contá qué querés, quién lo va a usar y qué problema resuelve.
Si tenés un ejemplo, una foto o una planilla, adjuntala].

Usá la skill erp-planificar. Todavía no cambies el sistema: primero revisá qué
existe hoy, haceme las preguntas que falten y armame el plan maestro con sus
sesiones, el modelo de cada una y el mensaje para pegar en cada sesión.
Sumalo a la hoja de ruta. Explicame todo con contexto y paso a paso, sin
palabras técnicas: soy el dueño, no programador.
```

### Paso 2. Revisar y aprobar
Claude te va a mostrar qué entendió, qué va a cambiar, qué no y qué decisiones son tuyas. Preguntá lo que no se entienda. Cuando estés conforme, escribí:
```
Acepto el plan. Mis decisiones: [tus respuestas]. Guardalo como aprobado.
```
Hasta ese momento no se toca nada del sistema.

### Paso 3. Hacer las sesiones, de a una
1. Abrí una **sesión nueva**.
2. Elegí el modelo que dice el plan para esa sesión.
3. Pegá el mensaje de esa sesión. Está en el plan, en `docs/ai/planes/`. Todos se parecen a este:

```
Sesión [N] del plan docs/ai/planes/[nombre].md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```
4. Esperá a leer **«Sesión N cerrada»**. Si dice «abierta», seguí en esa misma conversación hasta cerrarla.
5. Hacé lo que te pida probar. Después abrí otra sesión nueva para la que sigue.

### Paso 4. Publicar
Al final de cada plan, o de una tanda, hay una sesión de publicación. Claude prepara todo y vos confirmás.

## Otros mensajes útiles

**Algo no funciona** (modelo Sonnet; Opus si es dinero, stock o permisos)
```
Error: en [pantalla], con el usuario [administrador u operario], hice [pasos].
Esperaba [esto] y pasó [esto otro]. Mensaje en pantalla: [copialo].
Buscá la causa y explicámela antes de corregir. Si es chico, corregilo acá y
probalo. Si es grande, usá la skill erp-planificar.
```

**Saber cómo venimos** (modelo Sonnet)
```
Leé docs/ai/ESTADO.md y docs/ai/HOJA_DE_RUTA.md. Decime en simple qué está hecho,
qué falta, qué depende de mí y qué conviene hacer ahora. No cambies nada.
```

**Tengo que cortar antes de terminar** (en la misma conversación)
```
Usá la skill erp-cerrar: guardá el avance y dame el mensaje para seguir mañana.
```

**Un cambio chico** (un texto, un color, un botón): pedilo directo, con modelo Sonnet. No necesita plan.

## Qué modelo elegir
| Modelo | Para qué |
|---|---|
| **Opus** | Pensar: planes, seguridad, permisos, dinero, stock, cambios delicados de la base, auditorías |
| **Sonnet** | Hacer: pantallas, textos, correcciones y sesiones ya planificadas |
| **Haiku** | Solo buscar o resumir. No aprueba seguridad ni dinero |

## Qué hacés vos y qué hace Claude
| Tema | Claude | Vos |
|---|---|---|
| Programar y probar en tu computadora | Lo hace | Mirás el resultado |
| Cambios en la base (Supabase) | Prepara el archivo, el «deshacer» y las comprobaciones | Lo pegás en Supabase siguiendo los pasos |
| Contraseñas | Nunca las pide | Iniciás sesión vos cuando te avise |
| Guardar en GitHub (commit) | Lo propone | Lo confirmás |
| Publicar en el sitio | Prepara la carpeta `dist` | La subís a Hostinger y guardás copia de la anterior |
| Borrar datos | Avisa y espera | Decidís |

## Principios que se cumplen siempre
1. **Buenas prácticas:** cambios chicos, código ordenado por módulo y en español, sin duplicar, y probado antes de decir que está listo.
2. **Seguridad en Supabase:** cada empresa ve solo lo suyo y cada persona solo lo que su rol permite. Se controla en el servidor, no escondiendo botones.
3. **Diseño profesional:** toda pantalla sigue la guía visual, usa las piezas y los colores comunes, y se prueba en celular, tablet y computadora.
4. **Sin humo:** lo que no se probó se dice.

## Dónde está cada cosa
| Archivo | Para qué sirve |
|---|---|
| `docs/COMO_TRABAJAMOS.md` | Esta guía |
| `docs/ai/HOJA_DE_RUTA.md` | Todo lo hecho y lo que falta, en orden |
| `docs/ai/ESTADO.md` | Dónde quedamos hoy y el próximo paso |
| `docs/ai/planes/` | Un plan maestro por pedido, con sus sesiones y mensajes |
| `docs/ai/HALLAZGOS.md` | Problemas conocidos |
| `docs/ai/DECISIONES.md` | Lo que ya decidiste, para no volver a discutirlo |
| `docs/ai/PRODUCTO.md` | Qué tiene que hacer el sistema |
| `docs/ai/LANZAMIENTO.md` | Qué falta antes de usarlo con datos reales |
| `docs/ai/MAPA.md` | Dónde está cada pantalla en el código y en la base |
| `docs/ai/HISTORIAL.md` | Resumen de lo viejo y cómo recuperarlo |
| `docs/ai/diseno/` | Guía visual, muestra y pasos de cada proceso |
| `docs/cliente/` | Manual, presentación y material para el cliente |
| `docs/CAMBIO_DE_PC.md` | Cómo seguir en otra computadora |
