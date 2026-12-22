import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingDown, TrendingUp, X } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Contenido from "../../../compartido/componentes/Contenido";
import Datos from "../../../compartido/componentes/Datos";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Filtros from "../../../compartido/componentes/Filtros";
import Paginas from "../../../compartido/componentes/Paginas";
import Tabla from "../../../compartido/componentes/Tabla";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import Vacio from "../../../compartido/componentes/Vacio";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { usePagedList } from "../../../compartido/componentes/ListPager";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { dateEs } from "../../../compartido/utilidades/display";
import { porcentaje } from "../../../compartido/utilidades/formato";
import {
  getProductionOutputSummary,
  listProductionOutputByProduct,
} from "../compartido/production";
import { contar } from '../../../compartido/utilidades/plural';

/*
 * Estadística de producción: cuánto se fabricó, en base a las órdenes TERMINADAS (cantidad real obtenida),
 * por día, semana o mes y en cualquier rango de fechas. No muestra costos. Las cantidades se agrupan por
 * unidad: no se suman litros con unidades, etc. (D-006).
 */
const PAGE_SIZE = 25;
const DAY_MS = 86_400_000;

const pad = (value) => String(value).padStart(2, "0");
const ymd = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parse = (text) => new Date(`${text}T12:00:00`);
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);
const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY_MS) + 1;
const quantity = (value) =>
  Number(value ?? 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function presetRange(key) {
  const today = new Date();
  const first = (year, month) => new Date(year, month, 1, 12);
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (key) {
    case "month": return { from: ymd(first(y, m)), to: ymd(today) };
    case "lastMonth": return { from: ymd(first(y, m - 1)), to: ymd(new Date(y, m, 0, 12)) };
    case "weeks4": return { from: ymd(addDays(today, -27)), to: ymd(today) };
    case "months3": return { from: ymd(first(y, m - 2)), to: ymd(today) };
    case "year": return { from: ymd(first(y, 0)), to: ymd(today) };
    default: return null;
  }
}

const PRESETS = [
  ["month", "Este mes"],
  ["lastMonth", "Mes anterior"],
  ["weeks4", "Últimas 4 semanas"],
  ["months3", "Últimos 3 meses"],
  ["year", "Este año"],
  ["custom", "Personalizado"],
];

/* Lunes de la semana de una fecha (igual que date_trunc('week') en la base). */
function weekStart(date) {
  const back = (date.getDay() + 6) % 7;
  return addDays(date, -back);
}

function bucketStarts(from, to, bucket) {
  const out = [];
  const end = parse(to);
  if (bucket === "day") {
    for (let d = parse(from); d <= end; d = addDays(d, 1)) out.push(ymd(d));
  } else if (bucket === "week") {
    for (let d = weekStart(parse(from)); d <= end; d = addDays(d, 7)) out.push(ymd(d));
  } else {
    const start = parse(from);
    for (let d = new Date(start.getFullYear(), start.getMonth(), 1, 12); d <= end;
      d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12)) out.push(ymd(d));
  }
  return out;
}

function bucketLabel(start, bucket, short = false) {
  const date = parse(start);
  if (bucket === "month") return `${MONTHS[date.getMonth()]} ${short ? String(date.getFullYear()).slice(2) : date.getFullYear()}`;
  if (bucket === "week") return short ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}` : `Semana del ${dateEs(start).slice(0, 5)}`;
  return short ? `${pad(date.getDate())}/${pad(date.getMonth() + 1)}` : dateEs(start);
}

const missingMigration = (error) =>
  /Could not find the function|PGRST202|42883/i.test(`${error?.code ?? ""} ${error?.message ?? ""}`);

function errorText(error) {
  return missingMigration(error)
    ? "Esta estadística necesita la migración 043 en la base. Pedile al administrador técnico que la aplique."
    : friendlyError(error);
}

function totalsByUnit(rows) {
  const map = new Map();
  for (const row of rows ?? []) {
    const current = map.get(row.unit_symbol) ?? { unit: row.unit_symbol, orders: 0, actual: 0, expected: 0 };
    current.orders += Number(row.orders);
    current.actual += Number(row.actual_quantity);
    current.expected += Number(row.expected_quantity);
    map.set(row.unit_symbol, current);
  }
  return [...map.values()].sort((a, b) => b.actual - a.actual);
}

function Delta({ now, before }) {
  if (!before) return <p className="dx-nota">Sin producción en el período anterior para comparar.</p>;
  const change = ((now - before) / before) * 100;
  const Icon = change >= 0 ? TrendingUp : TrendingDown;
  return (
    <p className={change >= 0 ? "rep-sube" : "rep-baja"}>
      <Icon size={14} aria-hidden="true" /> {change >= 0 ? "+" : ""}{porcentaje(change, { decimales: 1 })} producido respecto del período anterior
    </p>
  );
}

export default function ProductionStatsPage() {
  const { activeCompanyId, user, can } = useAuth();
  const enabled = Boolean(activeCompanyId) && can("produccion_estadistica", "ver");
  const scope = [user?.id, activeCompanyId];
  const initial = presetRange("month");

  const [preset, setPreset] = useState("month");
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [bucketChoice, setBucketChoice] = useState("auto");
  const [unit, setUnit] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [product, setProduct] = useState(null);

  const days = daysBetween(from, to);
  const rangeOk = days >= 1 && days <= 3660;
  const autoBucket = days <= 31 ? "day" : days <= 120 ? "week" : "month";
  let bucket = bucketChoice === "auto" ? autoBucket : bucketChoice;
  if (bucket === "day" && days > 366) bucket = "week";

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchText); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);
  useEffect(() => setPage(0), [from, to]);

  function choosePreset(key) {
    setPreset(key);
    const range = presetRange(key);
    if (range) { setFrom(range.from); setTo(range.to); }
  }

  const previousTo = ymd(addDays(parse(from), -1));
  const previousFrom = ymd(addDays(parse(from), -days));

  const series = useQuery({
    queryKey: ["production-stats", ...scope, from, to, bucket, product?.id ?? ""],
    queryFn: () => getProductionOutputSummary(activeCompanyId, { from, to, bucket, productId: product?.id }),
    enabled: enabled && rangeOk,
    staleTime: 60_000,
  });
  const previous = useQuery({
    queryKey: ["production-stats-prev", ...scope, previousFrom, previousTo, product?.id ?? ""],
    queryFn: () => getProductionOutputSummary(activeCompanyId, {
      from: previousFrom, to: previousTo, bucket: "month", productId: product?.id,
    }),
    enabled: enabled && rangeOk,
    staleTime: 60_000,
  });
  const products = useQuery({
    queryKey: ["production-stats-products", ...scope, from, to, search, page],
    queryFn: () => listProductionOutputByProduct(activeCompanyId, { from, to, search, page, pageSize: PAGE_SIZE }),
    enabled: enabled && rangeOk,
    staleTime: 60_000,
    placeholderData: (old) => old,
  });

  const totals = useMemo(() => totalsByUnit(series.data), [series.data]);
  const previousTotals = useMemo(() => totalsByUnit(previous.data), [previous.data]);
  const activeUnit = totals.find((entry) => entry.unit === unit)?.unit ?? totals[0]?.unit ?? "";
  const main = totals.find((entry) => entry.unit === activeUnit);
  const before = previousTotals.find((entry) => entry.unit === activeUnit);
  const totalOrders = totals.reduce((sum, entry) => sum + entry.orders, 0);

  const buckets = useMemo(() => {
    if (!rangeOk) return [];
    const starts = bucketStarts(from, to, bucket);
    const byStart = new Map((series.data ?? [])
      .filter((row) => row.unit_symbol === activeUnit)
      .map((row) => [row.bucket_start, row]));
    return starts.map((start) => {
      const row = byStart.get(start);
      return {
        start,
        orders: Number(row?.orders ?? 0),
        expected: Number(row?.expected_quantity ?? 0),
        actual: Number(row?.actual_quantity ?? 0),
      };
    });
  }, [series.data, activeUnit, from, to, bucket, rangeOk]);
  const peak = Math.max(0, ...buckets.map((entry) => entry.actual));
  const average = buckets.length ? (main?.actual ?? 0) / buckets.length : 0;
  const detail = usePagedList([...buckets].reverse(), { pageSize: 24, resetKey: `${from}|${to}|${bucket}|${activeUnit}` });
  const productCount = products.data?.count ?? 0;
  const bucketNames = { day: "día", week: "semana", month: "mes" };
  const labelEvery = Math.max(1, Math.ceil(buckets.length / (typeof window !== "undefined" && window.innerWidth < 560 ? 5 : 12)));

  const difference = (entry) => {
    const diff = entry.expected ? ((entry.actual - entry.expected) / entry.expected) * 100 : null;
    if (diff == null) return "—";
    const tone = Math.abs(diff) < 0.05 ? "" : diff < 0 ? "rep-baja" : "rep-sube";
    return <span className={tone}>{diff > 0 ? "+" : ""}{porcentaje(diff, { decimales: 1 })}</span>;
  };
  const periodColumns = [
    { clave: "periodo", titulo: "Período", render: (entry) => <strong>{bucketLabel(entry.start, bucket)}</strong> },
    { clave: "orders", titulo: "Órdenes", numero: true },
    { clave: "expected", titulo: "Previsto", numero: true, render: (entry) => (entry.orders ? quantity(entry.expected) : "—") },
    { clave: "actual", titulo: "Producido", numero: true, render: (entry) => (entry.orders ? `${quantity(entry.actual)} ${activeUnit}` : "—") },
    { clave: "diff", titulo: "Diferencia", numero: true, render: difference },
  ];
  const productColumns = [
    {
      clave: "product_name",
      titulo: "Producto",
      render: (row) => <><strong>{row.product_name}</strong><span className="dx-sub">{row.product_code}</span></>,
    },
    { clave: "orders", titulo: "Órdenes", numero: true, render: (row) => Number(row.orders) },
    { clave: "expected_quantity", titulo: "Previsto", numero: true, render: (row) => `${quantity(row.expected_quantity)} ${row.unit_symbol}` },
    { clave: "actual_quantity", titulo: "Producido", numero: true, render: (row) => `${quantity(row.actual_quantity)} ${row.unit_symbol}` },
    {
      clave: "ver",
      titulo: "",
      numero: true,
      render: (row) => (
        <Boton variante="texto"
          onClick={() => { setProduct({ id: row.product_id, name: row.product_name }); setUnit(row.unit_symbol); }}>
          Ver evolución
        </Boton>
      ),
    },
  ];
  const value = (figure) => (series.isPending ? "…" : figure);

  return (
    <Contenido>
      <div className="dx-tarjeta dx-bloque">
        <Filtros
          opciones={PRESETS.map(([valor, nombre]) => ({ valor, nombre }))}
          valor={preset}
          onFiltrar={choosePreset}
        />
        <div className="rep-fechas">
          <Campo etiqueta="Desde" type="date" value={from} max={to}
            onChange={(event) => { setPreset("custom"); setFrom(event.target.value); }} />
          <Campo etiqueta="Hasta" type="date" value={to} min={from}
            onChange={(event) => { setPreset("custom"); setTo(event.target.value); }} />
          <Campo etiqueta="Agrupar por" como="select" value={bucketChoice}
            onChange={(event) => setBucketChoice(event.target.value)}>
            <option value="auto">Automático ({bucketNames[autoBucket]})</option>
            <option value="day" disabled={days > 366}>Día</option>
            <option value="week">Semana (desde el lunes)</option>
            <option value="month">Mes</option>
          </Campo>
          {totals.length > 1 && (
            <Campo etiqueta="Unidad" como="select" value={activeUnit} onChange={(event) => setUnit(event.target.value)}>
              {totals.map((entry) => <option key={entry.unit} value={entry.unit}>{entry.unit}</option>)}
            </Campo>
          )}
        </div>
      </div>

      {!rangeOk && <p role="alert" className="dx-error">Elegí un rango válido: la fecha final no puede ser anterior a la inicial ni superar 10 años.</p>}
      {product && (
        <p className="dx-grupo" role="status">
          Mostrando solo <strong>{product.name}</strong>
          <Boton onClick={() => setProduct(null)}>
            <X size={14} aria-hidden="true" /> Ver todos los productos
          </Boton>
        </p>
      )}
      {series.isError && (
        <AvisoError titulo="No se pudo calcular la producción" texto={errorText(series.error)}
          onReintentar={() => series.refetch()} />
      )}

      <Datos datos={[
        { nombre: "Órdenes terminadas", valor: value(totalOrders) },
        { nombre: `Producido${activeUnit ? ` (${activeUnit})` : ""}`, valor: value(quantity(main?.actual ?? 0)) },
        { nombre: `Promedio por ${bucketNames[bucket]}`, valor: value(quantity(average)) },
        {
          nombre: "Real contra previsto",
          valor: value(main && main.expected > 0
            ? porcentaje(((main.actual - main.expected) / main.expected) * 100, { decimales: 1 })
            : "—"),
        },
      ]} />
      {previous.isSuccess && <Delta now={main?.actual ?? 0} before={before?.actual ?? 0} />}

      <Tarjeta titulo={`Producción por ${bucketNames[bucket]}${activeUnit ? ` (${activeUnit})` : ""}`}>
        {series.isPending && <Esqueleto bloques={[true]} />}
        {!series.isPending && !totalOrders && (
          <Vacio titulo="No hay órdenes terminadas en este período" texto="Probá con otro rango." />
        )}
        {totalOrders > 0 && (
          <div className="dx-bloque">
            <ol className="rep-barras" aria-label={`Producción por ${bucketNames[bucket]}`}>
              {buckets.map((entry, index) => (
                <li key={entry.start}
                  title={`${bucketLabel(entry.start, bucket)}: ${quantity(entry.actual)} ${activeUnit} en ${contar(entry.orders, 'orden', 'órdenes')}`}>
                  <span className="rep-barra" style={{ height: `${peak ? Math.max(entry.actual ? 3 : 0, (entry.actual / peak) * 100) : 0}%` }} />
                  <small>{index % labelEvery === 0 ? bucketLabel(entry.start, bucket, true) : ""}</small>
                </li>
              ))}
            </ol>
            <Tabla clave="start" columnas={periodColumns} filas={detail.visible} porPagina={detail.size} />
            <Paginas pagina={detail.page} total={detail.total} porPagina={detail.size} onCambiar={detail.setPage}
              nombre={["período", "períodos"]} />
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo="Por producto">
        <Filtros texto={searchText} etiqueta="Buscar producto por nombre o código" onBuscar={setSearchText} />
        {products.isError && <p role="alert" className="dx-error">{errorText(products.error)}</p>}
        {products.isPending && <Esqueleto bloques={[false]} />}
        {products.isSuccess && (
          <Tabla
            clave="product_id"
            columnas={productColumns}
            filas={products.data.rows}
            porPagina={PAGE_SIZE}
            vacio={<Vacio titulo={search ? "Ningún producto coincide con la búsqueda" : "No hay producción terminada en este período"} />}
          />
        )}
        <Paginas pagina={page} total={productCount} porPagina={PAGE_SIZE} onCambiar={setPage}
          nombre={["producto", "productos"]} />
      </Tarjeta>

      <details className="dx-plegable">
        <summary>Cómo se calcula</summary>
        <p className="dx-nota">Suma la cantidad real de las órdenes terminadas según su fecha de finalización (hora de Argentina).
          «Previsto» es la salida esperada de la fórmula; «Diferencia» compara lo real contra lo previsto.
          Las semanas comienzan el lunes. Las cantidades se muestran por unidad y no se mezclan unidades distintas.
          Las órdenes canceladas o sin terminar no cuentan.</p>
      </details>
    </Contenido>
  );
}
