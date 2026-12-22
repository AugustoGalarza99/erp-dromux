import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Datos from '../../../compartido/componentes/Datos';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import ElegirProveedorCuenta from './ElegirProveedorCuenta';
import RangoFechas, { useRangoFechas } from './RangoFechas';
import { supplierAccount } from './supplierFinance';

const COLUMNAS = [
  { clave: 'fecha', titulo: 'Fecha', render: (row) => fecha(row.ledger_date) },
  { clave: 'title', titulo: 'Movimiento' },
  { clave: 'debit', titulo: 'Compras', numero: true, render: (row) => dinero(row.debit) },
  { clave: 'credit', titulo: 'Pagos', numero: true, render: (row) => dinero(row.credit) },
  { clave: 'balance', titulo: 'Saldo', numero: true, render: (row) => dinero(row.balance) },
];

export default function VistaCuenta({ proveedor }) {
  const { activeCompanyId: company, user, can } = useAuth();
  const rango = useRangoFechas();
  const [page, setPage] = useState(0);
  const { supplier } = proveedor;
  const ledger = useQuery({
    queryKey: ['supplier-account', user?.id, company, supplier?.id, rango.from, rango.to, page],
    queryFn: () => supplierAccount(company, supplier.id, rango.from, rango.to, page),
    enabled: Boolean(company && can('finanzas', 'ver') && supplier && rango.valid),
  });

  useEffect(() => setPage(0), [rango.from, rango.to, supplier?.id]);

  return (
    <section className="dx-tarjeta cmp-bloque">
      <ElegirProveedorCuenta proveedor={proveedor} />
      <RangoFechas rango={rango} />
      {!supplier && <Vacio titulo="Elegí un proveedor" texto="Vas a ver lo que le compraste, lo que le pagaste y cuánto le debés." />}
      {supplier && ledger.error && (
        <AvisoError titulo="No se pudo cargar la cuenta" texto={friendlyError(ledger.error)} onReintentar={() => ledger.refetch()} />
      )}
      {supplier && ledger.isFetching && <p className="dx-nota">Cargando movimientos…</p>}
      {supplier && ledger.data && (
        <>
          <Datos datos={[
            { nombre: 'Saldo anterior', valor: dinero(ledger.data.opening ?? 0) },
            { nombre: 'Compras', valor: dinero(ledger.data.debit ?? 0) },
            { nombre: 'Pagos', valor: dinero(ledger.data.credit ?? 0) },
            { nombre: 'Saldo al cierre', valor: dinero(ledger.data.balance ?? 0) },
          ]} />
          <p className="dx-nota">
            Saldo positivo: le debés mercadería recibida. Saldo negativo: adelanto a favor. Lo pedido que no llegó no es deuda.
          </p>
          <Tabla columnas={COLUMNAS} filas={ledger.data.rows ?? []} vacio={<p className="dx-nota">Sin movimientos en este período.</p>} />
          <Paginas pagina={page} total={ledger.data.total_count ?? 0} onCambiar={setPage} nombre={['movimiento', 'movimientos']} />
        </>
      )}
    </section>
  );
}
