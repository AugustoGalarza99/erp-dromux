---
name: erp-planificar
description: Convertir un pedido del dueño en un plan maestro por sesiones, con modelo, progreso y mensaje para cada una. Usar ante todo pedido nuevo que no sea un cambio chico.
---

Usar Opus. Si la sesión corre con otro modelo, avisarlo y pedir el cambio antes de seguir. En esta sesión NO se cambia el sistema: solo documentos.

1. Leer `docs/ai/ESTADO.md`, `docs/ai/HOJA_DE_RUTA.md`, `docs/ai/DECISIONES.md` y lo del área en `PRODUCTO.md` y `HALLAZGOS.md`. Ver si el pedido ya tiene un plan: continuarlo, no duplicarlo.
2. Repetir el pedido en simple y revisar qué existe hoy en código y base (`supabase/base_nueva/registro/`). Marcar verificado o hipótesis.
3. Si es un cambio chico (una pantalla, sin base, permisos ni dinero), decirlo y proponer hacerlo directo con Sonnet, sin plan.
4. Preguntar solo lo que cambia el resultado, en palabras simples, con recomendación y consecuencia de cada opción. Máximo 4 preguntas por vez.
5. Escribir `docs/ai/planes/<nombre-corto>.md` desde `_PLANTILLA.md` (máximo 150 líneas). Cada sesión: una sola meta, un modelo, resultado visible, prueba, condición de cierre y mensaje listo para pegar. Separar base, pantallas, revisión y publicación.
6. Completar siempre la sección de principios: buenas prácticas, seguridad en Supabase y diseño (`diseno/GUIA_VISUAL.md`). Si toca permisos, dinero, stock o concurrencia, incluir una sesión de revisión con Opus. Si cambia la estética, la primera sesión muestra una sola pantalla y espera el visto bueno.
7. Sumar el plan a `HOJA_DE_RUTA.md` y el próximo paso a `ESTADO.md`. Estado: «esperando visto bueno».
8. Explicar al dueño, en este orden: qué va a cambiar, por qué en ese orden, qué decide él, riesgos y cómo empezar la sesión 1 (modelo y mensaje).

Al recibir el visto bueno: guardar las decisiones en el plan (y en `DECISIONES.md` si son duraderas) y marcarlo «aprobado». No empezar la sesión 1 en esta conversación salvo pedido expreso.
