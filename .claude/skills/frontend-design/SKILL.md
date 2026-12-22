---
name: frontend-design
description: Dirección estética y acabado visual de la interfaz de Dromux (tipografía, color, composición, movimiento y rendimiento). Usar en cualquier decisión visual.
---

Alcance: $ARGUMENTS. Complementa a `erp-diseno` (flujos, accesibilidad y pruebas). Si chocan, mandan `CLAUDE.md` y la legibilidad.

## Norma vigente
Leer `docs/ai/diseno/GUIA_VISUAL.md` antes de cualquier decisión visual; el CSS vigente está en `src/compartido/estilos/` y `src/compartido/componentes/` (piezas visibles en `/piezas`); `docs/ai/diseno/muestra.html` queda como referencia aprobada. Lo que sigue la complementa; si chocan, manda la guía. No inventar otra estética por pantalla.

## Preferencias del propietario (30/11/2026; mandan sobre el resto)
- Prefiere el diseño actual. Rechazó una propuesta «muy cuadrada, de letras rectas, medio antigua y de colores oscuros».
- Mantener esquinas redondeadas, letras suaves, fondos claros y acentos amables. Evitar paneles oscuros, cuadrículas y tipografías anchas o rígidas.
- 22/12/2026: pidió un estilo elegante y premium, con vidrio, color y animaciones, sin perder función ni claridad, y nombres que el cliente entienda.
- 22/12/2026: el menú lateral nuevo le encantó. Es el acabado de referencia: receta en `erp-diseno`, «Estilo de referencia».
- Cualquier cambio visual se muestra primero en una sola pantalla y se aplica al resto solo con su visto bueno.

## Dirección
- Estética audaz y específica del producto: un ERP de fábrica, no una plantilla genérica de IA. Decidir una idea rectora y aplicarla en todas las pantallas.
- Evitar: degradados violetas, tarjetas todas iguales, sombras difusas por todos lados, bordes muy redondeados sin criterio, iconos decorativos sin función.

## Tipografía
- Par con carácter: una familia para títulos y cifras, otra para texto. Nada de Inter, Roboto o Arial como elección.
- Alojar las fuentes en el proyecto (sin pedidos a terceros), solo los pesos usados, `font-display: swap`.
- Cifras tabulares en tablas, cantidades e importes. Texto de trabajo de 13 px como mínimo.

## Color
- Fondo blanco o neutro muy claro. Paleta corta y cohesiva; acentos medidos por módulo (D-005), definidos como variables.
- Contraste WCAG AA. El estado nunca depende solo del color.

## Composición
- Jerarquía fuerte: un título, una acción principal. Espacio generoso entre bloques y filas compactas en listas largas (200+ filas).
- Móvil: sin desborde horizontal de la página; tablas en tarjetas o con desplazamiento propio.

## Movimiento
- Pocas animaciones de alto impacto (entrada de pantalla, apertura de panel). Nada que demore una tarea repetida.
- 140–320 ms según la tabla de la guía, solo `transform` y `opacity`. Respetar `prefers-reduced-motion`.

## Acabado
- Estados hover, foco visible, activo, deshabilitado, cargando, vacío y error en todo control.
- Bordes, sombras y texturas con un sistema (niveles), no sueltos.

## Rendimiento (requisito, no extra)
- Medir antes y después con `npx vite build --outDir <carpeta temporal>`; no pisar `dist/` si hay una versión pendiente de publicar.
- Cargar pantallas y librerías pesadas solo cuando se usan. No sumar dependencias sin uso concreto.
- Un solo lugar para los valores de diseño; reducir CSS duplicado en vez de agregar capas.

## Reglas del proyecto
- Español, multirrubro (sin términos de un solo rubro), operario sin costos.
- Separar cambios visuales de la lógica de negocio.
