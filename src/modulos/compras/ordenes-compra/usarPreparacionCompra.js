import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero } from '../../../compartido/utilidades/formato';
import { LINE_LIMITS } from '../../../compartido/utilidades/limits';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { getReplenishmentForecast } from '../../produccion/reposicion/replenishment';
import { convertPurchaseRequest, getPurchaseRequest } from '../pedidos-internos/purchaseRequests';
import {
  createPurchaseOrder,
  getPurchaseSuggestion,
  getSupplier,
  listPurchaseSuppliersForItems,
  listSupplierQuotes,
  listSuppliers,
} from '../compartido/purchases';

/*
 * Borrador de una orden nueva. Vive en la pantalla para que cerrar el diálogo no lo pierda.
 * También lee los enlaces que la preparan (?new=1, ?supplier=, ?item=, ?quantity=, ?request=).
 */
export default function usePreparacionCompra({ params, setParams, refresh }) {
  const { activeCompanyId, user, can } = useAuth();
  const queryClient = useQueryClient();
  const suggestedItem = params.get('item');
  const suggestedSupplier = params.get('supplier');
  const suggestedQuantity = params.get('quantity');
  const loadedSuggestion = useRef('');
  const mayBuy = can('compras_ordenes', 'crear');
  // El pronóstico lo exige el servidor con el módulo completo de Compras (pasa a Producción en 047).
  const canForecast = can('produccion_reposicion', 'ver') && can('stock_saldos', 'ver');
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [note, setNote] = useState('');
  const [choosingSupplier, setChoosingSupplier] = useState(false);
  const [loadingSuggested, setLoadingSuggested] = useState(false);
  const [lines, setLines] = useState([]);
  const [requestInfo, setRequestInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const purchaseRequestRef = useRef({ fingerprint: null, id: crypto.randomUUID() });
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const supplierTerm = useDebouncedValue(supplierSearch);

  function clear() {
    setSupplierId('');
    setSelectedSupplier(null);
    setSupplierSearch('');
    setLines([]);
    setNote('');
    setRequestInfo(null);
    setReview(false);
    setError('');
  }

  useEffect(() => {
    purchaseRequestRef.current = { fingerprint: null, id: crypto.randomUUID() };
    setOpen(false);
    clear();
  }, [activeCompanyId]);

  const suppliersQuery = useQuery({
    queryKey: ['purchase-suppliers', user?.id, activeCompanyId, supplierTerm],
    queryFn: () => listSuppliers(activeCompanyId, supplierTerm),
    enabled: Boolean(activeCompanyId && open),
  });
  const selectedItemIds = [...new Set(lines.map((line) => line.item_id).filter(Boolean))];
  const supplierQuotesQuery = useQuery({
    queryKey: ['purchase-providers-for-items', user?.id, activeCompanyId, [...selectedItemIds].sort().join(',')],
    queryFn: () => listPurchaseSuppliersForItems(activeCompanyId, selectedItemIds),
    enabled: Boolean(activeCompanyId && !supplierId && selectedItemIds.length),
  });

  // Con proveedor elegido, todos los precios salen de sus cotizaciones en una sola consulta.
  async function chooseSupplier(nextId, options) {
    if (!nextId) {
      setSupplierId('');
      setSelectedSupplier(null);
      setLines((current) => current.map((line) => ({ ...line, unit_price: '' })));
      return;
    }
    setChoosingSupplier(true);
    try {
      let prices = new Map();
      if (selectedItemIds.length) {
        const quotes = (await listSupplierQuotes(activeCompanyId, nextId, null))
          .filter((row) => row.supplier_active && row.unit_cost_ars != null);
        prices = new Map(quotes.map((row) => [row.item_id, String(row.unit_cost_ars)]));
        const missing = selectedItemIds.filter((id) => !prices.has(id));
        if (missing.length) {
          throw new Error(`Falta una cotización vigente de este proveedor para ${contar(missing.length, 'material', 'materiales')} de la orden.`);
        }
      }
      setLines((current) => current.map((line) => ({
        ...line,
        unit_price: prices.get(line.item_id) ?? line.unit_price,
        item: line.item && prices.has(line.item_id)
          ? { ...line.item, supplier_unit_price: prices.get(line.item_id) }
          : line.item,
      })));
      setSupplierId(nextId);
      setSelectedSupplier(options.find((entry) => entry.id === nextId) ?? null);
    } catch (failure) {
      notifyError(failure);
    } finally {
      setChoosingSupplier(false);
    }
  }

  // Agrega los materiales a reponer de este proveedor con la cantidad sugerida y su precio vigente.
  async function addSuggested(forSupplier = supplierId, silent = false) {
    if (!forSupplier || loadingSuggested) return;
    setLoadingSuggested(true);
    try {
      const [forecast, quotes] = await Promise.all([
        getReplenishmentForecast(activeCompanyId),
        listSupplierQuotes(activeCompanyId, forSupplier, null),
      ]);
      const quoteOf = new Map(quotes.filter((row) => row.supplier_active && row.unit_cost_ars != null)
        .map((row) => [row.item_id, row]));
      const current = linesRef.current;
      const used = new Set(current.map((line) => line.item_id));
      const incoming = [];
      let withoutPrice = 0;
      forecast
        .filter((row) => row.supplier_id === forSupplier && row.alert_level !== 'ok'
          && Number(row.suggested_quantity) > 0 && !used.has(row.item_id))
        .sort((a, b) => (a.alert_level === 'critical' ? 0 : 1) - (b.alert_level === 'critical' ? 0 : 1))
        .forEach((row) => {
          const quote = quoteOf.get(row.item_id);
          if (!quote) { withoutPrice += 1; return; }
          incoming.push({
            id: crypto.randomUUID(),
            item_id: row.item_id,
            item: { id: row.item_id, code: row.item_code, name: row.item_name,
              unit_symbol: row.unit_symbol, supplier_unit_price: quote.unit_cost_ars },
            quantity: String(row.suggested_quantity),
            unit_price: String(quote.unit_cost_ars),
          });
        });
      const room = Math.max(0, LINE_LIMITS.purchaseOrder - current.length);
      const accepted = incoming.slice(0, room);
      const added = accepted.length;
      setLines([...accepted, ...current]);
      if (!silent || added) {
        notifySuccess(
          added ? `${contar(added, 'material agregado', 'materiales agregados')} desde los faltantes` : 'No hay materiales para agregar',
          withoutPrice
            ? `${withoutPrice} no se agregaron porque este proveedor no tiene su cotización.`
            : added ? 'Revisá las cantidades antes de crear la orden.' : 'Este proveedor no tiene compras sugeridas pendientes.',
        );
      }
    } catch (failure) {
      notifyError(failure);
    } finally {
      setLoadingSuggested(false);
    }
  }

  // Los parámetros de la dirección solo preparan la pantalla una vez y después se limpian.
  useEffect(() => {
    if (!activeCompanyId || !mayBuy) return undefined;
    const wantsNew = params.get('new') === '1';
    const wantsSuggested = params.get('suggested') === '1';
    const fromRequest = params.get('request');
    if (!suggestedItem && !wantsNew && !fromRequest) return undefined;
    const key = `${activeCompanyId}:${suggestedItem}:${suggestedSupplier ?? ''}:${suggestedQuantity ?? ''}:${wantsNew}:${wantsSuggested}:${fromRequest ?? ''}`;
    if (loadedSuggestion.current === key) return undefined;
    loadedSuggestion.current = key;
    let mounted = true;
    (async () => {
      try {
        if (fromRequest) {
          // Pedido del equipo: se cargan las líneas del catálogo; las escritas a mano se avisan aparte.
          const request = await getPurchaseRequest(activeCompanyId, fromRequest);
          if (!mounted) return;
          if (request.status !== 'pendiente') throw new Error('Ese pedido ya fue resuelto.');
          const catalog = (request.lines ?? []).filter((line) => line.item_id);
          const skipped = (request.lines ?? []).filter((line) => !line.item_id).map((line) => line.item_name);
          setLines(catalog.map((line) => ({
            id: crypto.randomUUID(), item_id: line.item_id,
            item: { id: line.item_id, code: line.item_code, name: line.item_name, unit_symbol: line.unit_symbol },
            quantity: String(line.quantity), unit_price: '',
          })));
          setNote(`Pedido interno Nº ${request.number} (${request.requester_label})`);
          setRequestInfo({ id: request.id, number: request.number, requester: request.requester_label, skipped });
          if (skipped.length) {
            notifySuccess(
              contar(skipped.length, 'línea del pedido no se incluyó', 'líneas del pedido no se incluyeron'),
              'No están en el catálogo. Cargalas como materiales para poder comprarlas.',
            );
          }
        } else if (suggestedItem) {
          const { item, supplier, price } = await getPurchaseSuggestion(activeCompanyId, suggestedItem, suggestedSupplier);
          if (!mounted) return;
          setLines([{ id: crypto.randomUUID(), item_id: item.id,
            item: { ...item, supplier_unit_price: price },
            quantity: Number(suggestedQuantity) > 0 ? suggestedQuantity : '',
            unit_price: price == null ? '' : String(price) }]);
          setSupplierId(supplier?.active ? supplier.id : '');
          setSelectedSupplier(supplier?.active ? supplier : null);
          setNote('Compra sugerida por lo que se viene usando');
        } else if (suggestedSupplier) {
          const supplier = await getSupplier(activeCompanyId, suggestedSupplier);
          if (!mounted) return;
          if (supplier?.active) {
            setSupplierId(supplier.id);
            setSelectedSupplier(supplier);
            if (wantsSuggested) await addSuggested(supplier.id, true);
          }
        }
        if (mounted) setOpen(true);
      } catch (failure) {
        if (mounted) notifyError(failure);
      } finally {
        if (mounted) setParams((current) => {
          const next = new URLSearchParams(current);
          ['new', 'supplier', 'suggested', 'item', 'quantity', 'request'].forEach((name) => next.delete(name));
          return next;
        }, { replace: true });
      }
    })();
    // Si la carga se interrumpe (React la repite en desarrollo), la siguiente pasada debe rehacerla.
    return () => { mounted = false; loadedSuggestion.current = ''; };
  }, [activeCompanyId, suggestedItem, suggestedSupplier, suggestedQuantity, mayBuy, params.get('request')]);

  const total = lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.unit_price || 0), 0);

  // «Revisar» valida y muestra el resumen; la creación real ocurre al confirmar.
  function goToReview(event) {
    event.preventDefault();
    if (busy) return;
    let problem = '';
    if (!supplierId || choosingSupplier) problem = 'Elegí el proveedor de la orden.';
    else if (!lines.length) problem = 'Agregá al menos un material a la orden.';
    else if (lines.some((line) => !(Number(line.quantity) > 0) || line.unit_price === '' || Number(line.unit_price) < 0)) {
      problem = 'Revisá que todos los materiales tengan cantidad y precio.';
    }
    if (problem) {
      notifyError(new Error(problem));
      return;
    }
    setError('');
    setReview(true);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const fingerprint = JSON.stringify({ supplierId, note: note.trim(),
        lines: lines.map((line) => [line.item_id, line.quantity, line.unit_price]) });
      if (purchaseRequestRef.current.fingerprint !== fingerprint) {
        purchaseRequestRef.current = { fingerprint, id: crypto.randomUUID() };
      }
      // Con un pedido del equipo de origen, la orden y el marcado ocurren juntos en el servidor.
      if (requestInfo) {
        await convertPurchaseRequest(activeCompanyId, requestInfo.id, supplierId, note, lines,
          purchaseRequestRef.current.id);
        await queryClient.invalidateQueries({ queryKey: ['purchase-requests'] });
      } else {
        await createPurchaseOrder(activeCompanyId, supplierId, note, lines, purchaseRequestRef.current.id);
      }
      purchaseRequestRef.current = { fingerprint: null, id: crypto.randomUUID() };
      await refresh();
      notifySuccess(
        'Orden de compra creada',
        `${selectedSupplier?.name ?? 'Proveedor'} · ${contar(lines.length, 'material', 'materiales')} · ${dinero(total)}${requestInfo ? ` · pedido interno Nº ${requestInfo.number} marcado como ordenado` : ''}`,
      );
      clear();
      setOpen(false);
    } catch (failure) {
      setError(notifyError(failure));
    } finally {
      setBusy(false);
    }
  }

  const availableSuppliers = selectedItemIds.length
    ? (supplierQuotesQuery.data ?? [])
      .filter((entry) => entry.name.toLowerCase().includes(supplierSearch.toLowerCase()))
      .map((entry) => ({ ...entry, active: true }))
    : (suppliersQuery.data ?? []);
  const supplierOptions = selectedSupplier && !availableSuppliers.some((entry) => entry.id === selectedSupplier.id)
    ? [selectedSupplier, ...availableSuppliers]
    : availableSuppliers;

  return {
    companyId: activeCompanyId,
    userId: user?.id,
    canForecast,
    open,
    abrir: () => setOpen(true),
    cerrar: () => { setReview(false); setOpen(false); },
    review,
    back: () => { setError(''); setReview(false); },
    goToReview,
    submit,
    busy,
    error,
    supplierId,
    selectedSupplier,
    supplierSearch,
    setSupplierSearch,
    supplierOptions,
    supplierError: supplierQuotesQuery.error || suppliersQuery.error,
    noSupplierQuotesAll: !supplierId && selectedItemIds.length > 0 && !supplierQuotesQuery.isPending
      && !supplierQuotesQuery.error && !supplierOptions.length,
    filteringByItems: !supplierId && selectedItemIds.length > 0,
    chooseSupplier,
    choosingSupplier,
    addSuggested,
    loadingSuggested,
    lines,
    setLines,
    note,
    setNote,
    total,
    requestInfo,
    discardRequest: () => { setRequestInfo(null); setLines([]); setNote(''); },
  };
}
