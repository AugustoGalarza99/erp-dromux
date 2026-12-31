import { useState } from 'react';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { comparable } from '../clientes/datosCliente';

/* Productos de un pedido: primero lo que falta, con buscador y de a 25. */
export default function LineasPedido({ lineas, conStock, conApartado, conEntregado }) {
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const termino = comparable(texto);
  const conFalta = lineas.filter((l) => Number(l.falta) > 0).length;
  const filas = lineas
    .filter((l) => (filtro !== 'falta' || Number(l.falta) > 0)
      && (!termino || comparable(`${l.item_nombre} ${l.item_codigo}`).includes(termino)))
    .sort((a, b) => Number(b.falta) - Number(a.falta) || a.linea - b.linea);

  const enUnidad = (valor, linea) => cantidad(valor, { unidad: linea.unidad_simbolo });
  const columnas = [
    { clave: 'item_nombre', titulo: 'Producto', render: (l) => (
      <span>{l.item_nombre}<small className="dx-sub">
        {l.item_codigo || 'Sin cargar'}{Number(l.descuento_porcentaje) > 0 ? ` · descuento ${l.descuento_porcentaje} %` : ''}
        {l.fuera_de_lista ? ' · fuera de la lista' : ''}
      </small></span>
    ) },
    { clave: 'cantidad', titulo: 'Cantidad', numero: true, render: (l) => enUnidad(l.cantidad, l) },
    conEntregado && { clave: 'cantidad_entregada', titulo: 'Entregado', numero: true, render: (l) => enUnidad(l.cantidad_entregada, l) },
    conEntregado && { clave: 'cantidad_pendiente', titulo: 'Pendiente', numero: true, render: (l) => enUnidad(l.cantidad_pendiente, l) },
    conApartado && { clave: 'cantidad_reservada', titulo: 'Apartado', numero: true, render: (l) => enUnidad(l.cantidad_reservada, l) },
    conStock && { clave: 'falta', titulo: 'Falta', numero: true, render: (l) => (Number(l.falta) > 0
      ? (
        <span>
          <Insignia estado="atencion">{enUnidad(l.falta, l)}</Insignia>
          {Number(l.en_fabricacion) > 0 && <small className="dx-sub">{enUnidad(l.en_fabricacion, l)} en fabricación</small>}
        </span>
      )
      : '—') },
    { clave: 'precio_unitario', titulo: 'Precio c/u', numero: true, render: (l) => dinero(l.precio_unitario) },
    { clave: 'total_linea', titulo: 'Importe', numero: true, render: (l) => dinero(l.total_linea) },
  ].filter(Boolean);

  return (
    <section className="dx-bloque">
      <h3>Productos ({lineas.length})</h3>
      {(lineas.length > 8 || conFalta > 0) && (
        <Filtros
          texto={texto}
          etiqueta="Buscar producto"
          onBuscar={setTexto}
          opciones={conStock && conFalta > 0
            ? [{ valor: 'todos', nombre: 'Todos' }, { valor: 'falta', nombre: 'Solo lo que falta', cantidad: conFalta }]
            : []}
          valor={filtro}
          onFiltrar={setFiltro}
        />
      )}
      <Tabla
        key={`${filtro}-${termino}`}
        columnas={columnas}
        filas={filas}
        clave="linea"
        porPagina={25}
        vacio={<Vacio titulo="Ningún producto con esa búsqueda" />}
      />
    </section>
  );
}
