import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { MEDIOS_COBRO_SIMPLE } from '../../../compartido/valores';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { listProductionBalances, listProductionWarehouses } from '../../produccion/compartido/production';
import { getSalesOptions } from '../clientes/clientes';
import { isMissingFunction } from '../compartido/pricing';
import { getDiscountPolicy, getSalePrices, listCustomers, listSaleProducts, postSale } from '../compartido/sales';
import { MARCAS } from '../pedidos/estadoPedido';
import { discountOf, finalPrice, lineTotal, newLine, taxTotal, toCents } from './calculoVenta';
import RenglonVenta from './RenglonVenta';

const PASOS = ['Productos', 'Cobro', 'Revisar'];
const NOTA = 'Entrega de producto terminado';

/*
 * Alta de una venta en tres pasos. Queda montada aunque se cierre: lo cargado no se pierde.
 * La página la crea con key por empresa, así que al cambiar de empresa empieza de cero.
 */
export default function NuevaVenta({ abierto, onCerrar, onRegistrada }) {
  const { activeCompanyId, user, can, planIncluye } = useAuth();
  const client = useQueryClient();
  const [paso, setPaso] = useState(0);
  const [customerId, setCustomerId] = useState('');
  const [note, setNote] = useState(NOTA);
  const [marca, setMarca] = useState('con_factura');
  const [lines, setLines] = useState([newLine()]);
  const [busy, setBusy] = useState(false);
  const [paymentMode, setPaymentMode] = useState('pendiente');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('efectivo');
  const [accountId, setAccountId] = useState('');
  const [paymentRequestId, setPaymentRequestId] = useState(() => crypto.randomUUID());
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const conStock = planIncluye('stock');
  const puedeCobrar = can('ventas_cobranzas', 'crear');
  // Quien maneja Caja y bancos elige la cuenta; quien solo cobra, no: administración la asigna después.
  const eligeCuenta = can('finanzas', 'crear');
  const enabled = Boolean(activeCompanyId && abierto);

  const customersQuery = useQuery({
    queryKey: ['sales-customers', user?.id, activeCompanyId],
    queryFn: () => listCustomers(activeCompanyId), enabled,
  });
  const productsQuery = useQuery({
    queryKey: ['sales-products', user?.id, activeCompanyId],
    queryFn: () => listSaleProducts(activeCompanyId), enabled,
  });
  const warehousesQuery = useQuery({
    queryKey: ['sale-warehouses', user?.id, activeCompanyId],
    queryFn: () => listProductionWarehouses(activeCompanyId),
    enabled: enabled && conStock,
  });
  const accountsQuery = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: enabled && puedeCobrar && eligeCuenta && can('finanzas', 'ver'),
  });
  const paymentAccounts = (accountsQuery.data ?? []).filter((account) =>
    account.active && (paymentMethod !== 'efectivo' || account.kind === 'caja'));
  const itemIds = lines.map((line) => line.itemId).filter(Boolean);
  const balancesQuery = useQuery({
    queryKey: ['sale-balances', activeCompanyId, [...itemIds].sort().join(',')],
    queryFn: () => listProductionBalances(activeCompanyId, itemIds),
    enabled: !!(enabled && conStock && itemIds.length),
  });
  const balances = balancesQuery.data ?? [];
  const products = (productsQuery.data ?? []).filter((item) => item.active);
  const byId = Object.fromEntries(products.map((item) => [item.id, item]));
  // Precio por cliente (lista del cliente → predeterminada → precio del producto). Si la base todavía no tiene
  // las listas (migración 040), se usa el precio único del producto como antes.
  const pricesQuery = useQuery({
    queryKey: ['sale-prices', user?.id, activeCompanyId, customerId, [...itemIds].sort().join(',')],
    queryFn: () => getSalePrices(activeCompanyId, customerId, itemIds),
    enabled: !!(enabled && customerId && itemIds.length),
    retry: false,
  });
  const policyQuery = useQuery({
    queryKey: ['sale-discount-policy', user?.id, activeCompanyId],
    queryFn: () => getDiscountPolicy(activeCompanyId),
    enabled, retry: false, staleTime: 60_000,
  });
  const optionsQuery = useQuery({
    queryKey: ['sales-options', user?.id, activeCompanyId],
    queryFn: () => getSalesOptions(activeCompanyId), enabled,
  });
  const usaMarca = Boolean(optionsQuery.data?.usa_marca);
  // Con Facturación manda la marca: el Presupuesto va sin IVA.
  const sumaIva = usaMarca
    ? marca === 'con_factura' && optionsQuery.data.iva_con_factura !== false
    : Boolean(optionsQuery.data?.iva_sin_marca);
  const policy = policyQuery.data ?? { max_discount_percent: 0, can_exceed: false };
  const legacyPrices = isMissingFunction(pricesQuery.error);
  const pricesById = Object.fromEntries((pricesQuery.data ?? []).map((row) => [row.item_id, row]));
  const pricesReady = legacyPrices || (pricesQuery.isSuccess && !pricesQuery.isFetching);
  const baseOf = (itemId) => {
    if (legacyPrices) return byId[itemId]?.sale_unit_price ?? null;
    return pricesReady ? pricesById[itemId]?.net_price ?? null : null;
  };
  const discountOk = (line) => discountOf(line) <= Number(policy.max_discount_percent ?? 0)
    || (policy.can_exceed && line.discountReason.trim().length >= 3);
  const totalDe = (line) => lineTotal(line.quantity, finalPrice(baseOf(line.itemId), line));
  const neto = lines.reduce((sum, line) => sum + Number(toCents(totalDe(line))), 0) / 100;
  const iva = sumaIva
    ? taxTotal(lines.map((line) => ({ importe: totalDe(line), alicuota: pricesById[line.itemId]?.tax_percent }))) : 0;
  const total = Math.round((neto + iva) * 100) / 100;
  const totalCents = Math.round(total * 100);
  const enteredCents = /^\d+(?:\.\d{1,2})?$/.test(paymentAmount)
    ? Math.round(Number(paymentAmount) * 100) : 0;
  const paymentReady = paymentMode === 'pendiente' || (
    puedeCobrar &&
    (!eligeCuenta || !!paymentAccounts.find((entry) => entry.account_id === accountId)) &&
    totalCents > 0 && (paymentMode === 'pagado' ||
      (enteredCents > 0 && enteredCents < totalCents))
  );
  const repetidos = new Set(lines.map((line) => line.itemId)).size !== lines.length;
  const productosListos = !!customerId && !optionsQuery.isPending && !!note.trim() && lines.length > 0 && !repetidos &&
    lines.every((line) => {
      const item = byId[line.itemId];
      const available = Number(balances.find((entry) =>
        entry.item_id === line.itemId && entry.warehouse_id === line.warehouseId)?.quantity ?? 0);
      const alcanza = !conStock || (line.warehouseId &&
        (item?.infinite_stock || available >= Number(line.quantity)) &&
        (!item?.track_lots || (!!line.lotCode && Number(line.lotAvailable) >= Number(line.quantity))));
      return item && baseOf(line.itemId) != null && discountOk(line) && alcanza &&
        /^\d{1,12}(\.\d{1,6})?$/.test(line.quantity) && Number(line.quantity) > 0;
    });
  const queRevisar = conStock
    ? 'Revisá cliente, precios, cantidades, depósitos y lotes.'
    : 'Revisá cliente, precios y cantidades.';
  const ready = productosListos && paymentReady;
  const cliente = customersQuery.data?.find((customer) => customer.id === customerId);
  const cuenta = paymentAccounts.find((entry) => entry.account_id === accountId);
  const cobradoAhora = paymentMode === 'pagado' ? total : paymentMode === 'parcial' ? Number(paymentAmount) : 0;

  function changeLine(key, changes) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...changes } : line));
    setRequestId(crypto.randomUUID());
  }

  function cambiarLineas(cambio) {
    setLines(cambio);
    setRequestId(crypto.randomUUID());
  }

  async function submit(event) {
    event.preventDefault();
    if (paso === 0 && !productosListos) {
      notifyError(new Error(repetidos
        ? 'Cada producto puede figurar una sola vez por venta.'
        : queRevisar));
      return;
    }
    if (paso < 2) {
      if (paso === 1 && !paymentReady) {
        notifyError(new Error('Revisá los datos del cobro.'));
        return;
      }
      setPaso(paso + 1);
      return;
    }
    if (!ready || busy) {
      notifyError(new Error(queRevisar));
      return;
    }
    setBusy(true);
    try {
      await postSale(activeCompanyId, {
        customerId, note, paymentMode, paymentMethod, accountId,
        paymentAmount: paymentMode === 'pagado' ? (totalCents / 100).toFixed(2) : paymentAmount,
        paymentRequestId,
        marca: usaMarca ? marca : null,
        lines: lines.map((line) => ({
          ...line,
          price: finalPrice(baseOf(line.itemId), line),
        })),
      }, requestId);
      setRequestId(crypto.randomUUID());
      setPaymentRequestId(crypto.randomUUID());
      setPaymentMode('pendiente');
      setPaymentAmount('');
      setAccountId('');
      setLines([newLine()]);
      setNote(NOTA);
      setMarca('con_factura');
      setPaso(0);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['sales-history', user?.id, activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['sale-balances', activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['sale-lots', activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['stock'] }),
        client.invalidateQueries({ queryKey: ['deudores'] }),
        client.invalidateQueries({ queryKey: ['treasury-balances'] }),
        client.invalidateQueries({ queryKey: ['treasury-entries'] }),
        client.invalidateQueries({ queryKey: ['erp-dashboard'] }),
        client.invalidateQueries({ queryKey: ['operational-alerts'] }),
        client.invalidateQueries({ queryKey: ['production-reservations'] }),
        client.invalidateQueries({ queryKey: ['planning-availability'] }),
        client.invalidateQueries({ queryKey: ['sales-profit'] }),
        client.invalidateQueries({ queryKey: ['sales-profit-detail'] }),
        client.invalidateQueries({ queryKey: ['operational-report'] }),
      ]);
      notifySuccess('Venta registrada', [
        conStock && 'El stock se descontó.',
        paymentMode === 'pendiente' ? 'Quedó pendiente de cobro.' : 'El cobro quedó registrado.',
      ].filter(Boolean).join(' '));
      onRegistrada();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      ancho
      abierto={abierto}
      ocupado={busy}
      pasos={PASOS}
      paso={paso}
      titulo="Nueva venta"
      onCerrar={onCerrar}
      pie={(
        <>
          <p className="dx-total">{sumaIva ? 'Total con IVA' : 'Total'} <strong>{dinero(total)}</strong></p>
          <Boton disabled={busy} onClick={() => (paso ? setPaso(paso - 1) : onCerrar())}>
            {paso ? 'Volver' : 'Cerrar'}
          </Boton>
          <Boton type="submit" form="nueva-venta" variante="principal" cargando={busy}
            disabled={(paso === 0 && !productosListos) || (paso === 1 && !paymentReady) || (paso === 2 && !ready)}>
            {paso === 2 ? 'Confirmar venta' : 'Continuar'}
          </Boton>
        </>
      )}
    >
      <form id="nueva-venta" onSubmit={submit}>
        <div className="dx-bloque" hidden={paso !== 0}>
          <label>
            Cliente
            <select value={customerId} onChange={(event) => {
              setCustomerId(event.target.value);
              setRequestId(crypto.randomUUID());
            }}>
              <option value="">Seleccionar cliente…</option>
              {customersQuery.data?.filter((customer) => customer.active).map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}{customer.tax_id ? ` · ${customer.tax_id}` : ''}
                </option>
              ))}
            </select>
          </label>
          {customersQuery.isSuccess && !customersQuery.data.some((customer) => customer.active) && (
            <p className="dx-nota">Todavía no hay clientes. <Link to="/sales/customers">Crear el primero</Link></p>
          )}
          <ul className="dx-renglones holgados">
            {lines.map((line, index) => (
              <RenglonVenta
                key={line.key}
                line={line}
                numero={index + 1}
                products={products}
                item={byId[line.itemId]}
                policy={policy}
                base={baseOf(line.itemId)}
                listName={pricesById[line.itemId]?.list_name}
                tax={pricesById[line.itemId]?.tax_percent}
                sumaIva={sumaIva}
                warehouses={warehousesQuery.data ?? []}
                companyId={activeCompanyId}
                conStock={conStock}
                balance={balances.find((balance) => balance.item_id === line.itemId &&
                  balance.warehouse_id === line.warehouseId)?.quantity ?? 0}
                onChange={(changes) => changeLine(line.key, changes)}
                disabledRemove={lines.length === 1}
                onRemove={() => cambiarLineas((current) => current.filter((entry) => entry.key !== line.key))}
              />
            ))}
          </ul>
          <div className="dx-grupo">
            <Boton disabled={lines.length >= 40} onClick={() => cambiarLineas((current) => [...current, newLine()])}>
              <Plus size={16} aria-hidden="true" /> Agregar otro producto
            </Boton>
            {!customerId && itemIds.length > 0 && <span className="dx-nota">Elegí el cliente para ver los precios.</span>}
          </div>
          {usaMarca && (
            <Campo etiqueta="Esta venta" como="select" value={marca} onChange={(event) => {
              setMarca(event.target.value);
              setRequestId(crypto.randomUUID());
            }}>
              <option value="con_factura">Por facturar</option>
              <option value="presupuesto">Presupuesto (sin factura)</option>
            </Campo>
          )}
          <label>
            Observaciones
            <input minLength={3} maxLength={500} value={note}
              onChange={(event) => { setNote(event.target.value); setRequestId(crypto.randomUUID()); }} />
          </label>
        </div>

        {paso === 1 && (
          <div className="dx-bloque">
            <label>
              ¿Cómo se cobra esta venta?
              <select value={paymentMode} onChange={(event) => {
                setPaymentMode(event.target.value);
                setPaymentRequestId(crypto.randomUUID());
              }}>
                <option value="pendiente">Queda por cobrar</option>
                {puedeCobrar && <option value="parcial">Cobro una parte ahora</option>}
                {puedeCobrar && <option value="pagado">Cobro todo ahora</option>}
              </select>
            </label>
            {paymentMode !== 'pendiente' && (
              <>
                <div className="dx-pares">
                  {paymentMode === 'parcial' && (
                    <label>
                      Importe recibido
                      <input type="number" required min="0.01" step="0.01" max={(totalCents / 100).toFixed(2)}
                        value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} />
                    </label>
                  )}
                  <label>
                    Medio de pago
                    <select value={paymentMethod} onChange={(event) => {
                      setPaymentMethod(event.target.value);
                      setAccountId('');
                    }}>
                      {MEDIOS_COBRO_SIMPLE.map(([key, label]) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                  </label>
                  {eligeCuenta && (
                    <label>
                      {paymentMethod === 'efectivo' ? 'Caja que recibe el efectivo' : 'Cuenta que recibe el cobro'}
                      <select required value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                        <option value="">Seleccionar cuenta…</option>
                        {paymentAccounts.map((account) => (
                          <option key={account.account_id} value={account.account_id}>{account.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {eligeCuenta && !paymentAccounts.length && (
                  <p className="dx-nota">
                    Creá una {paymentMethod === 'efectivo' ? 'caja' : 'cuenta'} en Finanzas › Caja y bancos
                    para registrar el cobro en este paso.
                  </p>
                )}
                <p className="dx-nota">
                  {eligeCuenta ? 'El cobro queda en la cuenta elegida' : 'El cobro queda registrado en la venta'}; no hay que cargarlo otra vez.
                </p>
              </>
            )}
          </div>
        )}

        {paso === 2 && (
          <div className="dx-bloque">
            <p>
              <strong>{cliente?.name}</strong> · {contar(lines.length, 'producto', 'productos')}
              {usaMarca && ` · ${MARCAS[marca]}`} · {note}
            </p>
            <ul className="dx-renglones">
              {lines.map((line) => (
                <li key={line.key} className="dx-renglon">
                  <div>
                    {byId[line.itemId]?.name}
                    <span className="dx-sub">
                      {line.quantity} {byId[line.itemId]?.units?.symbol} × {dinero(finalPrice(baseOf(line.itemId), line))}
                    </span>
                  </div>
                  <strong className="dx-cifra">{dinero(totalDe(line))}</strong>
                </li>
              ))}
              {iva > 0 && (
                <li className="dx-renglon">
                  <div>IVA</div>
                  <strong className="dx-cifra">{dinero(iva)}</strong>
                </li>
              )}
            </ul>
            <p>
              {cobradoAhora > 0
                ? `Se cobran ${dinero(cobradoAhora)}${eligeCuenta ? ` en ${cuenta?.name ?? 'la cuenta elegida'}` : ''}.`
                : 'La venta queda por cobrar.'}
            </p>
            <p className="dx-nota">
              {conStock && 'Al confirmar se descuenta el stock. '}Si alguien cambió un precio
              mientras tanto, el sistema pide revisar antes de registrar.
            </p>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
