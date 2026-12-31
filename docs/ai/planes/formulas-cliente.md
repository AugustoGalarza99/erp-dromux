# Plan maestro: cargar las fórmulas del cliente y mejorar la hoja de producción

- **Estado:** aprobado el 22/12/2026. Sesión 1 cerrada. Sesión 2 cerrada. Sesión 3 cerrada. Sesión 4 cerrada. Sesión 5 cerrada el 30/12: cargado en «Colorear»; 7 fórmulas esperan respuesta del dueño del negocio.
- **Pedido del dueño (22/12/2026):** pasar al sistema las fórmulas del Excel de producción, con sus materiales, procesos e instrucciones; todo en base 100 litros, cuidando los kilos que salen. Sumar al PDF Stormer y temperatura ambiente, con un check para elegir si aplican. Los envases del Excel no se tienen en cuenta.
- **Versión prevista:** la siguiente a 1.4.0.

## 1. En simple
Hoy, al fabricar 100 litros de un producto con densidad 1,24, el sistema dice «100 L → 124 L». Va a decir «cargás 100 L → salen 124 kg», como el Excel, y al stock entran 124 kg. La hoja de producción va a traer los controles que cada empresa elija, con un renglón para anotar el valor. Habrá una pantalla para importar fórmulas desde Excel, que sirve para cualquier empresa, y con ella se cargan las 112 del cliente.

## 2. Cómo está hoy
- [V] El Excel trae 117 fórmulas en 112 hojas útiles. 112 cierran en 100 %: 94 con dos procesos y 18 con uno; 85 tienen instrucciones o notas. Usan 56 materiales, después de unir nombres repetidos (81 formas de escribirlos).
- [V] En el Excel, cantidad = porcentaje × kilos totales (litros × densidad), también donde dice «LTS».
- [V] El sistema ya guarda procesos con instrucciones, base y factor (cambio 016). Una fórmula de un solo proceso con instrucciones se guarda como «1 proceso».
- [V] Cada producto tiene una sola unidad: litros a cargar y kilos que salen se muestran iguales. Afecta fórmula, orden, etapas, plan y PDF (`productionJobPdf.js:92`). La cuenta es correcta; falla el nombre de la unidad.
- [V] No se puede guardar una fórmula si un material no tiene costo (`private.production_unit_cost`).
- [V] El formato del PDF admite 12 títulos de observación, sin unidad, referencia ni check.
- [V] No existe importar fórmulas ni stock inicial. Importar ítems sí.
- [V] La empresa «Colorear» existe y está vacía: sin unidades, depósitos ni ítems.

## 3. Alcance
- **Entra:** unidad de carga, controles del PDF, importar fórmulas, carga de materiales, semielaborados, fórmulas y stock inicial de materiales.
- **No entra:** envasado en litros de un stock en kilos (plan propio, antes de envasar en Colorear); historial de mediciones Stormer; las 5 fórmulas apartadas.

## 4. Decisiones del dueño
| # | Pregunta en simple | Qué recomiendo y por qué | Respuesta |
|---|---|---|---|
| 1 | ¿Stock del semielaborado en kilos o litros? | Kilos, como el Excel | **Kilos** (22/12) |
| 2 | ¿Cómo se miden aguarrás, resinas, emulsiones y tintas? | — | **Todo en balanza**: kg; solo el agua en litros (22/12) |
| 3 | ¿Costos y stock? | Planilla para completar | **Planilla** (22/12). Costos tomados de su lista de diciembre: 53 de 56 |
| 4 | ¿Las 5 fórmulas dudosas? | Apartarlas hasta revisarlas | **Cargar 112, apartar 5** (22/12) |
| 5 | ¿En qué empresa se carga? | Ensayo en «Empresa de prueba» y después «Colorear» | **Sí** (22/12) |
| 6 | ¿El check de controles es por empresa o por producto? | Por empresa: las 117 fórmulas del Excel llevan Stormer | **Por empresa** (22/12) |
| 7 | Hoja «Pendientes» de la planilla: 3 costos, stock, precios y uniones de nombres | Responder antes de la sesión 5 | **Lo revisa el dueño del negocio** en `revision-para-el-dueno.xlsx`. Sin respuesta: costo 0 en los 3, stock 0 y materiales separados (22/12) |
| 8 | ¿Hay semielaborados ya fabricados para cargar? | Empezar en 0 y sumarlos después con un conteo | **En 0** (22/12) |

## 5. Principios aplicados a este plan
- **Buenas prácticas:** se reutilizan `produccion_guardar_formula_procesos`, la importación de ítems y su lector de Excel. Sin unidad de carga, todo sigue igual. Cálculos en funciones puras con pruebas.
- **Seguridad en Supabase:** la importación usa los permisos de crear ítems y editar fórmulas, revisados en el servidor, y la empresa activa. El operario recibe cantidades, nunca costos. Reintentar no duplica. Las recetas del cliente no van a Git: viven en `docs/ai/referencias/formulas-cliente/` (ignorada).
- **Diseño:** `GUIA_VISUAL.md`; vista previa con resumen arriba, errores primero, búsqueda y páginas (112 fórmulas, 1.757 renglones); estados vacío, cargando y error.
- **Multirrubro:** en el código no aparece «Stormer». Cada empresa define sus controles (nombre, unidad, referencia y check «Aparece en el PDF»). En Colorear se cargan «Viscosidad Stormer» (UK) y «Temperatura ambiente» (°C); otra empresa pondrá humedad, dureza o ninguno.

## 6. Sesiones y progreso
| # | Sesión | Modelo | Resultado que se puede ver | Depende de | Estado |
|---|---|---|---|---|---|
| 1 | Base: unidad de carga y controles | Opus | Cambio 019 listo y probado en local | — | Cerrada (22/12) |
| 2 | Pantallas y PDF | Sonnet | «100 L → 124 kg» y PDF con controles | 1 y 019 aplicado | Cerrada (22/12) |
| 3 | Importar fórmulas desde Excel | Sonnet | Pantalla con vista previa y errores por fila | 2 | Cerrada (22/12) |
| 4 | Revisión crítica y ensayo | Opus | 6 fórmulas cargadas en «Empresa de prueba», iguales al Excel | 3 | Cerrada (22/12) |
| 5 | Carga en Colorear | Sonnet | 56 materiales, 112 fórmulas y stock inicial | 4 | Cerrada (30/12) |

La publicación va aparte. El sitio (1.0.9) usa la misma base: el cambio 019 tiene que convivir con él.

## 7. Detalle y mensaje de cada sesión
### Sesión 1: base (Opus)
- **Qué se hace:** cambio 019 con deshacer y comprobaciones. a) Unidad de carga opcional en la fórmula (vacía = la del producto), copiada en cada orden para que un cambio posterior no altere órdenes viejas. b) Controles del documento (nombre, unidad, referencia, activo), copiados también en la orden.
- **Archivos o tablas:** `produccion_formulas`, `produccion_ordenes`, `produccion_documentos_config`, `private.prepare_production_document`, funciones que listan ítems, órdenes y etapas.
- **Cómo se prueba:** `npm run base:probar`: 100 L × 1,24 = 124 kg; una orden madre que pide 62 kg genera 50 L; costo por kg; empresa sin unidad de carga; operario sin costos; otra empresa sin acceso; llamadas de la versión 1.0.9.
- **Queda cerrada si:** pasan las pruebas, aplicar y deshacer dejan la base igual y el dueño aplicó el 019 con sus comprobaciones.
- **Qué hace el dueño:** pega el SQL en el SQL Editor siguiendo los pasos que se le den.

```
Sesión 1 del plan docs/ai/planes/formulas-cliente.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 2: pantallas y PDF (Sonnet)
- **Datos que ya entrega el 019:** `load_unit` (símbolo; vacío = unidad del producto) en `list_production_items`, `list_production_jobs`, `list_production_plans` y `produccion_previsualizar_etapas`; `unidad_carga` en `produccion_disponibilidad_por_etapas`; `produccion_formulas.unidad_carga_id`; controles en `produccion_documentos_config.controles` y, por orden, en `document_snapshot.controles`. Guardar con `produccion_guardar_formula_con_carga` y `produccion_guardar_controles_documento`.
- **Qué se hace:** fórmula con «Se carga en» y «Sale en»; ayuda que explica densidad como kilos por litro cuando las unidades son esas; mismas unidades en orden, etapas, plan, disponibilidad y cierre. En Ajustes › Formato de producción, lista de controles con check. En el PDF: «Cantidad a cargar 100 L», «Factor 1,24», «Salida esperada 124 kg», instrucciones por proceso y tabla de controles (referencia y espacio para anotar).
- **Multirrubro:** «Se carga en» es opcional, empieza vacío y se elige de las unidades de la empresa. Litros y kilos solo aparecen si la fórmula los usa; probar también una fórmula sin unidad de carga y otra con unidades distintas.
- **Cómo se prueba:** PDF con y sin controles, con uno y dos procesos, y con 200 componentes; producto por unidad sin cambios; 375, 1024 y 1920 px; administrador y operario.
- **Queda cerrada si:** ningún lugar muestra litros donde son kilos y el dueño aprobó el PDF.
- **Qué hace el dueño:** compara el PDF de una fórmula con la hoja impresa de hoy.

```
Sesión 2 del plan docs/ai/planes/formulas-cliente.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 3: importar fórmulas (Sonnet)
- **Qué se hace:** en Fórmulas, «Importar desde Excel»: plantilla (un renglón por material, con producto, base, unidad de carga, factor, proceso, instrucciones, material y cantidad), vista previa, errores por fila, aviso de fórmulas que ya existen (saltear o reemplazar) y avance con resultado por fórmula.
- **Cómo se prueba:** material inexistente, repetido en un proceso o sin costo; coma y punto decimal; corte a la mitad y reintento sin duplicar ni subir la versión de las iguales; 200 componentes; ejemplos de varios rubros.
- **Queda cerrada si:** esas pruebas pasan en «Empresa de prueba» con datos inventados.
- **Qué hace el dueño:** inicia sesión cuando se le avise.

```
Sesión 3 del plan docs/ai/planes/formulas-cliente.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 4: revisión y ensayo (Opus)
- **Qué se hace:** revisar permisos, empresa, reintentos y unidades de las sesiones 1 a 3. Pasar la hoja «Detalle» de la planilla a la plantilla y ensayar 6 fórmulas en «Empresa de prueba», con código de ensayo: Latex Basic, Esmalte Blanco, Enduido, Ladricol, un Entonador y un ColorFrent. Orden de 100 L de punta a punta en una.
- **Queda cerrada si:** cada cantidad coincide con el Excel llevado a 100 L (tolerancia 0,01 %), el stock sube en kilos y no quedan fallas graves.
- **Qué hace el dueño:** revisa las 6 con quien maneja producción.

```
Sesión 4 del plan docs/ai/planes/formulas-cliente.md. Usá la skill erp-sesion.
Hacé solo esa sesión. Explicame con contexto y paso a paso, sin palabras técnicas.
Al terminar decime si quedó cerrada, qué tengo que probar yo y cuál sigue.
```

### Sesión 5: carga en Colorear (Sonnet)
- **Qué se hace:** pasar a la planilla las respuestas de `revision-para-el-dueno.xlsx` y mostrar qué queda en 0 antes de cargar. Al terminar, actualizar ese archivo con lo cargado, lo cargado en 0, lo no cargado y los errores reales. Orden: unidades y depósito → 56 materiales con costo → 112 semielaborados en kg → fórmulas (siempre con nombre de proceso, para conservar el orden de carga) → controles del PDF → stock inicial de los materiales que lo tengan, con la nota «Stock inicial».
- **Cómo se prueba:** contar y comparar las 112 fórmulas y los saldos contra la planilla, con consultas de solo lectura.
- **Queda cerrada si:** la comparación da cero diferencias y el dueño revisó 5 al azar.
- **Qué hace el dueño:** inicia sesión con la cuenta administradora de Colorear, confirma el resumen antes de guardar y revisa.

```
Sesión 5 del plan docs/ai/planes/formulas-cliente.md. Usá la skill erp-sesion.
Ya reemplacé docs/ai/referencias/formulas-cliente/revision-para-el-dueno.xlsx por el que completó el dueño del negocio.
Primero leé sus respuestas y mostrame, sin guardar nada: qué contestó, qué cambia por eso, qué quedó sin responder y con qué valor se cargaría.
Comprobá también que el sitio ya tenga la versión 1.4.0; si no la tiene, avisame antes de cargar.
Cuando yo confirme el resumen, cargá todo en la empresa Colorear y compará las fórmulas con el Excel una por una.
Hacé solo esa sesión. Explicame paso a paso, sin palabras técnicas, y al terminar decime si quedó cerrada y qué tengo que probar yo.
```

## 8. Riesgos y cómo volver atrás
| Riesgo | Cómo se controla |
|---|---|
| Densidad poco creíble: 14 productos con dos tercios o más de agua figuran con 1,2 o 1,24 | Se carga lo del Excel; pesar 1 litro real y corregir el factor. Marcados en la planilla |
| Dos nombres para un mismo material, o al revés | Hoja «Pendientes» antes de cargar. Las recetas de costos usan la misma tinta en productos al agua y al solvente |
| Costos en pesos que envejecen con el dólar (lista a $ 1.620) | La planilla guarda también el precio en USD; la sesión 4 verifica si conviene cargarlo así |
| Datos reales sin respaldo automático | El Excel y la planilla permiten rehacer la carga. No operar producción real hasta cumplir `LANZAMIENTO.md` |
| Carga equivocada | Lo que no tenga historial se elimina; lo demás se archiva. El 019 tiene deshacer |

## 9. Resultado
- **22/12, preparación.** Excel leído y controlado; planilla en `docs/ai/referencias/formulas-cliente/planilla-para-completar.xlsx` (hojas Pendientes, Materiales, Fórmulas a 100 L, Detalle y Apartadas). Las 112 suman los kilos esperados. No se cambió la aplicación, la base ni ningún dato.
- **22/12, sesión 1 (cerrada).** Cambio 019 con deshacer y 9 controles. Además de lo previsto, el plan de fabricación también guarda su unidad de carga y el aviso de vencimiento la muestra. Las funciones de la 1.0.9 conservan sus parámetros y no borran lo nuevo.
  - Probado en local: `carga.mjs` 100/100 (100 L → 124 kg al stock, 62 kg → 50 L, costo por kg, operario sin costos, otra empresa, llamadas de la 1.0.9, deshacer con huellas iguales) y el resto de `base:probar` sin fallas. Antes de aplicar, la base real coincide con el proyecto en 6 de 6 categorías comparadas (no se compararon permisos).
  - Aplicado por el dueño: 9 de 9 controles correctos y 9 de 9 huellas iguales entre la base real y el proyecto. Sin probar: la 1.0.9 real contra la base cambiada y dos usuarios a la vez.
  - No cargar unidades de carga antes de publicar la versión nueva: la 1.0.9 las mostraría en kilos.
- **22/12, costos.** Hoja «Listas», columna «Costo x kg o Litro». Los nombres se cruzaron con las recetas del mismo Excel. Costo por kilo comparado en 22 productos: 15 difieren menos de 5 %; el mayor desvío es Enduido (21 %), porque la receta de costos es otra.
- **22/12, sesión 2 (cerrada: el dueño aprobó la hoja en PDF).** Fórmula con «Se carga en» y «Sale en» (si difieren, el factor es obligatorio). Orden, etapas, plan, disponibilidad y PDF muestran la carga en su unidad y la salida en la del producto. Ajustes › Documentos: hasta 12 controles con check «Aparece en el PDF».
  - Probado: compilación, `base:frontend` sin errores, 8 casos de órdenes; PDF con datos inventados (con y sin controles, dos procesos, producto por unidad, 200 componentes = 7 hojas, sin revisar su aspecto); en el navegador, Ajustes (375 px) y Fórmulas y alta de orden con datos simulados y 220 componentes (375, 1024, 1440 px).
  - Sin probar: guardar contra la base real, operario, 1920 px, detalle de orden, plan y disponibilidad en el navegador, etapas en el PDF.
  - Ejemplo de la hoja: `referencias/formulas-cliente/ejemplo-hoja-de-produccion.pdf` (fuera de Git).
- **22/12, sesión 3 (cerrada).** Fórmulas › «Importar desde Excel»: plantilla `public/plantillas/importacion-formulas.xlsx`, vista previa con errores por fila, saltear o reemplazar las que existen, avance, «Detener» y resultado por fórmula. Se guarda con `produccion_guardar_formula_con_carga` (una transacción por fórmula); sin cambios en la base. Las fórmulas con errores quedan afuera y las demás se guardan.
  - Reglas: productos y materiales por código o nombre, ya cargados en Stock; «1.500» escrito como texto se rechaza por ambiguo; sin «factor» se respeta el del producto.
  - Probado: `importar.mjs` 14/14 (dentro de `base:probar`), compilación, `base:frontend` sin errores y en el navegador con datos inventados y base simulada: 112 fórmulas, una de 200 componentes, detener y reintentar (107 guardadas, sin repetir), rechazo del servidor, plantilla descargada, 375 y 1440 px.
  - Probado guardando en «Empresa de prueba» (autorizado por el dueño) y leído de la base: 12 fórmulas correctas y 1 rechazada (material inexistente, repetido y sin costo); detenida en 3 y reintentada sin duplicar ni subir versión; tercera subida = 12 iguales; reemplazo de una = versión 2; coma y punto decimal; semielaborado guardado antes que quien lo usa; 200 componentes; carga en L con factor 1,2.
  - Sin probar: operario, 768 y 1024 px, corte real de internet.
  - Quedan en «Empresa de prueba» 16 fichas `ENS-*` («Ensayo importación…») y 12 fórmulas.
- **22/12, sesión 4 (cerrada).** Revisión propia y segunda revisión crítica. Cambio 020 aplicado por el dueño: 5 de 5 controles y 9 de 9 huellas iguales: `cambios/020_produccion_revision_de_formulas.sql`, con deshacer y 5 controles.
  - Fallas encontradas y corregidas: a) una orden que daba más de seis decimales se rechazaba (por ejemplo 270 L en 23 de las 112 fórmulas); ahora redondea. b) El costo previsto del plan y la fabricación directa no usaban la densidad. c) El servidor aceptaba cargar en L y sacar kg sin factor. d) Importar podía pisar un cambio hecho por otra persona durante la revisión; ahora lo rechaza. e) Con más de mil fórmulas la lista podía venir cortada. f) Reimportar sin escribir la unidad la borraba; ahora respeta la guardada. La vista previa muestra «Carga 100 L · Factor 1,24 · Salen 124 kg».
  - Probado: las 112 fórmulas de la planilla contra el Excel original, 0 diferencias (110 con control automático y 2 a mano). En la base local: las 112 guardadas sin errores y 336 órdenes (100, 270 y 17 L) sin rechazos. `revision.mjs` 29/29, `importar.mjs` 15/15 y las demás pruebas sin fallas; compilación correcta. La prueba `flujo.mjs` fallaba después de las 21 h por usar la hora de Greenwich: corregida.
  - En «Empresa de prueba»: 40 fichas de ensayo `EF-*` (34 materiales y 6 semielaborados). Las 6 fórmulas guardadas con el importador y leídas de la base: iguales al Excel en materiales, cantidades, unidades, orden e instrucciones (83 renglones, 0 diferencias). Reemplazo probado en 2. Archivos en `referencias/formulas-cliente/ensayo/` (fuera de Git).
  - Órdenes de punta a punta con el Esmalte Blanco: OF 24, 100 L → 99 kg al stock, consumo igual a la fórmula y costo $ 383.919,93 igual al calculado; OF 25, 17,3 L (antes se rechazaba) → 17,127 kg, consumo exacto.
  - Falla encontrada en el ensayo y corregida: después de entregar materiales, «Terminar» quedaba girando hasta recargar la página. Probado en la orden; el mismo arreglo en remitos de stock y de venta, sin probar.
  - **Para la sesión 5:** poner siempre el nombre del proceso en el archivo, también en las 18 fórmulas de un solo proceso («Dispersión»); sin él no se guarda el orden de carga. En la columna «material» usar el código.
  - Pendiente del dueño: revisar las 6 con quien maneja producción, antes de la sesión 5.
  - Sin probar: dos personas importando a la vez en la base real y operario en la pantalla.
  - La pantalla de importar necesita el 020, ya aplicado.
- **30/12, sesión 5 (cerrada).** El dueño aprobó las recomendaciones: «cargar lo que esté correcto y anotar el resto».
  - Cargado en «Colorear» con las pantallas del sistema (copia local contra la base real): unidades kg y L, depósito central, 52 materiales, 109 semielaborados en kg, 109 fórmulas y los controles «Viscosidad Stormer» y «Temperatura ambiente». Stock en 0 (sin movimientos).
  - Comparado: 109 de 109 iguales a la planilla (productos, procesos, instrucciones, materiales, orden, cantidades, base, unidad de carga y factor; 1.711 renglones) con una huella calculada aparte y leída de la base. Planilla contra Excel original: sesión 4. Césped se pasó a mano desde el original.
  - Aplicado: uniones de 3 materiales (quedó «Carbonato Alpha 40 #325»); fuera Cera hidrogel y Depol; agua, aguarrás y thinner en litros con el mismo número de la hoja; Marmolina $ 197,15, matizante $ 18.144, Nonilfenol al 20 % $ 2.106; pigmento verde G-136M sin precio.
  - Sin cargar (7): 4 sellagrietas con agua, Microgoma y 2 Color Vial. Detalle y dudas de lo cargado en `referencias/formulas-cliente/no-cargadas-para-el-dueno.xlsx` (fuera de Git; no se tocó el archivo de respuestas). Archivos usados en `referencias/formulas-cliente/carga/`.
  - **Cerrada:** el dueño revisó 5 fórmulas y coinciden.
  - Pedido agregado por el dueño, hecho el 30/12: tipo «Dólar Venta Banco Nación» a $ 1.655, 12 proveedores y 50 precios en dólares (48 materiales con proveedor principal; Marcos como alternativo en las emulsiones 224 y 235). Dowanol y Marmolina 120: precio en dólares en su ficha, sin proveedor. Sin vincular: Agua y pigmento verde G-136M (sin precio). Leído de la base: los 48 costos = USD × 1.655; proveedor y precio iguales a la planilla, salvo 2 decimales (mayor diferencia: Cal hidratada, +3,4 %). El costo queda cerca de 2 % arriba de la lista de costos, que usa dólar 1.620.
  - El sitio publica 1.0.9.1 (22/12), no 1.4.0; su código trae «Se carga en» y el importador (mirado en los archivos, sin probar en pantalla).
  - Sin probar: hoja en PDF y órdenes en «Colorear», operario, el sitio publicado.
