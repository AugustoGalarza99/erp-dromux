/* Estadísticas de ventas: los agrupamientos que se ven en pantalla y van al Excel. Sin React. */
import { descargarExcel } from '../../compartido/utilidades/excel';

export const SITUACIONES = {
  facturado: 'Facturado',
  facturado_en_parte: 'Facturado en parte',
  por_facturar: 'Por facturar',
  presupuesto: 'Presupuesto',
  sin_marca: 'Sin marca',
};

export const GRUPOS = [
  { valor: 'por_cliente', nombre: 'Clientes', uno: 'Cliente' },
  { valor: 'por_vendedor', nombre: 'Vendedores', uno: 'Vendedor' },
  { valor: 'por_producto', nombre: 'Productos', uno: 'Producto' },
  { valor: 'por_lista', nombre: 'Listas', uno: 'Lista de precios' },
  { valor: 'por_marca', nombre: 'Facturación', uno: 'Situación' },
];

export const filasDe = (datos, grupo) => (grupo === 'por_marca'
  ? datos.por_marca.map((fila) => ({ ...fila, nombre: SITUACIONES[fila.clave] ?? fila.clave }))
  : datos[grupo] ?? []);

/* Cuánto cambió contra el período anterior, en porcentaje. Sin base para comparar: null. */
export const cambio = (ahora, antes) => (Number(antes) > 0 ? ((Number(ahora) - Number(antes)) / Number(antes)) * 100 : null);

const dinero = (titulo) => ({ titulo, tipo: 'dinero', ancho: 18 });

export function hojasVentas(datos) {
  return GRUPOS.filter((g) => g.valor !== 'por_marca' || datos.usa_marca).map((grupo) => {
    const producto = grupo.valor === 'por_producto';
    const marca = grupo.valor === 'por_marca';
    return {
      nombre: grupo.nombre,
      columnas: [
        ...(producto ? [{ titulo: 'Código', ancho: 14 }] : []),
        { titulo: grupo.uno, ancho: 40 },
        ...(producto
          ? [{ titulo: 'Cantidad', tipo: 'cantidad', ancho: 14 }, { titulo: 'Unidad', ancho: 10 }]
          : [{ titulo: 'Ventas', tipo: 'numero', ancho: 10 }]),
        dinero('Vendido sin IVA'),
        ...(marca ? [] : [dinero('Período anterior')]),
      ],
      filas: filasDe(datos, grupo.valor).map((fila) => [
        ...(producto ? [fila.codigo] : []),
        fila.nombre,
        ...(producto ? [fila.cantidad, fila.unidad] : [fila.ventas]),
        fila.neto,
        ...(marca ? [] : [fila.antes]),
      ]),
    };
  });
}

export const descargarVentas = (datos, desde, hasta) =>
  descargarExcel(`ventas_${desde}_${hasta}.xlsx`, hojasVentas(datos));
