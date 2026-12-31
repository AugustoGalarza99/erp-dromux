import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Ban, Banknote, HandCoins, Printer, ReceiptText, Truck, Undo2 } from 'lucide-react';
import Avance from '../../../compartido/componentes/Avance';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { lotLabel } from '../../../compartido/utilidades/display';
import { cantidad, dinero, fecha, fechaHora } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError } from '../../../compartido/utilidades/notifications';
import { cantidadVigente, entregaDe, estaAnulada } from '../compartido/estadoVenta';
import { getSaleCredit } from '../compartido/sales';
import { InsigniaMarca } from '../../facturacion/compartido/marcas';
import ComisionDeVenta from '../vendedores/ComisionDeVenta';
import AjustarVenta from './AjustarVenta';
import DevolverDinero from './DevolverDinero';
import RemitosDeVenta from './RemitosDeVenta';

const COLUMNAS = [
  { clave: 'item_name', titulo: 'Producto', render: (line) => (
    <span>{line.item_name}{!line.item_id && <span className="dx-sub">Sin cargar</span>}{line.lot_code && <span className="dx-sub">Lote {lotLabel(line.lot_code)}</span>}</span>
  ) },
  { clave: 'quantity', titulo: 'Cantidad', numero: true, render: (line) => cantidad(line.quantity, { unidad: line.unit_symbol }) },
  { clave: 'unit_price', titulo: 'Precio c/u', numero: true, render: (line) => dinero(line.unit_price) },
  { clave: 'line_total', titulo: 'Importe', numero: true, render: (line) => dinero(line.line_total) },
];

export default function DetalleVenta({ sale, marca, notes, onActualizar }) {
  const { activeCompanyId, activeCompany, user, can, planIncluye } = useAuth();
  const client = useQueryClient();
  const [ajuste, setAjuste] = useState('');
  const [devolviendo, setDevolviendo] = useState(false);
  const [remitiendo, setRemitiendo] = useState(false);
  const creditQuery = useQuery({
    queryKey: ['sale-credit', user?.id, activeCompanyId, sale.id],
    queryFn: () => getSaleCredit(activeCompanyId, sale.id),
    enabled: Boolean(activeCompanyId && can('ventas_cobranzas', 'ver')),
  });
  const saldo = creditQuery.data;
  const vigente = Number(saldo?.net_total ?? sale.total);
  const cobrado = Number(saldo?.paid ?? 0);
  const porCobrar = saldo ? Math.max(0, Math.round((vigente - cobrado) * 100) / 100) : null;
  const credit = Number(saldo?.credit_due ?? 0);
  const anulada = estaAnulada(sale);
  const entrega = entregaDe(sale, notes);
  const quedanProductos = sale.sale_lines.some((line) => cantidadVigente(sale, line) > 0);

  // Sin el módulo Stock la venta no lleva depósito ni descuenta nada.
  const desconto = sale.sale_lines.some((line) => line.warehouse_id);

  const puedeCobrar = !anulada && porCobrar > 0 && can('ventas_cobranzas', 'crear');
  const conRemito = Boolean(notes?.some((n) => n.sale_id === sale.id && n.status === 'emitido'));
  const puedeRemito = !anulada && Boolean(notes) && can('ventas_entregas', 'crear')
    && (entrega?.enElActo ? !conRemito : entrega?.completa !== true);
  const puedeDevolver = credit > 0 && can('ventas_cobranzas', 'gestionar')
    && (!planIncluye('finanzas') || (can('finanzas', 'crear') && can('finanzas', 'ver')));
  const puedeAjustar = !anulada && quedanProductos && can('ventas_pedidos', 'gestionar');

  const cobrar = `/sales/cobranzas?cliente=${sale.customer_id}&venta=${sale.id}&cobrar=1`;
  const primera = puedeCobrar ? 'cobro' : puedeRemito && !entrega?.enElActo ? 'remito' : puedeDevolver ? 'devolver' : '';

  async function imprimir() {
    try {
      const { imprimirTicket } = await import('../compartido/ticketPdf');
      imprimirTicket({
        empresa: activeCompany?.name, numero: sale.number, fecha: sale.created_at, cliente: sale.customer_name,
        documento: sale.customer_tax_id, iva: sale.impuesto, total: sale.total,
        lineas: sale.sale_lines.map((l) => ({
          nombre: l.item_name, unidad: l.unit_symbol, cantidad: l.quantity, precio: l.unit_price, total: l.line_total,
        })),
      });
    } catch (error) {
      notifyError(error);
    }
  }

  let sigue;
  if (primera === 'cobro') {
    sigue = { titulo: 'Registrar el cobro', texto: `Faltan cobrar ${dinero(porCobrar)}.` };
  } else if (primera === 'remito') {
    sigue = { titulo: 'Hacer el remito', texto: `${desconto ? 'El stock ya se descontó: el' : 'El'} remito documenta la entrega.` };
  } else if (primera === 'devolver') {
    sigue = { titulo: 'Devolver el dinero', texto: `El cliente tiene ${dinero(credit)} a favor.` };
  } else if (anulada) {
    sigue = { titulo: 'Venta anulada', texto: 'No admite remitos ni cobros.' };
  } else if (porCobrar > 0) {
    sigue = { titulo: 'Falta cobrarla', texto: 'La cobra alguien con permiso para registrar cobros.' };
  } else if (entrega && !entrega.completa) {
    sigue = { titulo: 'Falta el remito', texto: 'Lo hace alguien con permiso de entregas.' };
  } else if (porCobrar === 0 && entrega?.completa) {
    sigue = { titulo: 'Cobrada y entregada', texto: 'No queda nada pendiente.' };
  } else {
    sigue = { titulo: 'Venta registrada', texto: desconto ? 'El stock ya se descontó.' : 'Quedó guardada.' };
  }

  let cobro = null;
  if (saldo && !anulada) {
    if (porCobrar === 0) cobro = { nombre: 'Cobrada', insignia: 'bien' };
    else cobro = { nombre: cobrado > 0 ? 'Cobrada en parte' : 'Sin cobrar', insignia: 'atencion' };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Venta Nº {sale.number}</h2>
          <p>{sale.customer_name}{sale.customer_tax_id ? ` · ${sale.customer_tax_id}` : ''}</p>
        </div>
        <div className="dx-grupo">
          <InsigniaMarca marca={marca} />
          {anulada && <Insignia estado="urgente">Anulada</Insignia>}
          {cobro && <Insignia estado={cobro.insignia}>{cobro.nombre}</Insignia>}
          {!anulada && entrega && <Insignia estado={entrega.insignia}>{entrega.nombre}</Insignia>}
          <MasAcciones grupos={[
            [
              primera !== 'cobro' && puedeCobrar && { nombre: 'Registrar cobro', icono: <Banknote size={16} />, a: cobrar },
              primera !== 'remito' && puedeRemito && { nombre: 'Hacer remito', icono: <Truck size={16} />, onClick: () => setRemitiendo(true) },
              primera !== 'devolver' && puedeDevolver && {
                nombre: 'Devolver dinero', icono: <HandCoins size={16} />, onClick: () => setDevolviendo(true),
              },
              marca && marca.situacion !== 'facturado' && !anulada && !sale.pedido_id && can('facturacion', 'crear')
                && { nombre: 'Facturar', icono: <ReceiptText size={16} />, a: `/facturacion?venta=${sale.id}` },
              !anulada && { nombre: 'Imprimir ticket', icono: <Printer size={16} />, onClick: imprimir },
              puedeAjustar && { nombre: 'Devolución parcial', icono: <Undo2 size={16} />, onClick: () => setAjuste('devolucion') },
            ],
            [puedeAjustar && {
              nombre: 'Anular venta', icono: <Ban size={16} />, destructiva: true, onClick: () => setAjuste('anulacion'),
            }],
          ]} />
        </div>
      </header>

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {primera === 'cobro' && <Link className="dx-boton principal" to={cobrar}>Registrar cobro</Link>}
        {primera === 'remito' && <Boton variante="principal" onClick={() => setRemitiendo(true)}>Hacer remito</Boton>}
        {primera === 'devolver' && (
          <Boton variante="principal" onClick={() => setDevolviendo(true)}>Devolver dinero</Boton>
        )}
      </LoQueSigue>

      {sale.pedido_id && (
        <p className="dx-nota">
          Es una entrega de un pedido. <Link to={`/sales/pedidos?vista=pedidos&id=${sale.pedido_id}`}>Ver el pedido</Link>
        </p>
      )}
      {creditQuery.error && <p role="alert" className="dx-error">{friendlyError(creditQuery.error)}</p>}
      <Datos datos={[
        { nombre: 'Fecha', valor: fecha(sale.created_at) },
        { nombre: vigente === Number(sale.total) ? 'Total' : 'Importe vigente', valor: dinero(vigente) },
        ...(Number(sale.impuesto) > 0 ? [{ nombre: 'IVA incluido en la venta', valor: dinero(sale.impuesto) }] : []),
      ]} />
      {!anulada && saldo && vigente > 0 && (
        <Avance hecho={Math.min(cobrado, vigente)} total={vigente} resumen={dinero(cobrado)} texto="cobrados" />
      )}
      {!anulada && entrega && entrega.total > 0 && (
        <Avance hecho={entrega.completas} total={entrega.total} texto="productos con remito completo" />
      )}
      <p className="dx-nota">{fechaHora(sale.created_at)}{sale.note && ` · ${sale.note}`}</p>

      <section className="dx-bloque">
        <h3>Productos vendidos</h3>
        <Tabla columnas={COLUMNAS} filas={sale.sale_lines} clave="line_no" porPagina={25} />
      </section>

      {notes && (
        <RemitosDeVenta sale={sale} notes={notes} remitiendo={remitiendo}
          onCerrar={() => setRemitiendo(false)} onActualizar={onActualizar} />
      )}

      <ComisionDeVenta venta={sale} />

      {(sale.sale_adjustments ?? []).length > 0 && (
        <details className="dx-plegable">
          <summary>Devoluciones y anulaciones ({sale.sale_adjustments.length})</summary>
          <ul className="dx-renglones holgados">
            {sale.sale_adjustments.map((entry) => (
              <li key={entry.id} className="dx-renglon">
                <div>
                  {entry.kind === 'anulacion' ? 'Anulación' : 'Devolución'} · {entry.reason}
                  <span className="dx-sub">{fechaHora(entry.created_at)}</span>
                </div>
                <strong className="dx-cifra">{dinero(entry.credit_total)}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}

      {ajuste && (
        <AjustarVenta sale={sale} kind={ajuste} hayRemitos={conRemito}
          onCerrar={() => setAjuste('')} onActualizar={onActualizar} />
      )}
      <DevolverDinero abierto={devolviendo} sale={sale} credit={credit}
        onCerrar={() => setDevolviendo(false)}
        onActualizar={async () => {
          await onActualizar();
          await client.invalidateQueries({ queryKey: ['sale-credit', user?.id, activeCompanyId, sale.id] });
        }} />
    </div>
  );
}
