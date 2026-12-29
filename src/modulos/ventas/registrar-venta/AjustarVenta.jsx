import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Filtros from '../../../compartido/componentes/Filtros';
import { usePagedList } from '../../../compartido/componentes/ListPager';
import Paginas from '../../../compartido/componentes/Paginas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { comparable } from '../clientes/datosCliente';
import { cantidadVigente } from '../compartido/estadoVenta';
import { adjustSale } from '../compartido/sales';

/*
 * Devolución parcial o anulación de una venta: cargar → revisar → confirmar.
 * Se monta al abrirlo (cada apertura es un pedido nuevo); request_id se conserva en los reintentos.
 */
export default function AjustarVenta({ sale, kind, hayRemitos, onCerrar, onActualizar }) {
  const { activeCompanyId, user, planIncluye } = useAuth();
  const client = useQueryClient();
  const anula = kind === 'anulacion';
  const available = sale.sale_lines.filter((line) => cantidadVigente(sale, line) > 0);
  // Solo puede volver al stock lo que salió de un depósito al vender.
  const puedeVolver = (line) => planIncluye('stock') && Boolean(line.warehouse_id);
  const hayStock = available.some(puedeVolver);
  // Entrega de un pedido: además hay que decir si lo devuelto se vuelve a entregar.
  const dePedido = Boolean(sale.pedido_id);
  const [texto, setTexto] = useState('');
  const [lines, setLines] = useState(() => Object.fromEntries(available.map((line) => [line.line_no, {
    quantity: anula ? String(cantidadVigente(sale, line)) : '',
    restock: false,
    reorder: false,
  }])));
  const [reason, setReason] = useState('');
  const [paso, setPaso] = useState(0);
  const [busy, setBusy] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());

  const chosen = available.map((line) => ({
    line_no: line.line_no,
    quantity: lines[line.line_no]?.quantity ?? '',
    restock: Boolean(lines[line.line_no]?.restock),
    ...(dePedido ? { reorder: Boolean(lines[line.line_no]?.reorder) } : {}),
  })).filter((line) => Number(line.quantity) > 0);
  const valid = reason.trim().length >= 5 && chosen.length > 0 && chosen.every((entry) => {
    const original = available.find((line) => line.line_no === entry.line_no);
    return /^\d+(?:\.\d{1,6})?$/.test(entry.quantity)
      && Number(entry.quantity) <= cantidadVigente(sale, original);
  }) && (!anula || chosen.length === available.length);
  const vuelven = chosen.filter((entry) => entry.restock).length;

  const cambiar = (lineNo, cambios) => setLines((current) => ({
    ...current,
    [lineNo]: { ...current[lineNo], ...cambios },
  }));

  const termino = comparable(texto);
  const filtradas = available.filter((line) => !termino || comparable(line.item_name).includes(termino));
  const pager = usePagedList(filtradas, { pageSize: 25, resetKey: termino });
  const revisadas = usePagedList(chosen, { pageSize: 25, resetKey: String(paso) });
  const marcarTodo = (cambios) => setLines((current) => Object.fromEntries(
    Object.entries(current).map(([lineNo, valor]) => [lineNo, { ...valor, ...cambios }]),
  ));

  async function submit(event) {
    event.preventDefault();
    if (!valid || busy) return;
    if (!paso) {
      setPaso(1);
      return;
    }
    setBusy(true);
    try {
      await adjustSale(activeCompanyId, sale.id, kind, reason, chosen, requestId);
      await onActualizar();
      await client.invalidateQueries({ queryKey: ['sale-credit', user?.id, activeCompanyId, sale.id] });
      notifySuccess(anula ? (dePedido ? 'Entrega anulada' : 'Venta anulada') : 'Devolución registrada',
        hayStock ? 'El stock y el saldo se actualizaron según los productos recibidos.' : 'El saldo del cliente se actualizó.');
      onCerrar();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto
      ancho
      ocupado={busy}
      pasos={['Cargar', 'Revisar']}
      paso={paso}
      titulo={anula ? `Anular la ${dePedido ? 'entrega de la venta' : 'venta'} Nº ${sale.number}`
        : `Devolución de la venta Nº ${sale.number}`}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={() => (paso ? setPaso(0) : onCerrar())}>{paso ? 'Volver' : 'Cerrar'}</Boton>
          <Boton type="submit" form="ajustar-venta" cargando={busy} disabled={!valid}
            variante={paso && anula ? 'destructivo' : 'principal'}>
            {!paso ? 'Revisar' : anula ? (dePedido ? 'Anular entrega' : 'Anular venta') : 'Registrar devolución'}
          </Boton>
        </>
      )}
    >
      <form id="ajustar-venta" onSubmit={submit}>
        <div className="dx-bloque" hidden={paso !== 0}>
          {hayStock && (
            <p className="dx-nota">
              Marcá «vuelve al stock» solo si la mercadería volvió y se puede vender. Lo demás queda descontado.
            </p>
          )}
          {dePedido && (
            <p className="dx-nota">
              Marcá «se vuelve a entregar» si el cliente todavía lo espera: queda pendiente en el pedido.
            </p>
          )}
          {available.length > 8 && <Filtros texto={texto} etiqueta="Buscar producto" onBuscar={setTexto} />}
          {available.length > 1 && (hayStock || dePedido) && (
            <div className="dx-grupo">
              {hayStock && <Boton onClick={() => marcarTodo({ restock: true })}>Todo vuelve al stock</Boton>}
              {dePedido && <Boton onClick={() => marcarTodo({ reorder: true })}>Todo se vuelve a entregar</Boton>}
            </div>
          )}
          <ul className="dx-renglones holgados">
            {pager.visible.map((line) => (
              <li key={line.line_no} className="dx-renglon">
                <div>
                  <strong>{line.item_name}</strong>
                  <span className="dx-sub">Hasta {cantidad(cantidadVigente(sale, line), { unidad: line.unit_symbol })}</span>
                </div>
                <label>
                  Cantidad
                  <input type="number" min="0" max={cantidadVigente(sale, line)} step="0.000001"
                    value={lines[line.line_no]?.quantity ?? ''} disabled={anula}
                    onChange={(event) => cambiar(line.line_no, { quantity: event.target.value })} />
                </label>
                {puedeVolver(line) && (
                  <label className="dx-casilla">
                    <input type="checkbox" checked={Boolean(lines[line.line_no]?.restock)}
                      onChange={(event) => cambiar(line.line_no, { restock: event.target.checked })} />
                    Vuelve al stock
                  </label>
                )}
                {dePedido && (
                  <label className="dx-casilla">
                    <input type="checkbox" checked={Boolean(lines[line.line_no]?.reorder)}
                      onChange={(event) => cambiar(line.line_no, { reorder: event.target.checked })} />
                    Se vuelve a entregar
                  </label>
                )}
              </li>
            ))}
          </ul>
          <Paginas pagina={pager.page} total={filtradas.length} porPagina={25} onCambiar={pager.setPage}
            nombre={['producto', 'productos']} />
          <label>
            Motivo (al menos 5 letras)
            <textarea minLength={5} maxLength={300} value={reason}
              onChange={(event) => setReason(event.target.value)} />
          </label>
        </div>

        {paso === 1 && (
          <div className="dx-bloque">
            <p>
              <strong>
                {hayStock
                  ? `${contar(vuelven, 'producto vuelve', 'productos vuelven')} al stock, ${chosen.length - vuelven} no.`
                  : contar(chosen.length, 'producto', 'productos')}
              </strong>{' '}
              Motivo: {reason}
            </p>
            <ul className="dx-renglones">
              {revisadas.visible.map((entry) => {
                const line = available.find((candidate) => candidate.line_no === entry.line_no);
                return (
                  <li key={entry.line_no} className="dx-renglon">
                    <div>
                      {line.item_name}
                      {puedeVolver(line) && (
                        <span className="dx-sub">{entry.restock ? 'Vuelve al depósito original' : 'No vuelve al stock'}</span>
                      )}
                      {dePedido && (
                        <span className="dx-sub">{entry.reorder ? 'Se vuelve a entregar' : 'No se vuelve a entregar'}</span>
                      )}
                    </div>
                    <strong className="dx-cifra">{cantidad(entry.quantity, { unidad: line.unit_symbol })}</strong>
                  </li>
                );
              })}
            </ul>
            <Paginas pagina={revisadas.page} total={chosen.length} porPagina={25} onCambiar={revisadas.setPage}
              nombre={['producto', 'productos']} />
            <p className="dx-nota">
              {anula && dePedido && 'El remito de esta entrega queda anulado. '}
              Lo devuelto se descuenta de la venta, que era de {dinero(sale.total)}. Si el cliente ya pagó
              de más, le queda saldo a favor. Queda en el historial y no se puede deshacer.
              {hayRemitos && ' Los remitos ya emitidos no se anulan solos: revisalos en esta misma venta.'}
            </p>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
