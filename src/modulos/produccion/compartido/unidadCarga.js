/*
 * Una fórmula puede cargarse en una unidad distinta de la del producto (ej.: se carga en litros y
 * sale en kilos). Lo que se CARGA usa la unidad de carga; lo que SALE, la del producto.
 * `copia` es el símbolo guardado en la orden, el plan o la fórmula; vacío = la del producto.
 */
export const unidadProducto = (item) => item?.units?.symbol ?? "";

export const unidadDeCarga = (copia, item) => copia || unidadProducto(item);

/* Con litros y kilos, el factor es la densidad: cuántos kilos pesa un litro. */
export const esDensidad = (carga, salida) =>
  /^(l|lt|lts|litro|litros)$/i.test(carga) && /^(kg|kgs|kilo|kilos)$/i.test(salida);
