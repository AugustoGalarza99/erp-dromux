import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { cantidad } from "../../../compartido/utilidades/formato";
import { lotLabel } from "../../../compartido/utilidades/display";
import { listStockLots } from "../../stock/compartido/stock";
import { issueProductionMaterial, listProductionBalances } from "../compartido/production";
import { EPS } from "./situacionOrden";

const validQuantity = (value) =>
  /^\d+(?:\.\d{1,6})?$/.test(String(value)) && Number(value) > 0 && Number(value) < 1000000000000;
const vacio = () => ({
  componentId: "", warehouseId: "", lotCode: "", quantity: "", note: "Material retirado para fabricación",
});

/*
 * Entrega de un solo material: cargar y revisar. Lo pendiente se propone primero, con el depósito,
 * lote y cantidad asignados a la orden.
 */
export default function EntregarMaterial({
  orden, items, warehouses, allocations, neto, completa, companyId, pedir, onCerrar, onListo,
}) {
  const [entrega, setEntrega] = useState(vacio);
  const [busqueda, setBusqueda] = useState("");
  const [revisando, setRevisando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const formula = orden.formula_snapshot ?? [];
  const elegido = items.find((item) => item.id === entrega.componentId);
  const faltaDe = (id) => {
    const linea = formula.find((entry) => entry.component_id === id);
    return Math.max(0, Number(linea?.quantity ?? 0) - Number(neto.get(id) ?? 0));
  };

  const posibles = items.filter(
    (item) => ["materia_prima", "semielaborado", "insumo"].includes(item.item_type)
      && item.active !== false
      && (completa || neto.has(item.id) || formula.some((linea) => linea.component_id === item.id)),
  );
  const opciones = posibles
    .filter((item) => `${item.code} ${item.name}`.toLowerCase().includes(busqueda.toLowerCase()))
    .sort((a, b) => Number(faltaDe(b.id) > EPS) - Number(faltaDe(a.id) > EPS) || a.name.localeCompare(b.name, "es"));
  if (elegido && !opciones.some((item) => item.id === elegido.id)) opciones.unshift(elegido);

  const saldos = useQuery({
    queryKey: ["job-material-balance", companyId, entrega.componentId],
    queryFn: () => listProductionBalances(companyId, [entrega.componentId]),
    enabled: Boolean(companyId && entrega.componentId),
  });
  const lotes = useQuery({
    queryKey: ["job-material-lots", companyId, entrega.componentId, entrega.warehouseId],
    queryFn: () => listStockLots(companyId, entrega.componentId, entrega.warehouseId),
    enabled: Boolean(companyId && elegido?.track_lots && entrega.warehouseId),
  });
  const disponible = elegido?.infinite_stock
    ? Infinity
    : elegido?.track_lots
      ? Number((lotes.data ?? []).find((lot) => lot.code === entrega.lotCode)?.available ?? 0)
      : Number((saldos.data ?? []).find((fila) => fila.warehouse_id === entrega.warehouseId)?.quantity ?? 0);

  function elegir(id) {
    const falta = faltaDe(id);
    const sugerido = allocations.find((entry) => entry.component_id === id);
    setEntrega((actual) => ({
      ...actual,
      componentId: id,
      warehouseId: sugerido?.warehouse_id ?? "",
      lotCode: sugerido?.lot_code ?? "",
      quantity: falta > EPS
        ? String(Number(Math.min(falta, Number(sugerido?.quantity ?? falta)).toFixed(6)))
        : "",
    }));
  }

  const listo = Boolean(entrega.componentId && entrega.warehouseId)
    && validQuantity(entrega.quantity)
    && entrega.note.trim().length >= 3
    && (elegido?.infinite_stock || Number(entrega.quantity) <= disponible)
    && (!elegido?.track_lots || Boolean(entrega.lotCode));
  const unidad = elegido?.units?.symbol ?? "";
  const deposito = warehouses.find((entry) => entry.id === entrega.warehouseId)?.name ?? "";

  async function confirmar() {
    if (ocupado || !listo) return;
    setOcupado(true);
    try {
      await issueProductionMaterial(companyId, orden.id, entrega, pedir("entrega", JSON.stringify(entrega)));
      pedir("entrega");
      await onListo();
      notifySuccess("Material entregado", "Se descontó del stock y quedó asociado a esta orden.");
      onCerrar();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      titulo={`Entregar un material · OF ${orden.number}`}
      descripcion="La entrega descuenta stock y se suma a lo entregado a la orden."
      ocupado={ocupado}
      onCerrar={onCerrar}
    >
      {!revisando ? (
        <form onSubmit={(event) => { event.preventDefault(); if (listo) setRevisando(true); }}>
          {posibles.length > 8 && (
            <label>
              Buscar material
              <input type="search" value={busqueda} placeholder="Nombre o código"
                onChange={(event) => setBusqueda(event.target.value)} />
            </label>
          )}
          <label>
            Material
            <select required value={entrega.componentId} onChange={(event) => elegir(event.target.value)}>
              <option value="">Elegir…</option>
              {opciones.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.code} · {item.name}
                  {faltaDe(item.id) > EPS ? ` (faltan ${cantidad(faltaDe(item.id).toFixed(6))} ${item.units?.symbol ?? ""})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Depósito de origen
            <select required value={entrega.warehouseId}
              onChange={(event) => setEntrega({ ...entrega, warehouseId: event.target.value, lotCode: "" })}>
              <option value="">Elegir…</option>
              {warehouses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          {elegido?.track_lots && (
            <label>
              Lote de origen
              <select required value={entrega.lotCode}
                onChange={(event) => setEntrega({ ...entrega, lotCode: event.target.value })}>
                <option value="">Elegir…</option>
                {(lotes.data ?? []).filter((lot) => Number(lot.available) > 0).map((lot) => (
                  <option key={lot.id} value={lot.code}>
                    {lotLabel(lot.code)} · {cantidad(lot.available)} disponibles
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Cantidad entregada {unidad && `(${unidad})`}
            <input required type="number" min="0.000001" step="0.000001" value={entrega.quantity}
              onChange={(event) => setEntrega({ ...entrega, quantity: event.target.value })} />
          </label>
          {elegido && entrega.warehouseId && (
            <p className={Number(entrega.quantity) > disponible ? "orden-error" : "dx-nota"} role="status">
              {elegido.infinite_stock
                ? "Stock infinito"
                : `Disponible: ${cantidad(disponible.toFixed(6))} ${unidad}`}
              {Number(entrega.quantity) > disponible && " · no alcanza"}
            </p>
          )}
          <label>
            Motivo o detalle
            <input required minLength={3} maxLength={300} value={entrega.note}
              onChange={(event) => setEntrega({ ...entrega, note: event.target.value })} />
          </label>
          {(saldos.error || lotes.error) && (
            <p role="alert" className="orden-error">{friendlyError(saldos.error || lotes.error)}</p>
          )}
          <div className="dx-dialogo-pie">
            <Boton onClick={onCerrar}>Volver</Boton>
            <Boton type="submit" variante="principal" disabled={!listo}>Revisar</Boton>
          </div>
        </form>
      ) : (
        <>
          <p>
            Se descontarán <strong>{cantidad(entrega.quantity)} {unidad}</strong> de{" "}
            <strong>{elegido?.name}</strong> del depósito {deposito}
            {entrega.lotCode && `, lote ${lotLabel(entrega.lotCode)}`}.
          </p>
          <div className="dx-dialogo-pie">
            <Boton disabled={ocupado} onClick={() => setRevisando(false)}>Volver a editar</Boton>
            <Boton variante="principal" cargando={ocupado} onClick={confirmar}>Confirmar y descontar stock</Boton>
          </div>
        </>
      )}
    </Dialogo>
  );
}
