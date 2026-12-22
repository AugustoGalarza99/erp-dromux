---
name: erp-sesion
description: Ejecutar una sola sesión de un plan de docs/ai/planes, verificarla, marcar el progreso y explicar al dueño qué sigue.
---

1. Leer `docs/ai/ESTADO.md`, el plan indicado (completo) y solo los archivos de esa sesión. Mirar el árbol de Git sin descartar cambios.
2. Antes de empezar comprobar: plan aprobado, sesiones previas cerradas, decisiones respondidas y modelo correcto. Si algo falta, frenar y decirlo en una frase.
3. Contar en simple qué se va a hacer y qué va a notar quien usa el sistema.
4. Hacer SOLO esa sesión. Lo que aparezca fuera de alcance va a `HALLAZGOS.md`.
5. Aplicar los principios de `CLAUDE.md`. Según el alcance usar `erp-feature`, `erp-diseno` y `frontend-design` (pantallas), `erp-auditar` (permisos y seguridad), `erp-optimizar` (consultas) y `erp-validar` (pruebas).
   - Base: archivo numerado con deshacer, comprobaciones y prueba local; revisión crítica con Opus; lo aplica el dueño con pasos numerados.
   - Pantallas: guía visual, piezas comunes, sin estilos sueltos; probar 375, 768, 1024 y 1440 px, 200+ filas, vacío, cargando y error.
6. Verificar y mostrar el resultado: compilar en una carpeta temporal, `npm run base:frontend`, `npm run base:probar` si cambió la base y recorrido en el navegador. No guardar en la base real sin permiso.
7. Cerrar con la skill `erp-cerrar`.
