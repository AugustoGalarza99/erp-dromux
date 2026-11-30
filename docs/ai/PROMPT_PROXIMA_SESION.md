/erp-retomar Objetivo: baja completa de empresa y ordenamiento del sistema. Explicame todo en lenguaje simple (tengo pocos conocimientos de programación).
Leé docs/ai/ESTADO.md, docs/ai/LANZAMIENTO.md, docs/ai/PLAN_REORGANIZACION.md y supabase/base_nueva/registro/BITACORA.md.
Situación al 29/11: la versión 1.0.5 está publicada en erp.dromux.com sobre la base nueva, con datos de prueba. El proyecto usa solo la base nueva (`npm run dev` y `npm run build`). Soporte, administrador y operario ya se probaron. Comprobá primero `git status` y el último commit.

Trabajo en este orden, de a una etapa:
1. Baja completa de empresa: borra todo lo asociado a esa empresa, sin tocar las demás. Partí del diseño anotado en PLAN_REORGANIZACION.md; probala en local y recordame hacer respaldo antes de usarla en la base real.
2. Ordenamiento, por etapas y sin dejar nombres a medias: nombres en español (carpetas, código y base), importaciones de Excel con plantilla y vista previa, y botones de eliminar (o archivar si hay historial).
3. Protecciones: cabeceras de seguridad en public/.htaccess (el sitio todavía no las envía) y guiarme para activar la verificación en dos pasos en Supabase, Hostinger y GitHub.
4. Revisión de seguridad e integridad de ventas, compras y finanzas (incluye archivos adjuntos, disparadores y vistas). Empezá por la venta anulada que aparece con pérdida en Rentabilidad y probá los roles vendedor y compras.
Cuando terminemos todo esto, seguimos con nuevas implementaciones. La web, Instagram y el posicionamiento quedan para el futuro.

Reglas: usá Opus para analizar y planificar y Sonnet para ejecutar; mostrame el plan de cada etapa y esperá mi visto bueno antes de ejecutarlo. Los SQL los aplico yo y quedan registrados en supabase/base_nueva/cambios y registro. Pedime confirmación antes de commit o publicar. Cada versión usa un solo número en el commit, public/meta.json y public/updates.json (la próxima es 1.0.6). Voy a pasar Supabase a Pro cuando el sistema esté listo; hasta entonces no se cargan datos reales. Avisame cuándo tengo que iniciar sesión y con qué usuario; si necesitás permisos extra pedímelos; no pases ni pidas contraseñas.
