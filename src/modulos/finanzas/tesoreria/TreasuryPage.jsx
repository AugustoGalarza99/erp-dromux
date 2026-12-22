import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { readableMovementNote } from '../../stock/movimientos/movementLabels';
import CobrosSinCuenta from './CobrosSinCuenta';
import { SALIDAS, TIPOS_CUENTA, TIPOS_MOVIMIENTO } from './movimientos';
import NuevaCuenta from './NuevaCuenta';
import NuevoMovimiento from './NuevoMovimiento';
import { getTreasuryBalances, listTreasuryEntries, listUnassignedPayments } from './treasury';

export default function TreasuryPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [dialogo, setDialogo] = useState('');
  const [cuenta, setCuenta] = useState('');
  const [search, setSearch] = useState('');
  const balances = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId), enabled: !!activeCompanyId,
  });
  const movements = useQuery({
    queryKey: ['treasury-entries', user?.id, activeCompanyId],
    queryFn: () => listTreasuryEntries(activeCompanyId), enabled: !!activeCompanyId,
  });
  const unassigned = useQuery({
    queryKey: ['treasury-unassigned', user?.id, activeCompanyId],
    queryFn: () => listUnassignedPayments(activeCompanyId), enabled: !!activeCompanyId,
  });
  useEffect(() => { setDialogo(''); setCuenta(''); setSearch(''); }, [activeCompanyId]);

  const todas = balances.data ?? [];
  const accounts = todas.filter((row) => row.active);
  const nombreCuenta = (id) => todas.find((account) => account.account_id === id)?.name ?? 'Cuenta';
  const term = search.trim().toLowerCase();
  const filas = (movements.data ?? [])
    .map((row) => ({
      ...row,
      tipo: TIPOS_MOVIMIENTO[row.kind] ?? row.kind,
      cuenta: nombreCuenta(row.account_id),
      detalle: readableMovementNote(row.note),
    }))
    .filter((row) => (!cuenta || row.account_id === cuenta)
      && `${row.tipo} ${row.cuenta} ${row.detalle}`.toLowerCase().includes(term));
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['treasury-balances', user?.id, activeCompanyId] }),
    client.invalidateQueries({ queryKey: ['treasury-entries', user?.id, activeCompanyId] }),
    client.invalidateQueries({ queryKey: ['treasury-unassigned', user?.id, activeCompanyId] }),
  ]);
  const puedeCrear = can('finanzas', 'crear');

  const columnas = [
    { clave: 'tipo', titulo: 'Movimiento', render: (row) => (
      <span>{row.tipo}<small className="dx-sub">{row.detalle}</small></span>
    ) },
    { clave: 'cuenta', titulo: 'Cuenta' },
    { clave: 'occurred_on', titulo: 'Fecha', render: (row) => fecha(row.occurred_on) },
    { clave: 'amount', titulo: 'Importe', numero: true, render: (row) => (
      SALIDAS.includes(row.kind)
        ? <span className="dx-cifra urgente">− {dinero(row.amount)}</span>
        : <span className="dx-cifra">{dinero(row.amount)}</span>
    ) },
  ];

  return (
    <Contenido
      acciones={puedeCrear && accounts.length > 0 && (
        <>
          <MasAcciones grupos={[[{ nombre: 'Nueva cuenta', icono: <Plus size={16} />, onClick: () => setDialogo('cuenta') }]]} />
          <Boton variante="principal" onClick={() => setDialogo('movimiento')}>
            <Plus size={17} aria-hidden="true" /> Registrar movimiento
          </Boton>
        </>
      )}
    >
      {balances.error && (
        <AvisoError titulo="No pudimos consultar los saldos" onReintentar={() => balances.refetch()} />
      )}
      {balances.isPending && <Esqueleto />}
      {balances.data && !todas.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay cuentas" texto="Una cuenta es un banco o una caja. Con ella vas a ver cuánta plata hay y cómo se movió.">
            {puedeCrear && (
              <Boton variante="principal" onClick={() => setDialogo('cuenta')}>
                <Plus size={17} aria-hidden="true" /> Nueva cuenta
              </Boton>
            )}
          </Vacio>
        </div>
      )}
      {todas.length > 0 && (
        <Datos datos={todas.map((row) => ({
          nombre: `${row.name} · ${TIPOS_CUENTA[row.kind] ?? 'Otra cuenta'}${row.active ? '' : ' (inactiva)'}`,
          valor: dinero(row.balance),
          urgente: Number(row.balance) < 0,
        }))} />
      )}
      {!!unassigned.data?.length && (
        <CobrosSinCuenta payments={unassigned.data} accounts={accounts} onAsignado={refresh} />
      )}
      {todas.length > 0 && (
        <Tarjeta titulo="Movimientos recientes">
          <Filtros
            texto={search}
            etiqueta="Buscar movimiento"
            onBuscar={setSearch}
            opciones={todas.length > 1 ? [{ valor: '', nombre: 'Todas las cuentas' },
              ...todas.map((row) => ({ valor: row.account_id, nombre: row.name }))] : []}
            valor={cuenta}
            onFiltrar={setCuenta}
          />
          {movements.error && <p role="alert" className="dx-error">No pudimos cargar los movimientos.</p>}
          {!movements.isPending && !movements.error && (
            <Tabla columnas={columnas} filas={filas} porPagina={50}
              vacio={<Vacio titulo={search || cuenta ? 'No hay movimientos con esos filtros' : 'Sin movimientos todavía'} />} />
          )}
        </Tarjeta>
      )}

      {puedeCrear && (
        <>
          <NuevaCuenta abierto={dialogo === 'cuenta'} onCerrar={() => setDialogo('')} onCreada={refresh} />
          <NuevoMovimiento key={activeCompanyId} abierto={dialogo === 'movimiento'} accounts={accounts}
            onCerrar={() => setDialogo('')} onRegistrado={refresh} />
        </>
      )}
    </Contenido>
  );
}
