import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CheckCircle2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import {
  checkManufacturingAvailability, listFormulas, listProductionItems,
  listProductionJobs, listProductionReservations, recalculateProductionReservations,
} from '../compartido/production';
import { availabilityByStages } from '../compartido/productionDocuments';
import ProductionShell from '../compartido/ProductionShell';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { contar, segunCantidad } from '../../../compartido/utilidades/plural';
import AvailabilityResultTable from './AvailabilityResultTable';
import AvailabilityStages from './AvailabilityStages';
import { part, shortageOf } from './availabilityFormat';
import './availability.css';

const validQuantity = (value) => /^\d+(?:\.\d{1,6})?$/.test(String(value))
  && Number(value) > 0 && Number(value) < 1000000000000;

/*
 * Consulta las dos formas de calcular. La de todas las etapas puede fallar (fórmula archivada,
 * ciclo, más de 50 órdenes) sin impedir ver la fórmula directa.
 */
async function calculate(company, product, quantity) {
  const [direct, staged] = await Promise.all([
    checkManufacturingAvailability(company, product, quantity),
    availabilityByStages(company, product, quantity)
      .then((data) => ({ data }), (cause) => ({ cause })),
  ]);
  return {
    direct,
    staged: staged.data ?? null,
    stagedError: staged.cause ? friendlyError(staged.cause) : '',
  };
}

export default function ManufacturingAvailabilityPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [answer, setAnswer] = useState(null);
  const [mode, setMode] = useState('stages');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowed = can('stock_saldos', 'ver');
  const itemsQuery = useQuery({
    queryKey: ['production-items', user?.id, activeCompanyId],
    queryFn: () => listProductionItems(activeCompanyId),
    enabled: Boolean(activeCompanyId && allowed),
  });
  const formulasQuery = useQuery({
    queryKey: ['production-formulas', user?.id, activeCompanyId],
    queryFn: () => listFormulas(activeCompanyId),
    enabled: Boolean(activeCompanyId && allowed),
  });
  const jobsQuery = useQuery({
    queryKey: ['production-jobs', user?.id, activeCompanyId],
    queryFn: () => listProductionJobs(activeCompanyId),
    enabled: Boolean(activeCompanyId && allowed),
  });
  const reservationsQuery = useQuery({
    queryKey: ['production-reservations', user?.id, activeCompanyId],
    queryFn: () => listProductionReservations(activeCompanyId),
    enabled: Boolean(activeCompanyId && allowed),
  });

  useEffect(() => {
    setProductId('');
    setQuantity('1');
    setAnswer(null);
    setError('');
  }, [activeCompanyId]);

  const items = itemsQuery.data ?? [];
  const jobs = (jobsQuery.data ?? []).filter((entry) =>
    ['pendiente', 'en_proceso'].includes(entry.status));
  const reservations = reservationsQuery.data ?? [];
  const formulaProducts = (formulasQuery.data ?? []).map((entry) =>
    items.find((item) => item.id === entry.product_id)).filter(Boolean);
  const unit = items.find((item) => item.id === productId)?.units?.symbol ?? '';

  // El selector solo tiene sentido si hay semielaborados que se puedan fabricar.
  const offersStages = Boolean(answer && (answer.staged?.stages.length || answer.stagedError));
  const staged = offersStages && mode === 'stages';
  const result = !answer ? null : staged ? answer.staged : answer.direct;
  const lines = result?.lines ?? [];
  const missing = lines.filter((line) => shortageOf(line) > 0.000001);
  const stageCount = staged ? result?.stages.length ?? 0 : 0;

  // Órdenes activas: primero las que tienen material sin asignar.
  const commitments = jobs.map((job) => {
    const entries = reservations.filter((entry) => entry.job_id === job.id);
    const unresolved = entries.filter((entry) => {
      const consumed = (job.production_job_events ?? [])
        .filter((event) => event.component_id === entry.component_id)
        .reduce((sum, event) => sum + Number(event.quantity)
          * (event.kind === 'entrega' ? 1 : -1), 0);
      return Number(entry.required_quantity) - consumed
        > Number(entry.reserved_quantity) + 0.000001;
    });
    return { job, components: entries.length, unresolved: unresolved.length };
  }).sort((a, b) => b.unresolved - a.unresolved
    || String(a.job.due_on ?? '9999').localeCompare(String(b.job.due_on ?? '9999')));
  const commitmentsPager = usePagedList(commitments, { pageSize: 10, resetKey: activeCompanyId });

  async function simulate(event) {
    event.preventDefault();
    if (!productId || !validQuantity(quantity) || busy) return;
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      setAnswer(await calculate(activeCompanyId, productId, quantity));
      setMode('stages');
    } catch (cause) {
      setError(friendlyError(cause));
      notifyError(cause);
    } finally {
      setBusy(false);
    }
  }

  async function recalculate() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await recalculateProductionReservations(activeCompanyId);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['production-reservations', user?.id, activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['production-reservation-locations', user?.id, activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['production-dashboard', user?.id, activeCompanyId] }),
        client.invalidateQueries({ queryKey: ['operational-alerts'] }),
      ]);
      if (answer && productId && validQuantity(quantity)) {
        setAnswer(await calculate(activeCompanyId, productId, quantity));
      }
      notifySuccess('Reservas actualizadas', 'Se reasignó el stock libre por fecha prevista de las órdenes.');
    } catch (cause) {
      setError(friendlyError(cause));
      notifyError(cause);
    } finally {
      setBusy(false);
    }
  }

  const headline = () => {
    const shortage = missing.length
      ? `${segunCantidad(missing.length, 'Falta', 'Faltan')} ${contar(missing.length, 'material', 'materiales')}`
      : 'Hay stock libre suficiente';
    return stageCount
      ? `${shortage} · con ${contar(stageCount, 'etapa', 'etapas')} de semielaborados`
      : shortage;
  };

  return (
    <ProductionShell
      title="¿Alcanza el stock para fabricar?"
      description="Simulá una cantidad antes de crear la orden. Consultamos las existencias y las reservas vigentes de otras órdenes."
    >
    <section className="manufacturing-availability">
      {!allowed && <p role="alert" className="error">Tu rol necesita permiso de lectura de stock para esta consulta.</p>}
      {(error || itemsQuery.error || formulasQuery.error || reservationsQuery.error) && (
        <p role="alert" className="error">{error || friendlyError(itemsQuery.error
          || formulasQuery.error || reservationsQuery.error)}</p>
      )}
      {allowed && <>
        <form className="manufacturing-check" onSubmit={simulate}>
          <label>Producto con fórmula
            <select required value={productId} onChange={(event) => {
              setProductId(event.target.value);
              setAnswer(null);
            }}>
              <option value="">Elegir producto…</option>
              {formulaProducts.map((item) => <option key={item.id} value={item.id}>
                {item.code} · {item.name}
              </option>)}
            </select>
          </label>
          <label>Cantidad a fabricar
            <input type="number" required min="0.000001" step="0.000001"
              value={quantity} onChange={(event) => {
                setQuantity(event.target.value);
                setAnswer(null);
              }} />
          </label>
          <button className="button primary" disabled={busy || !productId || !validQuantity(quantity)}>
            {busy ? 'Calculando…' : 'Comprobar materiales'}
          </button>
        </form>
        {answer && <section className="manufacturing-result">
          {offersStages && (
            <fieldset className="manufacturing-mode">
              <legend>Cómo calcular</legend>
              <label>
                <input type="radio" name="manufacturing-mode" checked={mode === 'stages'}
                  onChange={() => setMode('stages')} />
                <span><strong>Fabricar todas las etapas</strong>
                  <small>Suma los materiales de todos los niveles, como al crear la orden con etapas.</small></span>
              </label>
              <label>
                <input type="radio" name="manufacturing-mode" checked={mode === 'direct'}
                  onChange={() => setMode('direct')} />
                <span><strong>Usar semielaborados en stock</strong>
                  <small>Mira solo la fórmula directa: cada semielaborado debe estar ya fabricado.</small></span>
              </label>
            </fieldset>
          )}
          {staged && answer.stagedError ? (
            <p role="alert" className="error">
              {answer.stagedError} Podés elegir «Usar semielaborados en stock» para ver la fórmula directa.
            </p>
          ) : <>
            <div className={`manufacturing-result-head ${missing.length ? 'shortage' : 'ready'}`}>
              {missing.length ? <AlertTriangle size={23} /> : <CheckCircle2 size={23} />}
              <div>
                <h2>{headline()}</h2>
                <p>Simulación de {part(result.quantity)} {unit} · Fórmula v{result.formula_version}.</p>
              </div>
            </div>
            {staged && <AvailabilityStages stages={result.stages} />}
            <AvailabilityResultTable
              key={staged ? 'stages' : 'direct'}
              lines={lines}
              resetKey={`${productId}|${result.formula_version}|${result.quantity}`}
            />
            <p className="manufacturing-note">
              Esta simulación no aparta stock: la reserva por depósito y lote se asigna al confirmar la
              orden, priorizando lotes próximos a vencer.
              {staged
                ? ' Cada semielaborado se fabrica por la cantidad completa, aunque haya stock guardado.'
                : ' Los semielaborados se consideran ítems ya existentes.'}
              {' '}Los lotes vencidos quedan fuera del utilizable. Las salidas independientes respetan el
              stock asignado a cada ubicación.
            </p>
          </>}
          <Link className="button outline" to="/production/orders">
            Abrir órdenes de fabricación <ArrowUpRight size={16} />
          </Link>
        </section>}
        <section className="manufacturing-commitments">
          <div className="manufacturing-commitments-head">
            <div><span className="eyebrow">COMPROMISOS VIGENTES</span><h2>Reservas de órdenes activas</h2></div>
            <button type="button" className="button outline" onClick={recalculate} disabled={busy}>
              <RefreshCw size={16} /> Recalcular
            </button>
          </div>
          <p>Las órdenes con fecha más próxima reciben prioridad. Las entradas y salidas
            recalculan las reservas. También podés pulsar Recalcular para actualizar el reparto.
            Acá aparecen primero las órdenes con faltante.</p>
          {!jobs.length && <p>No hay órdenes activas.</p>}
          <div className="manufacturing-reservations">
            {commitmentsPager.visible.map(({ job, components, unresolved }) => (
              <Link key={job.id} className="manufacturing-reservation" to={`/production/orders?job=${job.id}`}>
                <div><strong>{items.find((item) => item.id === job.product_id)?.name ?? 'Orden de fabricación'}</strong>
                  <small>{job.due_on ? `Prevista ${job.due_on.split('-').reverse().join('/')}`
                    : 'Sin fecha'} · {contar(components, 'componente', 'componentes')}</small></div>
                <span className={unresolved ? 'manufacturing-shortage' : ''}>
                  {unresolved ? `${unresolved} con faltante` : 'Material asignado'}
                </span><ArrowUpRight size={16} />
              </Link>
            ))}
          </div>
          <ListPager pager={commitmentsPager} noun={['orden', 'órdenes']} sizes={[10, 25, 50]} />
        </section>
      </>}
    </section>
    </ProductionShell>
  );
}
