# Finanzas: cargar las respuestas del cliente

Se usa **antes de la sesión 1**, con **Opus**.

1. Mandale al cliente los dos archivos de `docs/ai/planes/finanzas/para-el-cliente/`: el PDF para que lea y el Excel para que responda.
2. Cuando lo devuelva, guardalo en `docs/ai/referencias/` como `respuestas-finanzas.xlsx`. Esa carpeta no se sube a GitHub, porque va a tener datos reales de su empresa.
3. Respondé vos las 5 decisiones de `plan.md`, sección 4. Podés escribirlas en el mensaje, donde dice «Mis decisiones».
4. Abrí una conversación nueva, elegí Opus, pegá el mensaje y arrastrá el archivo.
5. Deberías recibir un resumen de cambios y, si algo quedó sin responder, una lista corta. Si dice que empezó a programar, frenalo: en este paso solo se corrige el plan.

```
Te subo las respuestas del cliente sobre Finanzas (respuestas-finanzas.xlsx, en docs/ai/referencias/).
Usá la skill erp-planificar para corregir el plan que ya existe: docs/ai/planes/finanzas/plan.md
y sesiones.md. No crees otro plan ni cambies el sistema.
Mis decisiones (sección 4 del plan): 1: ... 2: ... 3: ... 4: ... 5: ...
Correcciones mías: ...
1. Leé las respuestas, la hoja «Quiero agregar» y la de saldos de arranque.
2. Decime qué cambia, qué se agrega y qué se contradice, en palabras simples.
3. Si falta algo imprescindible, preguntame hasta 4 cosas, con tu recomendación.
4. Corregí el plan, las sesiones y el PDF del cliente. No copies datos privados de su empresa en ellos.
5. Con mi visto bueno, marcalo aprobado y decime cómo empezar la sesión 1.
```

**Si el cliente responde por mensaje o audio:** pegá sus palabras debajo del mensaje, con el número de cada pregunta.

**Nota para Claude:** el PDF sale de `para-el-cliente/finanzas.html` con `../estilo-pdf.css`. Se regenera con Edge: `msedge --headless --no-pdf-header-footer --print-to-pdf="Finanzas - Qué vamos a desarrollar.pdf"`.
