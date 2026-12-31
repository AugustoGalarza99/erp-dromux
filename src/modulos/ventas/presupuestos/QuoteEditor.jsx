import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { dinero } from "../../../compartido/utilidades/formato";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { createQuote, getCompanyProfile, getQuote } from "./quotes";
import { getOrder, getQuoteSource, sueltoDe } from "../pedidos/pedidos";
import { getDiscountPolicy, getSalePrices, listCustomers, listSaleProducts } from "../compartido/sales";
import { addDays, discountOf, lineTotal, totales, unitPrice } from "./calculoPresupuesto";
import ProductosPresupuesto from "./ProductosPresupuesto";
import { hoy } from '../../../compartido/utilidades/formato';

const PASOS = ["Cliente", "Productos", "Condiciones"];
const defaultNote = "Forma de pago: a convenir.\nPlazo de entrega: a convenir.";
const nuevoInteresado = () => ({ name: "", taxId: "", email: "", phone: "", address: "" });

/*
 * Alta de un presupuesto en tres pasos, con vista previa. Queda montado aunque se cierre: lo cargado
 * no se pierde hasta crearlo.
 */
export default function QuoteEditor({ abierto, copiar, onCancel, onCreated }) {
  const { activeCompanyId, user, can } = useAuth();
  const puedeSuelto = can("ventas_productos_sueltos", "ver");
  const scope = [user?.id, activeCompanyId];
  const [paso, setPaso] = useState(0);
  const [customerId, setCustomerId] = useState("");
  const [prospect, setProspect] = useState(nuevoInteresado);
  const [validUntil, setValidUntil] = useState(() => addDays(hoy(), 15));
  const [note, setNote] = useState(defaultNote);
  const [showTax, setShowTax] = useState(true);
  const [taxIncluded, setTaxIncluded] = useState(false); // sumar el IVA al total sin discriminarlo
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [lines, setLines] = useState([]);
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const enabled = Boolean(activeCompanyId && abierto);

  // «Duplicar»: copiar es "cotizacion:<id>" o "pedido:<id>". Se toman cliente, productos y descuentos; el precio es el de hoy.
  const [copiada, setCopiada] = useState("");
  const [tipo, origenId] = (copiar ?? "").split(":");
  const copia = useQuery({
    queryKey: ["quote-copy", ...scope, copiar],
    queryFn: () => (tipo === "pedido" ? getOrder(activeCompanyId, origenId) : getQuoteSource(activeCompanyId, origenId)),
    enabled: enabled && Boolean(origenId), retry: false,
  });
  useEffect(() => {
    if (!abierto || !copiar || !copia.data || copiada === copiar) return;
    setCustomerId(copia.data.cliente_id ?? "");
    const copiables = copia.data.lineas.filter((line) => line.item_id || puedeSuelto);
    if (copiables.length < copia.data.lineas.length) {
      notifyError(new Error("Los productos sin cargar no se copiaron: tu rol no los puede vender."));
    }
    setLines(copiables.map((line) => (line.item_id ? {
      key: crypto.randomUUID(), itemId: line.item_id, quantity: String(Number(line.cantidad)),
      discount: Number(line.descuento_porcentaje) ? String(Number(line.descuento_porcentaje)) : "",
      discountReason: line.descuento_motivo ?? "",
    } : { key: crypto.randomUUID(), quantity: String(Number(line.cantidad)), suelto: sueltoDe(line) })));
    setPaso(0);
    setRequestId(crypto.randomUUID());
    setCopiada(copiar);
  }, [abierto, copiar, copia.data, copiada]);

  const customers = useQuery({ queryKey: ["sales-customers", ...scope], queryFn: () => listCustomers(activeCompanyId), enabled });
  const products = useQuery({ queryKey: ["sales-products", ...scope], queryFn: () => listSaleProducts(activeCompanyId), enabled });
  const policyQuery = useQuery({
    queryKey: ["sale-discount-policy", ...scope], queryFn: () => getDiscountPolicy(activeCompanyId),
    enabled, retry: false, staleTime: 60_000,
  });
  const policy = policyQuery.data ?? { max_discount_percent: 0, can_exceed: false };
  const canDiscount = Number(policy.max_discount_percent) > 0 || policy.can_exceed;

  const ids = lines.filter((line) => line.itemId).map((line) => line.itemId);
  const prices = useQuery({
    queryKey: ["quote-prices", ...scope, customerId, [...ids].sort().join(",")],
    queryFn: () => getSalePrices(activeCompanyId, customerId || null, ids),
    enabled: enabled && ids.length > 0 && ids.length <= 200,
    retry: false,
  });
  const priceById = useMemo(() => Object.fromEntries((prices.data ?? []).map((row) => [row.item_id, row])), [prices.data]);
  const pricesReady = prices.isSuccess && !prices.isFetching;
  const baseOf = (itemId) => (pricesReady ? priceById[itemId]?.net_price ?? null : null);
  const baseDe = (line) => (line.suelto ? Number(line.suelto.precio) || null : baseOf(line.itemId));

  const activeProducts = (products.data ?? []).filter((item) => item.active);
  const byId = Object.fromEntries(activeProducts.map((item) => [item.id, item]));

  const change = (key, patch) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
    setRequestId(crypto.randomUUID());
  };
  const add = (item) => {
    setLines((current) => [...current, { key: crypto.randomUUID(), itemId: item.id, quantity: "1", discount: "", discountReason: "" }]);
    setRequestId(crypto.randomUUID());
  };
  const remove = (key) => {
    setLines((current) => current.filter((entry) => entry.key !== key));
    setRequestId(crypto.randomUUID());
  };

  const computed = lines.map((line) => {
    const unit = unitPrice(baseDe(line), line);
    return { line, unit, total: lineTotal(line.quantity, unit), tax: line.suelto?.impuesto_porcentaje ?? priceById[line.itemId]?.tax_percent ?? null };
  });
  const { net, breakdown, taxTotal } = totales(computed, taxIncluded);
  const total = showTax || taxIncluded ? net + taxTotal : net;

  const discountsOk = lines.every((line) => line.suelto || discountOf(line) <= Number(policy.max_discount_percent)
    || (policy.can_exceed && line.discountReason.trim().length >= 3));
  const qtyOk = lines.every((line) => /^\d{1,12}(\.\d{1,6})?$/.test(line.quantity) && Number(line.quantity) > 0);
  const customerOk = customerId || prospect.name.trim().length >= 2;
  const productsOk = lines.length > 0 && lines.length <= 200 && (!ids.length || pricesReady) && lines.every((l) => baseDe(l) != null)
    && discountsOk && qtyOk;
  const ready = productsOk && customerOk && validUntil >= hoy();
  const puedeSeguir = paso === 0 ? Boolean(customerOk) : paso === 1 ? productsOk : ready;

  function limpiar() {
    setPaso(0);
    setCustomerId("");
    setProspect(nuevoInteresado());
    setValidUntil(addDays(hoy(), 15));
    setNote(defaultNote);
    setShowTax(true);
    setTaxIncluded(false);
    setLines([]);
    setCopiada("");
    setRequestId(crypto.randomUUID());
  }

  async function submit(event) {
    event.preventDefault();
    if (!previewUrl && paso < 2) {
      if (puedeSeguir) setPaso(paso + 1);
      return;
    }
    if (!ready || busy) return;
    setBusy(true);
    try {
      const id = await createQuote(activeCompanyId, {
        customerId, ...prospect, validUntil, note, showTax, taxIncluded, lines,
      }, requestId);
      const [detail, profile] = await Promise.all([getQuote(activeCompanyId, id), getCompanyProfile(activeCompanyId)]);
      notifySuccess("Cotización creada", `Nº ${String(detail.number).padStart(5, "0")} · ${detail.customer_name}`);
      closePreview();
      limpiar();
      await onCreated(detail, profile);
    } catch (error) {
      notifyError(error);
      setRequestId(crypto.randomUUID());
    } finally {
      setBusy(false);
    }
  }

  // Vista previa: arma el mismo PDF con los datos cargados (el número y los importes definitivos los fija el servidor).
  async function openPreview() {
    setPreviewBusy(true);
    try {
      const customer = (customers.data ?? []).find((c) => c.id === customerId);
      const [profile, pdf] = await Promise.all([getCompanyProfile(activeCompanyId), import("./quotePdf")]);
      const rows = computed.map(({ line, unit, total: lineAmount, tax }, index) => {
        const item = line.suelto ? { name: line.suelto.descripcion, units: { symbol: line.suelto.unidad } } : byId[line.itemId];
        return {
          line_no: index + 1, item_code: item?.code ?? "", item_name: item?.name ?? "", unit_symbol: item?.units?.symbol ?? "",
          quantity: Number(line.quantity), list_unit_price: baseDe(line), discount_percent: discountOf(line),
          unit_price: unit, line_total: lineAmount, tax_percent: tax ?? 0,
        };
      });
      const pdfDoc = pdf.buildQuotePdf({
        preview: true, number: 0, created_at: new Date().toISOString(), valid_until: validUntil, note,
        show_tax: showTax, tax_included: taxIncluded && !showTax,
        customer_name: customer ? customer.name : prospect.name || "Cliente",
        customer_tax_id: customer ? customer.tax_id : prospect.taxId,
        customer_email: customer ? customer.email : prospect.email,
        customer_phone: customer ? customer.phone : prospect.phone,
        customer_address: customer ? customer.address : prospect.address,
        net_total: net, tax_total: taxTotal, gross_total: Math.round((net + taxTotal) * 100) / 100,
        tax_breakdown: breakdown, lines: rows,
      }, profile);
      setPreviewUrl(pdfDoc.output("bloburl"));
    } catch (error) {
      notifyError(error);
    } finally {
      setPreviewBusy(false);
    }
  }
  function closePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  }

  return (
    <>
      <Dialogo
        ancho
        abierto={abierto}
        ocupado={busy}
        pasos={PASOS}
        paso={paso}
        titulo={copiar ? "Nueva cotización (copia)" : "Nueva cotización"}
        onCerrar={onCancel}
        pie={(
          <>
            {lines.length > 0 && <p className="dx-total">Total <strong>{dinero(total)}</strong></p>}
            <Boton disabled={busy} onClick={() => (paso ? setPaso(paso - 1) : onCancel())}>{paso ? "Volver" : "Cerrar"}</Boton>
            {paso === 2 && (
              <Boton disabled={!ready || busy} cargando={previewBusy} onClick={openPreview}>
                <Eye size={16} aria-hidden="true" /> Vista previa
              </Boton>
            )}
            <Boton type="submit" form="presupuesto" variante="principal" cargando={busy} disabled={!puedeSeguir}>
              {paso === 2 ? "Crear y descargar PDF" : "Continuar"}
            </Boton>
          </>
        )}
      >
        <form id="presupuesto" onSubmit={submit}>
          {paso === 0 && (
            <div className="dx-bloque">
              <label>
                Cliente
                <select value={customerId} onChange={(event) => { setCustomerId(event.target.value); setRequestId(crypto.randomUUID()); }}>
                  <option value="">Interesado que todavía no es cliente</option>
                  {(customers.data ?? []).filter((c) => c.active).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}{c.tax_id ? ` · ${c.tax_id}` : ""}</option>
                  ))}
                </select>
              </label>
              <p className="dx-nota">Con un cliente se usa su lista de precios. Sin cliente, la lista predeterminada.</p>
              {!customerId && (
                <div className="dx-pares">
                  <label>Nombre o razón social<input required minLength={2} maxLength={160} value={prospect.name}
                    onChange={(event) => setProspect({ ...prospect, name: event.target.value })} /></label>
                  <label>CUIT / documento<input maxLength={30} value={prospect.taxId} onChange={(event) => setProspect({ ...prospect, taxId: event.target.value })} /></label>
                  <label>Correo<input type="email" maxLength={160} value={prospect.email} onChange={(event) => setProspect({ ...prospect, email: event.target.value })} /></label>
                  <label>Teléfono<input maxLength={40} value={prospect.phone} onChange={(event) => setProspect({ ...prospect, phone: event.target.value })} /></label>
                  <label>Domicilio<input maxLength={240} value={prospect.address} onChange={(event) => setProspect({ ...prospect, address: event.target.value })} /></label>
                </div>
              )}
            </div>
          )}

          {/* Se oculta en vez de desmontarse: conserva la página de la lista. */}
          <div hidden={paso !== 1}>
            {prices.error && <p role="alert" className="dx-error">{friendlyError(prices.error)}</p>}
            <ProductosPresupuesto
              lines={lines} productos={activeProducts} byId={byId} priceById={priceById} pricesReady={pricesReady}
              baseOf={baseOf} policy={policy} canDiscount={canDiscount} onAdd={add} onChange={change} onRemove={remove}
              onSuelto={puedeSuelto ? (line) => { setLines((current) => [...current, line]); setRequestId(crypto.randomUUID()); } : undefined}
            />
          </div>

          {paso === 2 && (
            <div className="dx-bloque">
              <label>Válido hasta<input type="date" required value={validUntil} min={hoy()} max={addDays(hoy(), 365)}
                onChange={(event) => setValidUntil(event.target.value)} /></label>
              <label className="dx-casilla">
                <input type="checkbox" checked={showTax}
                  onChange={(event) => { setShowTax(event.target.checked); if (event.target.checked) setTaxIncluded(false); }} />
                Mostrar el IVA discriminado en la cotización
              </label>
              <label className="dx-casilla">
                <input type="checkbox" checked={taxIncluded && !showTax} disabled={showTax}
                  onChange={(event) => setTaxIncluded(event.target.checked)} />
                Sumar el IVA al total sin mostrarlo (consumidor final)
              </label>
              <label>Observaciones y condiciones (aparecen en el PDF)
                <textarea rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <ul className="dx-renglones" aria-live="polite">
                {(showTax || taxIncluded) && (
                  <li className="dx-renglon"><div>Subtotal neto</div><span className="dx-cifra">{dinero(net)}</span></li>
                )}
                {breakdown.map((row) => (
                  <li key={row.rate} className="dx-renglon">
                    <div>IVA {row.rate.toLocaleString("es-AR")} %{taxIncluded && !showTax ? " (no se muestra en el PDF)" : ""}</div>
                    <span className="dx-cifra">{dinero(row.tax)}</span>
                  </li>
                ))}
                <li className="dx-renglon">
                  <div><strong>Total {showTax ? "con IVA" : taxIncluded ? "(IVA incluido, sin discriminar)" : "(IVA no incluido)"}</strong></div>
                  <span className="dx-cifra">{dinero(total)}</span>
                </li>
              </ul>
              <p className="dx-nota">El precio final lo confirma el sistema al crear la cotización y queda guardado con esos valores.</p>
            </div>
          )}
        </form>
      </Dialogo>

      <Dialogo
        ancho
        abierto={Boolean(previewUrl)}
        ocupado={busy}
        titulo="Vista previa de la cotización"
        descripcion="Así lo va a ver tu cliente. El número y los importes definitivos los confirma el sistema al crearlo."
        onCerrar={closePreview}
        pie={(
          <>
            <Boton disabled={busy} onClick={closePreview}>Volver a editar</Boton>
            <Boton type="submit" form="presupuesto" variante="principal" cargando={busy} disabled={!ready}>
              Crear y descargar PDF
            </Boton>
          </>
        )}
      >
        <iframe className="vta-vista-previa" title="Vista previa de la cotización en PDF" src={`${previewUrl}#navpanes=0&view=FitH`} />
      </Dialogo>
    </>
  );
}
