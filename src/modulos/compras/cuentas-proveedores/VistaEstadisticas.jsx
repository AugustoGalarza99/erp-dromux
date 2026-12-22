import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Datos from '../../../compartido/componentes/Datos';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import RangoFechas, { useRangoFechas } from './RangoFechas';
import { purchaseStatistics } from './supplierFinance';

function Puesto({ index, name, amount, detail }) {
  return (
    <li className="cmp-par">
      <span>{index + 1}. {name}<small className="cmp-sub">{detail}</small></span>
      <strong className="dx-cifra">{dinero(amount)}</strong>
    </li>
  );
}

export default function VistaEstadisticas() {
  const { activeCompanyId: company, user } = useAuth();
  const rango = useRangoFechas();
  const [ranking, setRanking] = useState('products');
  const stats = useQuery({
    queryKey: ['supplier-statistics', user?.id, company, rango.from, rango.to],
    queryFn: () => purchaseStatistics(company, rango.from, rango.to),
    enabled: Boolean(company && rango.valid),
  });
  const suppliers = stats.data?.suppliers ?? [];
  const products = stats.data?.[ranking] ?? [];

  return (
    <>
      <RangoFechas rango={rango} />
      {stats.error && (
        <AvisoError titulo="No se pudieron cargar las compras" texto={friendlyError(stats.error)} onReintentar={() => stats.refetch()} />
      )}
      <Datos datos={[
        { nombre: 'Compras recibidas', valor: stats.data ? dinero(stats.data.total ?? 0) : '…' },
        { nombre: 'Recepciones', valor: stats.data ? stats.data.receipts ?? 0 : '…' },
      ]} />
      <div className="dx-columnas">
        <Tarjeta titulo="Proveedores con más compras">
          {stats.data && !suppliers.length && <p className="dx-nota">Sin compras recibidas en este período.</p>}
          <ul className="cmp-filas">
            {suppliers.map((entry, index) => (
              <Puesto key={entry.supplier_id} index={index} name={entry.name} amount={entry.amount}
                detail={contar(entry.receipts, 'recepción', 'recepciones')} />
            ))}
          </ul>
        </Tarjeta>
        <Tarjeta titulo="Lo que más compraste">
          <Vistas etiqueta="Ordenar por" valor={ranking} onCambiar={setRanking}
            opciones={[{ valor: 'products', nombre: 'Por importe' }, { valor: 'products_frequency', nombre: 'Por veces' }]} />
          {stats.data && !products.length && <p className="dx-nota">Sin compras recibidas en este período.</p>}
          <ul className="cmp-filas">
            {products.map((entry, index) => (
              <Puesto key={`${entry.item_id}:${entry.unit_symbol}`} index={index} name={entry.name} amount={entry.amount}
                detail={`${entry.frequency != null ? `${contar(entry.frequency, 'recepción', 'recepciones')} · ` : ''}${cantidad(entry.quantity, { unidad: entry.unit_symbol })}`} />
            ))}
          </ul>
        </Tarjeta>
      </div>
    </>
  );
}
