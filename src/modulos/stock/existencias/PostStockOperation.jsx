import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Vistas from '../../../compartido/componentes/Vistas';
import { dateEs, hasInternalId, lotLabel } from '../../../compartido/utilidades/display';
import { formatQuantity } from '../compartido/stockNumber';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess, friendlyError } from '../../../compartido/utilidades/notifications';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import {
  findStockItems,
  findStockWarehouses,
  listStockLots,
  postStockOperation,
} from '../compartido/stock';

const kinds = [
  { valor: 'ingreso', nombre: 'Entrada' },
  { valor: 'egreso', nombre: 'Salida' },
  { valor: 'transferencia', nombre: 'Transferencia' },
];

function newRequestId() {
  return crypto.randomUUID();
}

/*
 * Entrada, salida o transferencia. Queda montado aunque el diálogo esté cerrado: así un reintento
 * usa el mismo identificador de solicitud y no duplica el movimiento.
 */
export default function PostStockOperation({ abierto, onCerrar, tipo, initialItem = null }) {
  const { activeCompanyId, user, can } = useAuth();
  const queryClient = useQueryClient();
  const requestId = useRef(newRequestId());
  const [kind, setKind] = useState(tipo ?? 'ingreso');
  const [itemId, setItemId] = useState(initialItem?.item_id ?? '');
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemSearch, setItemSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [selectedSource, setSelectedSource] = useState(null);
  const [selectedTarget, setSelectedTarget] = useState(null);
  const [warehouseSearch, setWarehouseSearch] = useState('');
  const itemTerm = useDebouncedValue(itemSearch);
  const warehouseTerm = useDebouncedValue(warehouseSearch);
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [lotCode, setLotCode] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Si se abre pidiendo un tipo (desde Inicio o una ficha), se respeta.
  useEffect(() => {
    if (abierto && tipo) setKind(tipo);
  }, [abierto, tipo]);

  useEffect(() => {
    if (initialItem) {
      setItemId(initialItem.item_id);
      setSelectedItem(null);
      setLotCode('');
      setExpiresOn('');
    }
  }, [initialItem?.item_id]);

  useEffect(() => {
    setItemId(initialItem?.item_id ?? '');
    setSelectedItem(null);
    setWarehouseId('');
    setSelectedSource(null);
    setSelectedTarget(null);
    setTargetId('');
    setError('');
    setMessage('');
    setLotCode('');
    setExpiresOn('');
    requestId.current = newRequestId();
  }, [activeCompanyId]);

  const itemsQuery = useQuery({
    queryKey: ['stock-options', user?.id, activeCompanyId, 'items', itemTerm],
    queryFn: () => findStockItems(activeCompanyId, itemTerm),
    enabled: Boolean(abierto && activeCompanyId && can('stock', 'crear')),
    staleTime: 60_000,
  });

  const warehousesQuery = useQuery({
    queryKey: ['stock-options', user?.id, activeCompanyId, 'warehouses', warehouseTerm],
    queryFn: () => findStockWarehouses(activeCompanyId, warehouseTerm),
    enabled: Boolean(abierto && activeCompanyId && can('stock', 'crear')),
    staleTime: 60_000,
  });

  // La fila de Stock actual nombra distinto sus campos: se traduce a la forma de las opciones.
  const inicial = initialItem && initialItem.item_id === itemId
    ? { id: initialItem.item_id, code: initialItem.item_code, name: initialItem.item_name,
      unit_symbol: initialItem.unit_symbol, track_lots: initialItem.track_lots }
    : null;
  const trackedItem = selectedItem ?? itemsQuery.data?.find(
    (item) => item.id === itemId,
  ) ?? inicial;
  const requiresLots = Boolean(trackedItem?.track_lots);
  const lotsQuery = useQuery({
    queryKey: ['stock-lots', user?.id, activeCompanyId, itemId,
      kind === 'ingreso' ? null : warehouseId],
    queryFn: () => listStockLots(activeCompanyId, itemId,
      kind === 'ingreso' ? null : warehouseId),
    enabled: Boolean(abierto && activeCompanyId && itemId && requiresLots
      && (kind === 'ingreso' || warehouseId)),
    staleTime: 0,
  });

  if (!can('stock', 'crear')) return null;

  const items = itemsQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const currentItem = trackedItem;
  const visibleItems = currentItem && !items.some((item) => item.id === currentItem.id)
    ? [currentItem, ...items] : items;
  const visibleWarehouses = [selectedSource, selectedTarget, ...warehouses]
    .filter((warehouse, index, all) => warehouse
      && all.findIndex((entry) => entry?.id === warehouse.id) === index);
  const availableLots = (lotsQuery.data ?? []).filter(
    (lot) => Number(lot.available) > 0,
  );
  const chosenLot = (lotsQuery.data ?? []).find(
    (lot) => lot.code.toLocaleLowerCase() === lotCode.trim().toLocaleLowerCase(),
  );

  // Las entradas se registran directo; salidas y transferencias piden confirmación.
  const handleSubmit = (event) => {
    event.preventDefault();
    if (busy) return;
    if (requiresLots && (lotsQuery.isPending || lotsQuery.isFetching || lotsQuery.error)) {
      setError(notifyError(new Error('Esperá a que se carguen los lotes del material.')));
      return;
    }
    if (kind === 'ingreso') execute();
    else setConfirmOpen(true);
  };

  const execute = async () => {
    setConfirmOpen(false);
    setBusy(true);
    setError('');
    setMessage('');

    try {
      await postStockOperation(activeCompanyId, {
        kind,
        itemId,
        warehouseId,
        targetId,
        quantity,
        note,
        lotCode: requiresLots ? lotCode.trim() : '',
        expiresOn: requiresLots && kind === 'ingreso'
          ? (chosenLot ? chosenLot.expires_on ?? '' : expiresOn) : '',
      }, requestId.current);

      requestId.current = newRequestId();
      setQuantity('');
      setNote('');
      if (kind === 'ingreso') {
        setLotCode('');
        setExpiresOn('');
      }
      const quantityText = `${formatQuantity(quantity)} ${currentItem?.unit_symbol ?? ''}`.trim();
      setMessage('Movimiento registrado. Ya figura en el historial.');
      notifySuccess(
        kind === 'ingreso' ? 'Entrada registrada'
          : kind === 'egreso' ? 'Salida registrada' : 'Transferencia registrada',
        currentItem ? `${currentItem.name} · ${quantityText}` : undefined,
      );
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: ['stock-summary', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['stock-balances', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['stock-movements', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['stock-lots', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['stock-lot-breakdown', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['production-reservations'] }),
        queryClient.invalidateQueries({ queryKey: ['planning-availability'] }),
        queryClient.invalidateQueries({ queryKey: ['operational-alerts'] }),
      ]);
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  const cambiarTipo = (valor) => {
    setKind(valor);
    setError('');
    setMessage('');
    setLotCode('');
    setExpiresOn('');
  };

  const cerrar = () => {
    setConfirmOpen(false);
    setMessage('');
    onCerrar();
  };

  const nombreDeposito = (id, elegido) => elegido?.name
    ?? visibleWarehouses.find((entry) => entry.id === id)?.name ?? '—';
  const esperandoLotes = requiresLots && (lotsQuery.isPending
    || lotsQuery.isFetching || Boolean(lotsQuery.error));

  return (
    <Dialogo
      abierto={abierto}
      onCerrar={cerrar}
      ocupado={busy}
      titulo={confirmOpen
        ? (kind === 'transferencia' ? '¿Confirmás la transferencia?' : '¿Confirmás la salida de stock?')
        : 'Entrada o salida de stock'}
      pasos={kind === 'ingreso' ? undefined : ['Cargar', 'Revisar']}
      paso={confirmOpen ? 1 : 0}
    >
      {confirmOpen ? (
        <>
          <dl className="stk-confirmar">
            <div><dt>Material o producto</dt><dd>{currentItem ? `${currentItem.code} · ${currentItem.name}` : '—'}</dd></div>
            <div><dt>Cantidad</dt><dd>{formatQuantity(quantity)} {currentItem?.unit_symbol ?? ''}</dd></div>
            <div>
              <dt>{kind === 'transferencia' ? 'Desde' : 'Depósito'}</dt>
              <dd>{nombreDeposito(warehouseId, selectedSource)}</dd>
            </div>
            {kind === 'transferencia' && (
              <div><dt>Hacia</dt><dd>{nombreDeposito(targetId, selectedTarget)}</dd></div>
            )}
            {requiresLots && lotCode && <div><dt>Lote</dt><dd>{lotLabel(lotCode)}</dd></div>}
            <div><dt>Motivo</dt><dd>{note}</dd></div>
          </dl>
          <p className="stk-aviso">
            Va a quedar en el historial con tu usuario. Si te equivocás, se corrige con un movimiento
            contrario, no se borra.
          </p>
          <div className="dx-dialogo-pie">
            <Boton disabled={busy} onClick={() => setConfirmOpen(false)}>Volver y revisar</Boton>
            <Boton variante="principal" cargando={busy} onClick={execute}>
              {kind === 'transferencia' ? 'Sí, transferir' : 'Sí, registrar salida'}
            </Boton>
          </div>
        </>
      ) : (
        <form className="stk-form" onSubmit={handleSubmit}>
          <Vistas opciones={kinds} valor={kind} onCambiar={cambiarTipo} etiqueta="Tipo de operación" />
          <div className="stk-pares">
            <Campo
              etiqueta="Buscar material o producto"
              type="search"
              value={itemSearch}
              onChange={(event) => setItemSearch(event.target.value)}
              placeholder="Nombre, código o código de barras"
              ayuda="Se muestran hasta 30 resultados."
            />
            <Campo
              etiqueta="Material o producto *"
              como="select"
              required
              value={itemId}
              error={itemsQuery.error ? friendlyError(itemsQuery.error) : undefined}
              onChange={(event) => {
                setItemId(event.target.value);
                setSelectedItem(items.find((item) => item.id === event.target.value) ?? null);
                setLotCode('');
                setExpiresOn('');
              }}
            >
              <option value="">Seleccionar</option>
              {visibleItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.name} ({item.unit_symbol})
                </option>
              ))}
            </Campo>
          </div>

          <Campo
            etiqueta="Buscar depósito"
            type="search"
            value={warehouseSearch}
            onChange={(event) => setWarehouseSearch(event.target.value)}
            placeholder="Nombre o código del depósito"
          />
          <div className="stk-pares">
            <Campo
              etiqueta={kind === 'transferencia' ? 'Depósito origen *' : 'Depósito *'}
              como="select"
              required
              value={warehouseId}
              error={warehousesQuery.error ? friendlyError(warehousesQuery.error) : undefined}
              onChange={(event) => {
                setWarehouseId(event.target.value);
                setSelectedSource(warehouses.find((entry) => entry.id === event.target.value) ?? null);
                setLotCode('');
                setExpiresOn('');
              }}
            >
              <option value="">Seleccionar</option>
              {visibleWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name} ({warehouse.code})
                </option>
              ))}
            </Campo>
            {kind === 'transferencia' && (
              <Campo
                etiqueta="Depósito destino *"
                como="select"
                required
                value={targetId}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setSelectedTarget(warehouses.find((entry) => entry.id === event.target.value) ?? null);
                }}
              >
                <option value="">Seleccionar</option>
                {visibleWarehouses.filter((warehouse) => warehouse.id !== warehouseId)
                  .map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name} ({warehouse.code})
                    </option>
                  ))}
              </Campo>
            )}
          </div>

          {requiresLots && (kind === 'ingreso' ? (
            <div className="stk-pares">
              <Campo
                etiqueta="Código del lote *"
                required
                maxLength={80}
                value={lotCode}
                onChange={(event) => {
                  setLotCode(event.target.value);
                  setExpiresOn('');
                }}
                placeholder="Ej.: LOTE-2026-01"
                list="stock-known-lots"
                ayuda={chosenLot
                  ? `Lote existente: conserva su vencimiento (${chosenLot.expires_on ? dateEs(chosenLot.expires_on) : 'sin vencimiento'}).`
                  : undefined}
              />
              <datalist id="stock-known-lots">
                {(lotsQuery.data ?? [])
                  .filter((lot) => !hasInternalId(lot.code))
                  .map((lot) => (
                    <option value={lot.code} key={lot.id} />
                  ))}
              </datalist>
              <Campo
                etiqueta="Vencimiento del lote (opcional)"
                type="date"
                value={chosenLot ? chosenLot.expires_on ?? '' : expiresOn}
                disabled={Boolean(chosenLot)}
                onChange={(event) => setExpiresOn(event.target.value)}
              />
            </div>
          ) : (
            <Campo
              etiqueta="Lote de origen *"
              como="select"
              required
              value={lotCode}
              onChange={(event) => setLotCode(event.target.value)}
              ayuda={warehouseId && !lotsQuery.isPending && availableLots.length === 0
                ? 'Este depósito no tiene existencias por lote de este material.' : undefined}
            >
              <option value="">Seleccionar lote</option>
              {availableLots.map((lot) => (
                <option key={lot.id} value={lot.code}>
                  {lotLabel(lot.code)} · {formatQuantity(lot.available)} disponibles
                  {lot.expires_on ? ` · vence ${dateEs(lot.expires_on)}` : ''}
                </option>
              ))}
            </Campo>
          ))}
          {requiresLots && lotsQuery.error && <p className="stk-error">{friendlyError(lotsQuery.error)}</p>}

          <Campo
            etiqueta="Cantidad *"
            type="number"
            required
            min="0.000001"
            step="0.000001"
            max="999999999999.999999"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            placeholder="Ej.: 10"
          />
          <Campo
            etiqueta="Motivo *"
            como="textarea"
            required
            minLength={3}
            maxLength={500}
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={kind === 'ingreso'
              ? 'Ej.: Conteo inicial'
              : kind === 'egreso'
                ? 'Ej.: Rotura o descarte'
                : 'Ej.: Reubicación entre depósitos'}
          />

          {error && (
            <>
              <p role="alert" className="stk-error">
                {error}. Si hubo un corte de red, revisá el historial antes de cambiar
                los datos; reintentar tal cual usa la misma solicitud.
              </p>
              <Boton
                variante="texto"
                onClick={() => {
                  requestId.current = newRequestId();
                  setError('');
                }}
              >
                Ya revisé el historial: iniciar una solicitud nueva
              </Boton>
            </>
          )}
          {message && <p role="status" className="stk-aviso">{message}</p>}

          <div className="dx-dialogo-pie">
            <Boton disabled={busy} onClick={cerrar}>Cerrar</Boton>
            <Boton type="submit" variante="principal" cargando={busy} disabled={esperandoLotes}>
              {kind === 'transferencia' ? 'Revisar transferencia'
                : kind === 'egreso' ? 'Revisar salida' : 'Registrar entrada'}
            </Boton>
          </div>
        </form>
      )}
    </Dialogo>
  );
}
