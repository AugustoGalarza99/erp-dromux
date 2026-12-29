import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Paginas from "../../../compartido/componentes/Paginas";
import { usePagedList } from "../../../compartido/componentes/ListPager";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { parseAmount, parsePriceRows } from "../compartido/pricing";
import { dateEs } from "../../../compartido/utilidades/display";
import { bulkPriceChange, importPriceRows, listPriceHistory } from "./priceLists";
import { dinero } from '../../../compartido/utilidades/formato';

const newId = () => crypto.randomUUID();

/* Tabla de cambios (antes → después) con paginación, para vistas previas de 200+ filas. */
function ChangesTable({ rows, currency }) {
  const pager = usePagedList(rows, { pageSize: 10 });
  if (!rows.length) return <p className="dx-nota">No hay cambios de precio para mostrar.</p>;
  return (
    <>
      <div className="dx-tabla-marco">
        <table className="dx-tabla">
          <thead><tr><th>Producto</th><th className="num">Antes</th><th className="num">Después</th></tr></thead>
          <tbody>
            {pager.visible.map((row) => (
              <tr key={row.item_id}>
                <td ><strong>{row.name ?? row.code}</strong><small className="dx-sub">{row.code}</small></td>
                <td className="num" data-titulo="Antes">{dinero(row.old_price, { moneda: currency })}</td>
                <td className="num" data-titulo="Después"><strong>{dinero(row.new_price, { moneda: currency })}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Paginas pagina={pager.page} total={rows.length} porPagina={10} onCambiar={pager.setPage} nombre={["cambio", "cambios"]} />
    </>
  );
}

function Summary({ items }) {
  return (
    <dl className="vta-hechos">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

/* Subir o bajar toda la lista un porcentaje, o recalcular desde el costo vigente. Siempre con vista previa. */
export function BulkDialog({ open, list, conCostos, onClose, onApplied }) {
  const { activeCompanyId } = useAuth();
  const [mode, setMode] = useState("porcentaje");
  const [pct, setPct] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(newId());

  useEffect(() => {
    if (!open) return;
    setMode("porcentaje"); setPct(""); setReason(""); setPreview(null); setConfirming(false);
    requestId.current = newId();
  }, [open]);

  const reset = () => { setPreview(null); setConfirming(false); requestId.current = newId(); };
  const percentValue = parseAmount(pct);
  const ready = mode === "recalculo" || (percentValue != null && percentValue > -100 && percentValue <= 1000 && percentValue !== 0);

  async function run(apply) {
    setBusy(true);
    try {
      const result = await bulkPriceChange(activeCompanyId, list.id, {
        mode, percent: percentValue, apply, reason, requestId: requestId.current,
      });
      if (apply) {
        notifySuccess("Precios actualizados", `${result.changed} producto${result.changed === 1 ? "" : "s"} en ${list.name}`);
        await onApplied();
        onClose();
      } else {
        setPreview(result);
      }
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo ancho abierto={open} ocupado={busy} onCerrar={onClose} titulo="Cambio masivo de precios"
      descripcion={list ? `Lista ${list.name}. Primero ves cuánto cambia cada producto; recién después se aplica.` : ""}>
      <div className="dx-bloque">
        <fieldset className="vta-grupo">
          <legend>¿Qué querés hacer?</legend>
          <label className="dx-casilla"><input type="radio" name="bulk-mode" checked={mode === "porcentaje"}
            onChange={() => { setMode("porcentaje"); reset(); }} />
            Subir o bajar todos los precios un porcentaje</label>
          {conCostos && (
            <label className="dx-casilla"><input type="radio" name="bulk-mode" checked={mode === "recalculo"}
              onChange={() => { setMode("recalculo"); reset(); }} />
              Recalcular desde el costo vigente (productos con margen o recargo)</label>
          )}
        </fieldset>
        {mode === "porcentaje" && (
          <label>Porcentaje (usá negativo para bajar)
            <input inputMode="decimal" value={pct} placeholder="Ej.: 8 o -5" aria-label="Porcentaje de cambio"
              onChange={(event) => { setPct(event.target.value); reset(); }} />
          </label>
        )}
        {mode === "porcentaje" && <p className="dx-nota">Los productos afectados pasan a precio fijo con el nuevo valor.</p>}
        <label>Motivo (opcional)
          <input maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ej.: aumento general de noviembre" />
        </label>

        {preview && (
          <>
            <Summary items={[
              ["Productos con precio", preview.total], ["Cambiarían", preview.changed],
              ...(mode === "recalculo" ? [["Omitidos (sin costo o precio fijo)", preview.skipped]] : []),
            ]} />
            <ChangesTable rows={preview.sample ?? []} currency={list?.currency} />
            {preview.changed > (preview.sample?.length ?? 0) && (
              <p className="dx-nota">Se muestran los primeros {preview.sample.length}; el cambio alcanza a {preview.changed}.</p>
            )}
          </>
        )}

        {confirming ? (
          <div className="vta-confirmar" role="alertdialog" aria-label="Confirmar cambio masivo">
            <p><strong>Se van a modificar {preview.changed} precios de la lista {list.name}.</strong> El cambio queda en el historial.</p>
            <div className="dx-dialogo-pie">
              <button type="button" className="dx-boton" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
              <button type="button" className="dx-boton principal" disabled={busy} onClick={() => run(true)}>
                {busy ? "Aplicando…" : "Sí, aplicar cambios"}
              </button>
            </div>
          </div>
        ) : (
          <div className="dx-dialogo-pie">
            <button type="button" className="dx-boton" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="button" className="dx-boton" disabled={busy || !ready} onClick={() => run(false)}>
              {busy && !preview ? "Calculando…" : "Ver vista previa"}
            </button>
            <button type="button" className="dx-boton principal" disabled={busy || !preview || preview.changed === 0}
              onClick={() => setConfirming(true)}>
              Aplicar cambios
            </button>
          </div>
        )}
      </div>
    </Dialogo>
  );
}

const CHUNK = 500;
const MAX_ROWS = 5000;

/* Importar precios netos (sin IVA) pegando dos columnas —código y precio— desde una planilla. */
export function ImportDialog({ open, list, onClose, onApplied }) {
  const { activeCompanyId } = useAuth();
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = useRef([]);

  useEffect(() => {
    if (!open) return;
    setText(""); setReason(""); setPreview(null); setConfirming(false); ids.current = [];
  }, [open]);

  const parsed = parsePriceRows(text);
  const tooMany = parsed.rows.length > MAX_ROWS;
  const chunks = [];
  for (let i = 0; i < parsed.rows.length && i < MAX_ROWS; i += CHUNK) chunks.push(parsed.rows.slice(i, i + CHUNK));

  async function readFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) { notifyError(new Error("El archivo es demasiado grande (máximo 2 MB).")); return; }
    setText(await file.text());
    setPreview(null);
    event.target.value = "";
  }

  async function run(apply) {
    setBusy(true);
    try {
      if (!apply || ids.current.length !== chunks.length) ids.current = chunks.map(newId);
      const total = { matched: 0, changed: 0, unchanged: 0, unmatched: [], invalid: [], sample: [] };
      for (let i = 0; i < chunks.length; i += 1) {
        const result = await importPriceRows(activeCompanyId, list.id, chunks[i], {
          apply, reason, requestId: ids.current[i],
        });
        total.matched += result.matched; total.changed += result.changed; total.unchanged += result.unchanged;
        total.unmatched.push(...result.unmatched); total.invalid.push(...result.invalid);
        total.sample.push(...(result.sample ?? []).map((row) => ({ ...row, name: row.code })));
      }
      if (apply) {
        notifySuccess("Precios importados", `${total.changed} actualizado${total.changed === 1 ? "" : "s"} en ${list.name}`);
        await onApplied();
        onClose();
      } else {
        setPreview(total);
      }
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <Dialogo ancho abierto={open} ocupado={busy} onCerrar={onClose} titulo="Importar precios desde una planilla"
      descripcion={list ? `Lista ${list.name}. Los productos se reconocen por su código; los precios van sin IVA.` : ""}>
      <div className="dx-bloque">
        <p className="dx-nota">
          En Excel copiá las columnas <strong>Código</strong> y <strong>Precio sin IVA</strong> y pegalas acá, o guardá la hoja como CSV y elegí el archivo.
          Acepta formato argentino (16.500,50).
        </p>
        <label>Datos pegados
          <textarea rows={6} value={text} aria-label="Datos de la planilla" placeholder={"000001\t4056,25\n000002\t5569,12"}
            onChange={(event) => { setText(event.target.value); setPreview(null); }} />
        </label>
        <label>…o un archivo CSV / texto
          <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={readFile} />
        </label>
        <label>Motivo (opcional)
          <input maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ej.: lista nueva del proveedor" />
        </label>
        {text.trim() && (
          <p className="dx-nota" aria-live="polite">
            Se leyeron <strong>{parsed.rows.length}</strong> filas válidas
            {parsed.invalid.length ? ` y ${parsed.invalid.length} con errores` : ""}.
            {tooMany && ` Solo se importan las primeras ${MAX_ROWS}.`}
          </p>
        )}
        {preview && (
          <>
            <Summary items={[
              ["Productos encontrados", preview.matched], ["Cambiarían", preview.changed], ["Sin cambios", preview.unchanged],
              ["Código no encontrado", preview.unmatched.length], ["Filas inválidas", preview.invalid.length + parsed.invalid.length],
            ]} />
            {(preview.unmatched.length > 0 || parsed.invalid.length > 0) && (
              <details className="dx-plegable">
                <summary>Ver códigos no encontrados y filas con errores</summary>
                <p className="dx-nota">No encontrados: {preview.unmatched.slice(0, 50).join(", ") || "ninguno"}.</p>
                <p className="dx-nota">Con errores: {[...parsed.invalid, ...preview.invalid].slice(0, 50).join(" · ") || "ninguna"}.</p>
              </details>
            )}
            <ChangesTable rows={preview.sample} currency={list?.currency} />
          </>
        )}
        {confirming ? (
          <div className="vta-confirmar" role="alertdialog" aria-label="Confirmar importación">
            <p><strong>Se van a actualizar {preview.changed} precios de la lista {list.name}.</strong> El cambio queda en el historial.</p>
            <div className="dx-dialogo-pie">
              <button type="button" className="dx-boton" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
              <button type="button" className="dx-boton principal" disabled={busy} onClick={() => run(true)}>
                {busy ? "Importando…" : "Sí, importar"}
              </button>
            </div>
          </div>
        ) : (
          <div className="dx-dialogo-pie">
            <button type="button" className="dx-boton" onClick={onClose} disabled={busy}>Cancelar</button>
            <button type="button" className="dx-boton" disabled={busy || !parsed.rows.length} onClick={() => run(false)}>
              {busy && !preview ? "Revisando…" : "Revisar antes de importar"}
            </button>
            <button type="button" className="dx-boton principal" disabled={busy || !preview || preview.changed === 0}
              onClick={() => setConfirming(true)}>
              Importar
            </button>
          </div>
        )}
      </div>
    </Dialogo>
  );
}

const sourceText = { manual: "Manual", masivo: "Cambio masivo", recalculo: "Recálculo", importacion: "Importación", quitado: "Quitado" };

/* Quién cambió qué precio y cuándo (muestra costos: exige ese permiso). */
export function HistoryDialog({ open, list, onClose }) {
  const { activeCompanyId, user } = useAuth();
  const [page, setPage] = useState(0);
  useEffect(() => { if (open) setPage(0); }, [open, list?.id]);
  const query = useQuery({
    queryKey: ["price-history", user?.id, activeCompanyId, list?.id, page],
    queryFn: () => listPriceHistory(activeCompanyId, list.id, null, page),
    enabled: open && Boolean(list),
  });
  const rows = query.data ?? [];
  const total = Number(rows[0]?.total_count ?? 0);

  return (
    <Dialogo ancho abierto={open} onCerrar={onClose} titulo="Historial de precios"
      descripcion={list ? `Lista ${list.name}: los cambios más recientes primero.` : ""}>
      <div className="dx-bloque">
        {query.error && <p role="alert" className="dx-error">{friendlyError(query.error)}</p>}
        {query.isPending && <p className="dx-nota">Cargando…</p>}
        {!query.isPending && !rows.length && <p className="dx-nota">Todavía no hay cambios registrados.</p>}
        {rows.length > 0 && (
          <div className="dx-tabla-marco">
            <table className="dx-tabla">
              <thead><tr><th>Fecha</th><th>Producto</th><th className="num">Antes</th><th className="num">Después</th><th>Origen</th><th>Usuario</th></tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.changed_at}-${row.item_id}-${index}`}>
                    <td data-titulo="Fecha">{dateEs(row.changed_at)}</td>
                    <td ><strong>{row.item_name}</strong><small className="dx-sub">{row.item_code}{row.reason ? ` · ${row.reason}` : ""}</small></td>
                    <td className="num" data-titulo="Antes">{dinero(row.old_net_price, { moneda: list?.currency })}</td>
                    <td className="num" data-titulo="Después">{dinero(row.new_net_price, { moneda: list?.currency })}</td>
                    <td data-titulo="Origen">{sourceText[row.source] ?? row.source}</td>
                    <td data-titulo="Usuario">{row.changed_by_label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Paginas pagina={page} total={total} porPagina={50} onCambiar={setPage} nombre={["cambio", "cambios"]} />
      </div>
    </Dialogo>
  );
}
