import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { getTreasuryBalances } from '../tesoreria/treasury';
import DetalleCobro from './DetalleCobro';
import { estadoCobro } from './estadoCobro';
import { listReceivables } from './receivables';

/*
 * Cobros a clientes: ventas a la izquierda y una a la derecha. La dirección recuerda la búsqueda
 * (?buscar=) y la venta abierta (?venta=), para llegar desde la venta.
 */
export default function ReceivablesPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const search = params.get('buscar') ?? '';
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const company = useRef(activeCompanyId);
  const receivablesQuery = useQuery({
    queryKey: ['receivables', user?.id, activeCompanyId, page, term],
    queryFn: () => listReceivables(activeCompanyId, page, term),
    enabled: !!activeCompanyId,
  });
  const accountsQuery = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: !!activeCompanyId && can('finanzas', 'ver'),
  });
  const accounts = (accountsQuery.data ?? []).filter((row) => row.active);
  const rows = receivablesQuery.data?.rows ?? [];
  const count = receivablesQuery.data?.count ?? 0;
  const pedida = rows.find((row) => row.sale_id === params.get('venta'));
  // Sin elegir nada se abre la primera que todavía se debe, no la última venta.
  const elegida = pedida ?? rows.find((row) => Number(row.outstanding) > 0) ?? rows[0];

  function cambiar(cambios) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [clave, valor] of Object.entries(cambios)) {
        if (valor) next.set(clave, valor);
        else next.delete(clave);
      }
      return next;
    }, { replace: true });
  }

  useEffect(() => {
    if (company.current === activeCompanyId) return;
    company.current = activeCompanyId;
    setPage(0);
    cambiar({ buscar: null, venta: null });
  }, [activeCompanyId]);

  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['receivables', user?.id, activeCompanyId] }),
    client.invalidateQueries({ queryKey: ['treasury-balances', user?.id, activeCompanyId] }),
  ]);

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Cliente o número de venta"
        onBuscar={(valor) => { setPage(0); cambiar({ buscar: valor, venta: null }); }}
      />
      {!rows.length && !receivablesQuery.isPending && <Vacio titulo="No hay ventas para esta búsqueda" />}
      <ul className="dx-renglones">
        {rows.map((row) => {
          const estado = estadoCobro(row);
          return (
            <li key={row.sale_id}>
              <Fila
                seleccionada={row.sale_id === elegida?.sale_id}
                onClick={() => cambiar({ venta: row.sale_id })}
                titulo={`Nº ${row.sale_number} · ${row.customer_name}`}
                detalle={`${fecha(row.created_at)} · ${Number(row.outstanding) > 0 ? `por cobrar ${dinero(row.outstanding)}` : dinero(row.total)}`}
                fin={<Insignia estado={estado.insignia}>{estado.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={page} total={count} nombre={['venta', 'ventas']}
        onCambiar={(nueva) => { setPage(nueva); cambiar({ venta: null }); }} />
    </>
  );

  return (
    <Contenido>
      {receivablesQuery.error && (
        <AvisoError titulo="No se pudieron cargar las ventas" texto={friendlyError(receivablesQuery.error)}
          onReintentar={() => receivablesQuery.refetch()} />
      )}
      {receivablesQuery.isPending && <Esqueleto />}
      {receivablesQuery.data && !rows.length && !search && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay ventas" texto="Cuando registres una venta vas a ver acá cuánto falta cobrarla." />
        </div>
      )}
      {receivablesQuery.data && (rows.length > 0 || search) && (
        <ListaDetalle
          etiqueta="Ventas por cobrar"
          abierto={Boolean(pedida)}
          onVolver={() => cambiar({ venta: null })}
          lista={lista}
          detalle={elegida ? (
            <DetalleCobro key={elegida.sale_id} sale={elegida} accounts={accounts} onActualizar={refresh} />
          ) : (
            <Vacio titulo="Nada con esa búsqueda" />
          )}
        />
      )}
    </Contenido>
  );
}
