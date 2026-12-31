import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, ReceiptText } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { dinero } from '../../../compartido/utilidades/formato';
import { notifyError } from '../../../compartido/utilidades/notifications';

/* Lo que se ve al terminar: el vuelto bien grande, el ticket y la factura. Enter empieza otra venta. */
export default function VentaHecha({ venta, puedeFacturar, onFacturar, onCerrar }) {
  const [ocupado, setOcupado] = useState(false);

  async function imprimir() {
    setOcupado(true);
    try {
      const { imprimirTicket } = await import('../compartido/ticketPdf');
      imprimirTicket(venta.ticket);
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      titulo={`Venta Nº ${venta.numero} registrada`}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton cargando={ocupado} onClick={imprimir}><Printer size={16} aria-hidden="true" /> Imprimir ticket</Boton>
          {puedeFacturar && <Boton onClick={onFacturar}><ReceiptText size={16} aria-hidden="true" /> Facturar</Boton>}
          <Boton variante="principal" autoFocus onClick={onCerrar}>Otra venta</Boton>
        </>
      )}
    >
      {venta.vuelto > 0 && <p className="vta-vuelto">Vuelto <strong>{dinero(venta.vuelto)}</strong></p>}
      <p>
        Total {dinero(venta.total)}.{' '}
        {venta.falta > 0 ? `Quedan ${dinero(venta.falta)} por cobrar.` : 'Cobrada.'}
        {venta.reciboNumero ? ` Recibo Nº ${venta.reciboNumero}.` : ''}
      </p>
      <p><Link to={`/sales/orders?id=${venta.id}`}>Ver la venta</Link></p>
    </Dialogo>
  );
}
