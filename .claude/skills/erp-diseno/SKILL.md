---
name: erp-diseno
description: Mejorar UX/UI industrial responsive, accesibilidad y ayuda contextual en un módulo de Dromux.
---

Alcance: $ARGUMENTS. Usar Sonnet y revisar el flujo existente antes de CSS.
0. Leer `docs/ai/diseno/GUIA_VISUAL.md` y cerrar cada pantalla con su control (sección 10). Si el trabajo es una sesión de un plan, seguir su lote en `docs/ai/planes/`. Para órdenes, compras y ventas, leer también `docs/ai/diseno/procesos.md`.
1. Identificar usuario (admin, operario, compras, vendedor), objetivo frecuente y pasos actuales. Reducir doble carga y clics conservando controles de negocio.
2. Reutilizar tokens/componentes; fondo blanco, acentos sobrios existentes, texto oscuro legible, escala tipográfica/espaciado consistente. Botones, inputs, selects, buscadores, tablas, badges y modales con estados hover/focus/disabled/loading/error.
3. Una acción principal clara; acciones destructivas secundarias con confirmación, Sonner y protección contra doble envío. Etiquetas visibles, mensajes españoles accionables y numeración humana; no UUIDs ni infraestructura técnica al cliente.
4. Tabla con búsqueda/filtros próximos al trabajo, paginación y acciones accesibles. En móvil usar tarjetas o scroll dentro de tabla; no esconder editar/eliminar. Sidebar con scroll independiente. Modales con alto máximo, scroll, foco inicial/retorno, Escape, teclado y etiquetas accesibles.
5. Probar a 360, 768, 1024 y 1440 px, iPad apaisado y zoom 200%. Objetivos: sin desborde global, contraste WCAG AA, controles táctiles cómodos, navegación por teclado, estados vacíos/loading/error y nombres largos reales.
6. Ayuda contextual: qué hace, qué necesitás y próximo paso en 2–4 frases. No recargar cada pantalla de tutoriales. Operario/PDF sin costos; comprobar también API.
7. Cambios por módulo, sin !important globales ni duplicar hojas. No instalar librerías de UI para ocultar problemas de layout. Separar cambio visual de lógica crítica para revisar.
Verificar visualmente en navegador si está disponible y guardar evidencia sanitizada. Si no lo está, indicar qué pruebas visuales quedan pendientes; un build no verifica UX.

## Estilo de referencia: el menú lateral (22/12/2026, «me encantó muchísimo»)
Es el acabado que el dueño quiere en lo que se haga desde ahora. Código modelo: `MenuPrincipal.jsx` y `marco.css` (en `src/compartido/componentes/`). Valores siempre de `variables.css`; las reglas generales siguen en la guía.
- **Vidrio con luz del módulo:** en lo que flota, degradado muy leve de `--acento` arriba hacia `--vidrio`. El contenido de trabajo sigue sobre blanco liso.
- **Jerarquía por niveles:** lo principal con ícono y 16 px; lo que depende, debajo, 14 px y sangría, unido por una línea en árbol con codo redondeado. Usarla solo donde hay dependencia real (módulo y pantallas, orden y etapas, categoría y subcategoría), no de adorno.
- **Desplegar en el lugar:** flecha que gira, contenido que se abre en 220 ms y un grupo abierto por vez en navegación. El nombre lleva; la flecha solo despliega.
- **Selección en dos intensidades:** el grupo actual, blanco con sombra 1 y texto en acento; el elemento actual, fondo de acento suave y negrita. Nunca dos elementos con la misma marca fuerte.
- **Versión compacta:** solo íconos y panel flotante con `--vidrio-denso`, sombra 3 y título. Se abre con mouse, foco y dedo; se cierra con Escape (el foco vuelve al ícono) o tocando afuera; no se sale de la ventana. La elección se recuerda.
- **Botón redondo en el borde** para angostar o ensanchar: círculo de 28 px con área táctil de 44.
- **Sin repetir navegación:** en computadora no hay pestañas de módulo; el título dice «Módulo › Pantalla». Hasta 820 px vuelven las pestañas.
- **Todo el ancho:** las pantallas no llevan ancho máximo; se limita solo el texto corrido (68 caracteres). En tablas, mirar a 1920 y 2560 px que las columnas no queden perdidas.
- **Una referencia externa** (Dribbble u otra) se toma por su estilo y comportamiento, nunca copiada: se conservan nuestra estructura, nombres y permisos, y no se agregan partes que el sistema no tiene.
- **Probar sin sesión:** si no hay usuario iniciado, montar la pieza real con un usuario simulado, fuera del repositorio y sin conexión a la base. Aclarar que falta verla con datos reales.
