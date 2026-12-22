import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import DetallePago, { ESTADOS_PAGO } from './DetallePago';
import { paymentOrders } from './supplierFinance';

const peso = (row) => (row.status === 'borrador' ? 0 : 1);

export default function VistaPagos() {
  const { activeCompanyId: company, user, can } = useAuth();
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(null);
  const payments = useQuery({
    queryKey: ['supplier-payments', user?.id, company, page],
    queryFn: () => paymentOrders(company, page),
    enabled: Boolean(company && can('finanzas', 'ver')),
  });
  // Los borradores primero: son los que esperan algo.
  const rows = [...(payments.data?.rows ?? [])].sort((a, b) => peso(a) - peso(b));
  const pedido = rows.find((row) => row.id === selected);
  const elegido = pedido ?? rows[0];

  if (payments.error) {
    return <AvisoError titulo="No se pudieron cargar los pagos" texto={friendlyError(payments.error)} onReintentar={() => payments.refetch()} />;
  }
  if (payments.isPending) return <Esqueleto />;
  if (!rows.length) {
    return (
      <div className="dx-tarjeta">
        <Vacio titulo="Todavía no hay pagos" texto="Cargá un pago con «Nuevo pago»: queda como borrador hasta que lo confirmes." />
      </div>
    );
  }

  return (
    <ListaDetalle
      etiqueta="Pagos a proveedores"
      abierto={Boolean(pedido)}
      onVolver={() => setSelected(null)}
      lista={(
        <>
          <ul className="cmp-lista">
            {rows.map((row) => (
              <li key={row.id}>
                <Fila
                  seleccionada={row.id === elegido?.id}
                  onClick={() => setSelected(row.id)}
                  titulo={`Nº ${row.number} · ${row.supplier?.name}`}
                  detalle={`${fecha(row.paid_on)} · ${dinero(row.amount)}`}
                  fin={<Insignia estado={ESTADOS_PAGO[row.status].insignia}>{ESTADOS_PAGO[row.status].nombre}</Insignia>}
                />
              </li>
            ))}
          </ul>
          <Paginas pagina={page} total={payments.data.count} onCambiar={(value) => { setPage(value); setSelected(null); }}
            nombre={['pago', 'pagos']} />
        </>
      )}
      detalle={elegido && <DetallePago key={elegido.id} row={elegido} />}
    />
  );
}
