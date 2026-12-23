const PAGINA = 1000;

/*
 * Trae todas las páginas de una consulta: la base entrega hasta mil filas por vez.
 * `consulta` arma la consulta de nuevo en cada llamada y necesita un orden que no se repita.
 */
export async function todasLasPaginas(consulta) {
  const filas = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await consulta().range(desde, desde + PAGINA - 1);
    if (error) throw error;
    filas.push(...data);
    if (data.length < PAGINA) return filas;
  }
}
