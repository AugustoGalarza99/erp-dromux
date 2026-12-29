import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import CashFlowChart from "./CashFlowChart";
import CashFlowSettings from "./CashFlowSettings";
import CashFlowEvolution from "./CashFlowEvolution";
import CashFlowWhatIf from "./CashFlowWhatIf";
import { AsideLists, CashCalendar, DayDetail, DayList } from "./CashFlowAgenda";
import { addDays, argentinaToday } from "../CierreCaja/cashClosingUtils";
import { formatDate, fullMoney, shortageSentence, sourceInfo } from "./cashFlowUtils";
import "../CierreCaja/FinanceCashClosings.css";
import "./FinanceCashFlow.css";

/*
 * Flujo de fondos. La pantalla solo LEE lo que calcula la base (finance_cash_flow_v1 y finance_cash_history_v1)
 * y guarda con finance_save_flow_settings_v1 y finance_save_recurring_item_v1. No se vuelve a calcular nada acá.
 */

const HORIZONS = [30, 60, 90];
const HISTORY_DAYS = 30;
const DEFAULT_SETTINGS = { reserve_ars: 0, reserve_usd: 0, include_personal: true, show_stock: false };

const VIEWS = [
  { id: "calendar", label: "Calendario" },
  { id: "list", label: "Lista por día" },
  { id: "aside", label: "Vencido y sin fecha" },
  { id: "evolution", label: "Evolución y avance" },
  { id: "whatif", label: "¿Y si…?" },
  { id: "fixed", label: "Gastos fijos y reserva" },
];

const CURRENCY_NAMES = { ARS: "Pesos", USD: "Dólares" };

export default function FinanceCashFlow() {
  const { dealershipId } = useDealership();
  const navigate = useNavigate();
  const [days, setDays] = useState(90);
  const [currency, setCurrency] = useState("ARS");
  const [view, setView] = useState("calendar");
  const [flow, setFlow] = useState(null);
  const [history, setHistory] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [scrollToDay, setScrollToDay] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    if (!dealershipId) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const today = argentinaToday();
      const [flowResult, historyResult, settingsResult] = await Promise.all([
        supabase.rpc("finance_cash_flow_v1", { p_dealership_id: dealershipId, p_days: days }),
        supabase.rpc("finance_cash_history_v1", { p_dealership_id: dealershipId, p_from: addDays(today, -HISTORY_DAYS), p_to: today }),
        supabase
          .from("finance_flow_settings")
          .select("reserve_ars, reserve_usd, include_personal, show_stock")
          .eq("dealership_id", dealershipId)
          .maybeSingle(),
      ]);
      if (request !== requestRef.current) return;
      if (flowResult.error) throw flowResult.error;
      setFlow(flowResult.data);
      // El pasado es un adorno: si falla, el gráfico se dibuja igual, solo con lo que viene.
      setHistory(historyResult.error ? null : historyResult.data);
      setSettings({ ...DEFAULT_SETTINGS, ...(settingsResult.data || {}) });
      setError("");
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(err.message || "No se pudo leer el flujo de fondos");
      toast.error(err.message || "No se pudo leer el flujo de fondos");
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [dealershipId, days]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (scrollToDay && selected) {
      document.getElementById("fin-flow-day")?.scrollIntoView({ behavior: "smooth", block: "center" });
      setScrollToDay(false);
    }
  }, [scrollToDay, selected]);

  const currencies = useMemo(() => Object.keys(flow?.currencies || {}).sort(), [flow]);
  useEffect(() => {
    if (currencies.length && !currencies.includes(currency)) setCurrency(currencies[0]);
  }, [currencies, currency]);

  const data = flow?.currencies?.[currency] || null;
  const today = flow?.today;
  const items = useMemo(() => (flow?.items || []).filter((item) => item.currency === currency), [flow, currency]);
  const lineRows = data?.line || [];
  const historyRows = history?.currencies?.[currency] || [];
  const selectedRow = lineRows.find((row) => row.date === selected);
  const selectedPast = historyRows.find((row) => row.date === selected);
  const dayItems = useMemo(() => items.filter((item) => item.line_date === selected), [items, selected]);

  const openSource = (item) => {
    const info = sourceInfo(item.source);
    if (info.to) navigate(info.to);
    else setView("fixed");
  };

  const selectFromList = (date) => {
    setSelected(date);
    setScrollToDay(true);
  };

  if (loading && !flow) return <div className="fin-panel">Cargando el flujo de fondos…</div>;
  if (error && !flow)
    return (
      <div className="fin-panel">
        <p className="fin-cashWarn">{error}</p>
        <button type="button" className="fin-cashBtn" onClick={load}>
          Probar de nuevo
        </button>
      </div>
    );
  if (!flow) return null;

  const position = data?.position || null;
  const minToday = data && data.min_date === today;

  return (
    <div className={`fin-flow ${loading ? "loading" : ""}`}>
      <div className="fin-cashHeader">
        <div>
          <h3>Flujo de fondos</h3>
          <p>Cuánta plata tenés, qué entra y qué sale día por día. Es información según lo cargado, no un consejo de inversión.</p>
        </div>
      </div>

      {currencies.length === 0 ? (
        <div className="fin-panel">
          <p className="fin-flowEmpty">No hay cajas ni cuentas activas. Cargá una en "Cajas y bancos" para ver el flujo.</p>
        </div>
      ) : (
        <>
          <div className="fin-flowControls">
            <div className="fin-cashSwitch fin-flowSwitch" role="group" aria-label="Moneda">
              {currencies.map((cur) => (
                <button key={cur} type="button" className={cur === currency ? "active" : ""} aria-pressed={cur === currency} onClick={() => { setCurrency(cur); setSelected(null); }}>
                  {CURRENCY_NAMES[cur] || cur}
                </button>
              ))}
            </div>
            <div className="fin-cashSwitch fin-flowSwitch horizon" role="group" aria-label="Plazo">
              {HORIZONS.map((n) => (
                <button key={n} type="button" className={n === days ? "active" : ""} aria-pressed={n === days} onClick={() => { setDays(n); setSelected(null); }}>
                  {n} días
                </button>
              ))}
            </div>
          </div>

          {data && (
            <>
              <div className="fin-flowNumbers">
                <div className="fin-flowNumber">
                  <span>Plata hoy</span>
                  <strong className={Number(data.cash) < 0 ? "neg" : ""}>{fullMoney(data.cash, currency)}</strong>
                  <small>En cajas y cuentas activas</small>
                </div>
                <div className="fin-flowNumber">
                  <span>Lo mínimo que vas a tener</span>
                  <strong className={Number(data.min_balance) < 0 ? "neg" : ""}>{fullMoney(data.min_balance, currency)}</strong>
                  <small>{minToday ? "Es hoy" : `El ${formatDate(data.min_date)}`} · en los próximos {days} días</small>
                </div>
                <div className="fin-flowNumber highlight">
                  <span>Podrías usar sin quedarte corto</span>
                  <strong>{fullMoney(data.available, currency)}</strong>
                  <small>Lo mínimo menos tu reserva ({fullMoney(data.reserve, currency)})</small>
                </div>
              </div>

              <p className={`fin-flowSentence ${data.short_date ? "danger" : data.below_reserve_date && Number(data.reserve) > 0 ? "warn" : "ok"}`}>
                {shortageSentence({ ...data, today }, currency)}
              </p>

              {flow.show_stock && position && (
                <div className="fin-flowStock">
                  <div>
                    <span>Capital en autos (estimado)</span>
                    <strong>{fullMoney(position.stock_value, currency)}</strong>
                    <small>{position.stock_units} autos propios sin vender, a su precio de ingreso. No entra en el gráfico.</small>
                  </div>
                  <div>
                    <span>Plata hoy + autos (estimado)</span>
                    <strong>{fullMoney(Number(data.cash) + Number(position.stock_value), currency)}</strong>
                    <small>Los autos sin moneda cargada se toman como dólares si valen menos de 200.000.</small>
                  </div>
                </div>
              )}
              {!flow.include_personal && Number(data.personal_hidden) > 0 && (
                <p className="fin-flowNote">Estás ocultando {fullMoney(data.personal_hidden, currency)} de gastos personales. Se cambia en "Gastos fijos y reserva".</p>
              )}

              <section className="fin-flowCard">
                <div className="fin-flowCardHead">
                  <h4>La plata, día por día</h4>
                  <button type="button" className="fin-flowGo" onClick={() => setShowTable((v) => !v)}>
                    {showTable ? "Ver gráfico" : "Ver como tabla"}
                  </button>
                </div>
                {showTable ? (
                  <div className="fin-flowTableWrap" tabIndex={0}>
                    <table className="fin-flowTable">
                      <thead>
                        <tr>
                          <th>Día</th>
                          <th>Entra</th>
                          <th>Sale</th>
                          <th>Te queda</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lineRows.map((row) => (
                          <tr key={row.date} className={Number(row.balance) < 0 ? "neg" : ""} onClick={() => setSelected(row.date)}>
                            <td>{formatDate(row.date)}</td>
                            <td>{Number(row.in) ? fullMoney(row.in, currency) : "—"}</td>
                            <td>{Number(row.out) ? fullMoney(row.out, currency) : "—"}</td>
                            <td>{fullMoney(row.balance, currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <>
                    <CashFlowChart
                      currency={currency}
                      today={today}
                      cash={Number(data.cash)}
                      history={historyRows}
                      line={lineRows}
                      reserve={Number(data.reserve)}
                      minDate={data.min_date}
                      selected={selected}
                      onSelect={setSelected}
                    />
                    <div className="fin-flowKey" aria-hidden="true">
                      <span><i className="past" /> Lo que pasó</span>
                      <span><i className="future" /> Lo que viene</span>
                      {Number(data.reserve) > 0 && <span><i className="reserve" /> Reserva</span>}
                      {Number(data.min_balance) < 0 && <span><i className="danger" /> No alcanza</span>}
                    </div>
                    {!selected && <p className="fin-flowHint">Tocá un día del gráfico para ver el detalle.</p>}
                  </>
                )}

                <DayDetail
                  date={selected}
                  today={today}
                  currency={currency}
                  dayRow={selectedRow}
                  pastCash={selectedPast?.cash}
                  items={dayItems}
                  onOpen={openSource}
                  onClose={() => setSelected(null)}
                />
              </section>
            </>
          )}

          <div className="fin-cashSwitch fin-flowViews" role="tablist" aria-label="Qué querés ver">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? "active" : ""} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>

          {view === "calendar" && data && (
            <CashCalendar today={today} until={flow.until} line={lineRows} currency={currency} selected={selected} onSelect={selectFromList} />
          )}
          {view === "list" && data && (
            <DayList line={lineRows} items={items} currency={currency} selected={selected} onSelect={selectFromList} onOpen={openSource} />
          )}
          {view === "aside" && data && (
            <>
              {position && (
                <section className="fin-flowCard">
                  <h4>Los totales de hoy</h4>
                  <p className="fin-cashNote">Para comparar con las otras pestañas. Incluyen todo lo pendiente, tenga fecha o no.</p>
                  <dl className="fin-cashDetail">
                    <div><dt>Te deben en total</dt><dd>{fullMoney(position.receivable, currency)}</dd></div>
                    <div><dt>· de eso, vencido</dt><dd>{fullMoney(position.receivable_overdue, currency)}</dd></div>
                    <div><dt>· de eso, sin fecha</dt><dd>{fullMoney(position.receivable_undated, currency)}</dd></div>
                    <div><dt>· de eso, cheques de terceros</dt><dd>{fullMoney(position.receivable_checks, currency)}</dd></div>
                    <div><dt>Debés en total</dt><dd>{fullMoney(position.payable, currency)}</dd></div>
                    <div><dt>· de eso, vencido (cuenta como hoy)</dt><dd>{fullMoney(position.payable_overdue, currency)}</dd></div>
                    <div><dt>· de eso, sin fecha</dt><dd>{fullMoney(position.payable_undated, currency)}</dd></div>
                    <div><dt>· de eso, cheques propios</dt><dd>{fullMoney(position.payable_checks, currency)}</dd></div>
                    <div><dt>· de eso, gastos personales</dt><dd>{fullMoney(position.payable_personal, currency)}</dd></div>
                  </dl>
                </section>
              )}
              <AsideLists items={items} currency={currency} laterIn={data.later_in} laterOut={data.later_out} onOpen={openSource} />
            </>
          )}
          {view === "evolution" && data && (
            <CashFlowEvolution dealershipId={dealershipId} currency={currency} today={today} cash={Number(data.cash)} position={position} />
          )}
          {view === "whatif" && data && (
            <CashFlowWhatIf key={currency + days} currency={currency} today={today} until={flow.until} data={data} history={historyRows} />
          )}
          {view === "fixed" && (
            <CashFlowSettings dealershipId={dealershipId} today={today} settings={settings} onChanged={load} />
          )}
        </>
      )}

      <details className="fin-flowInfo">
        <summary>Qué cuenta y qué no</summary>
        <div>
          <p><b>Cuenta:</b> la plata de tus cajas y cuentas activas; las cuotas de planes de pago; los cheques de terceros por cobrar y tus cheques propios por pagar; las deudas con proveedores; las cuotas de créditos de la empresa; los movimientos pendientes o con fecha futura; los gastos fijos que cargues acá; y los gastos personales, si están encendidos.</p>
          <p><b>Cuenta como "hoy":</b> lo que debés y ya venció. Eso incluye tus cheques propios vencidos que nadie marcó como pagados: si ya se pagaron, marcalos en Cheques y salen del flujo.</p>
          <p><b>No cuenta:</b> ventas futuras; lo que te deben y ya venció (va aparte, en "Vencido y sin fecha"); las cuentas corrientes de clientes y las comisiones sin pagar (no tienen fecha); y los autos en stock (solo se muestran, estimados, si encendés ese botón).</p>
          <p><b>El pasado</b> del gráfico se arma con los movimientos cargados; los cargados tarde pueden cambiarlo.</p>
        </div>
      </details>
    </div>
  );
}
