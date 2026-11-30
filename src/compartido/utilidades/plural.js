/*
 * Textos con cantidad: «1 etapa», «2 etapas».
 * `n` puede llegar como texto desde la base ("1").
 */
export const segunCantidad = (n, uno, varios) => (Number(n) === 1 ? uno : varios);

export const contar = (n, uno, varios) => `${n} ${segunCantidad(n, uno, varios)}`;
