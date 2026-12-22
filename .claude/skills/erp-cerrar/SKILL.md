---
name: erp-cerrar
description: Cerrar o pausar una sesión guardando el avance en el plan, la hoja de ruta y el estado, con el mensaje para la próxima.
---

1. Revisar el diff y los resultados ya obtenidos, sin repetir pruebas válidas.
2. En el plan: estado de la sesión en la tabla y sección «Resultado» (hecho, probado, sin probar). «Cerrada» solo si cumple su condición de cierre; si no, «abierta» y qué falta.
3. En `HOJA_DE_RUTA.md`: progreso del plan. En `ESTADO.md` (máximo 100 líneas): reemplazar, no acumular; dejar dónde quedamos y el próximo paso.
4. `HALLAZGOS.md` y `DECISIONES.md` solo si hubo novedades. Al cerrar el último lote de un plan, resumirlo en dos o tres líneas en `HISTORIAL.md`.
5. No crear archivos de evidencia, avances ni prompts sueltos: todo va en el plan. Sin contraseñas, datos de clientes ni registros extensos.
6. Terminar con este mensaje al dueño, en simple:
   - **Sesión N cerrada** (o abierta, y qué falta).
   - Qué cambió y para qué sirve.
   - Qué tiene que hacer él, paso a paso y numerado.
   - Qué no se probó.
   - Cuál sigue, con qué modelo y el mensaje para pegar.
No crear commits, publicar ni tocar la base real por cerrar.
