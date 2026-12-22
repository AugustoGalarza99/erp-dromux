import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, ClipboardList, Download, PackageCheck } from 'lucide-react';
import Avance from '../../../compartido/componentes/Avance';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Pasos from '../../../compartido/componentes/Pasos';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, dinero, fecha } from '../../../compartido/utilidades/formato';
import { contar } from '../../../compartido/utilidades/plural';
import { subtractQuantity } from '../../stock/compartido/stockNumber';
import { ESTADOS_COMPRA, PASOS_COMPRA, lineasRecibidas, totalCompra } from '../compartido/estadosCompra';

const COLUMNAS = [
  { clave: 'item', titulo: 'Material', render: (line) => (
    <span>{line.item_name || line.item_code}<small className="cmp-sub">{line.item_code}</small></span>
  ) },
  { clave: 'pedido', titulo: 'Pedido', numero: true, render: (line) => cantidad(line.quantity, { unidad: line.unit_symbol }) },
  { clave: 'recibido', titulo: 'Recibido', numero: true, render: (line) => cantidad(line.received_quantity ?? 0) },
  { clave: 'pendiente', titulo: 'Pendiente', numero: true, render: (line) => (
    line.pending === '0' ? 'Completo' : <strong>{cantidad(line.pending, { unidad: line.unit_symbol })}</strong>
  ) },
  { clave: 'precio', titulo: 'Precio c/u', numero: true, render: (line) => dinero(line.unit_price) },
];

/* Líneas de la orden: las pendientes primero y lo ya recibido plegado (D-007). */
function Lineas({ order }) {
  const [search, setSearch] = useState('');
  const palabra = search.trim().toLowerCase();
  const lines = [...(order.lines ?? [])]
    .sort((a, b) => a.line_no - b.line_no)
    .map((line) => ({ ...line, pending: subtractQuantity(line.quantity, line.received_quantity ?? 0) }));
  const visibles = lines.filter((line) => `${line.item_code} ${line.item_name}`.toLowerCase().includes(palabra));
  const pendientes = visibles.filter((line) => line.pending !== '0');
  const completas = visibles.filter((line) => line.pending === '0');
  const abierta = ['abierta', 'parcial'].includes(order.status);

  return (
    <section className="cmp-bloque">
      <h3>{abierta ? 'Lo que falta llegar' : 'Materiales'}</h3>
      {lines.length > 8 && <Filtros texto={search} onBuscar={setSearch} etiqueta="Buscar material" />}
      {!visibles.length && <p className="dx-nota">No hay materiales con ese texto.</p>}
      {pendientes.length > 0 && (
        <Tabla columnas={COLUMNAS} filas={pendientes} clave="line_no" porPagina={25} />
      )}
      {completas.length > 0 && (
        <details className="cmp-plegable" open={!pendientes.length}>
          <summary>Ya recibido ({completas.length})</summary>
          <Tabla columnas={COLUMNAS} filas={completas} clave="line_no" porPagina={25} />
        </details>
      )}
    </section>
  );
}

export default function DetalleCompra({ order, onRecibir, onRecepciones, onCancelar, onPdf }) {
  const { can } = useAuth();
  const { done, total } = lineasRecibidas(order);
  const faltan = total - done;
  const estado = ESTADOS_COMPRA[order.status] ?? { nombre: order.status, insignia: '' };
  const activa = ['abierta', 'parcial'].includes(order.status);
  const puedeRecibir = activa && can('compras_ordenes', 'crear')
    && can('stock_saldos', 'crear') && can('stock_saldos', 'ver');
  const llego = (order.lines ?? []).some((line) => Number(line.received_quantity ?? 0) > 0);

  let sigue;
  if (order.status === 'abierta') {
    sigue = { titulo: 'Recibir la mercadería', texto: 'Cuando llegue, cargá cuánto entró y a qué depósito.', boton: 'Recibir mercadería' };
  } else if (order.status === 'parcial') {
    sigue = { titulo: `${faltan === 1 ? 'Falta' : 'Faltan'} ${contar(faltan, 'línea', 'líneas')}`, texto: 'Recibí lo que vaya llegando.', boton: 'Recibir lo que falta' };
  } else if (order.status === 'recibida') {
    sigue = { titulo: 'Recibida completa', texto: 'Toda la mercadería ya está en stock.' };
  } else {
    sigue = { titulo: 'Orden cancelada', texto: 'Lo que ya había llegado sigue en stock.' };
  }
  if (activa && !puedeRecibir) sigue.texto = 'La tiene que recibir alguien con permiso para ingresar mercadería.';

  return (
    <div className="cmp-detalle">
      <header className="cmp-cabeza">
        <div>
          <h2>Orden Nº {order.number}</h2>
          <p>{order.supplier_name}</p>
        </div>
        <div className="cmp-cabeza-acciones">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[
            [
              { nombre: 'Descargar PDF', icono: <Download size={16} />, onClick: onPdf },
              order.status !== 'abierta' && { nombre: 'Ver recepciones', icono: <ClipboardList size={16} />, onClick: onRecepciones },
            ],
            [activa && can('compras_ordenes', 'editar') && {
              nombre: order.status === 'parcial' ? 'Cancelar lo pendiente' : 'Cancelar orden',
              icono: <Ban size={16} />, onClick: onCancelar, destructiva: true,
            }],
          ]} />
        </div>
      </header>

      <Pasos
        pasos={PASOS_COMPRA}
        actual={order.status === 'parcial' ? 1 : 0}
        terminado={order.status === 'recibida'}
        cortado={order.status === 'cancelada' ? (llego ? 2 : 1) : undefined}
      />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {puedeRecibir && (
          <Boton variante="principal" onClick={onRecibir}>
            <PackageCheck size={17} aria-hidden="true" /> {sigue.boton}
          </Boton>
        )}
        {order.status === 'recibida' && can('compras_cuentas', 'ver') && (
          <Link className="dx-boton" to="/purchases/accounts">Ver deuda</Link>
        )}
      </LoQueSigue>

      <Datos datos={[
        { nombre: 'Pedida el', valor: fecha(order.created_at) },
        { nombre: 'Total', valor: dinero(totalCompra(order)) },
      ]} />
      {order.status !== 'cancelada' && <Avance hecho={done} total={total} texto="líneas completas" />}
      {order.note && <p className="dx-nota">Nota: {order.note}</p>}
      <Lineas order={order} />
    </div>
  );
}
