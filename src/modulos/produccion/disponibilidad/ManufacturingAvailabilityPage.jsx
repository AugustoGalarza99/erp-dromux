import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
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
import { unidadDeCarga, unidadProducto } from '../compartido/unidadCarga';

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
  const product = items.find((item) => item.id === productId);
  const unit = unidadDeCarga(product?.load_unit, product);
  const otherUnit = unit !== unidadProducto(product);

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

  const fallo = error || itemsQuery.error || formulasQuery.error || reservationsQuery.error;
  const puedeOrdenar = can('produccion_ordenes', 'crear');
  const nuevaOrden = new URLSearchParams({ new: '1', product: productId, quantity: String(quantity) });

  return (
    <ProductionShell>
    <section className="dx dx-resumen alcanza-pantalla">
      {!allowed && <AvisoError titulo="No podés comprobar el stock"
        texto="Tu rol necesita permiso de lectura de stock para esta consulta." />}
      {fallo && <AvisoError titulo="No se pudo completar la consulta"
        texto={error || friendlyError(fallo)} />}
      {allowed && <>
        <form className="dx-tarjeta alcanza-form" onSubmit={simulate}>
          <Campo etiqueta="Producto con fórmula" como="select" required value={productId}
            onChange={(event) => {
              setProductId(event.target.value);
              setAnswer(null);
            }}>
            <option value="">Elegir producto…</option>
            {formulaProducts.map((item) => <option key={item.id} value={item.id}>
              {item.code} · {item.name}
            </option>)}
          </Campo>
          <Campo etiqueta={`Cantidad ${otherUnit ? 'a cargar' : 'a fabricar'}${unit ? ` (${unit})` : ''}`} type="number" required
            min="0.000001" step="0.000001" value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value);
              setAnswer(null);
            }} />
          <Boton type="submit" variante="principal" cargando={busy}
            disabled={!productId || !validQuantity(quantity)}>
            {busy ? 'Calculando…' : 'Comprobar materiales'}
          </Boton>
        </form>

        {answer && <section className="dx-tarjeta alcanza-resultado">
          {offersStages && (
            <fieldset className="alcanza-modo">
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
            <p role="alert" className="plan-aviso">
              {answer.stagedError} Podés elegir «Usar semielaborados en stock» para ver la fórmula directa.
            </p>
          ) : <>
            <LoQueSigue titulo={headline()}
              texto={`Simulación de ${part(result.quantity)} ${unit} · Fórmula v${result.formula_version}.`}>
              {puedeOrdenar && (
                <Link className="dx-boton" to={`/production/orders?${nuevaOrden}`}>Crear la orden</Link>
              )}
            </LoQueSigue>
            {staged && <AvailabilityStages stages={result.stages} />}
            <AvailabilityResultTable
              key={staged ? 'stages' : 'direct'}
              lines={lines}
              resetKey={`${productId}|${result.formula_version}|${result.quantity}`}
            />
            <p className="dx-nota">
              Esta simulación no aparta stock: la reserva por depósito y lote se asigna al confirmar la
              orden, priorizando lotes próximos a vencer.
              {staged
                ? ' Cada semielaborado se fabrica por la cantidad completa, aunque haya stock guardado.'
                : ' Los semielaborados se toman como material ya existente.'}
              {' '}Los lotes vencidos quedan fuera del utilizable. Las salidas independientes respetan el
              stock asignado a cada ubicación.
            </p>
          </>}
        </section>}

        <section className="dx-tarjeta">
          <div className="dx-tarjeta-titulo">
            <h2>Stock apartado para órdenes activas</h2>
            <Boton onClick={recalculate} disabled={busy}>
              <RefreshCw size={16} aria-hidden="true" /> Recalcular
            </Boton>
          </div>
          <p className="dx-nota">Las órdenes con fecha más próxima reciben prioridad. Acá aparecen primero
            las que tienen faltante.</p>
          {!jobs.length && <p className="dx-nota">No hay órdenes activas.</p>}
          <ul className="alcanza-ordenes">
            {commitmentsPager.visible.map(({ job, components, unresolved }) => (
              <li key={job.id}>
                <Link className="dx-fila" to={`/production/orders?job=${job.id}`}>
                  <span className="dx-fila-texto">
                    <strong>{items.find((item) => item.id === job.product_id)?.name ?? 'Orden de fabricación'}</strong>
                    <small>{job.due_on ? `Prevista ${job.due_on.split('-').reverse().join('/')}`
                      : 'Sin fecha'} · {contar(components, 'material', 'materiales')}</small>
                  </span>
                  <Insignia estado={unresolved ? 'urgente' : 'bien'}>
                    {unresolved ? `${unresolved} con faltante` : 'Material apartado'}
                  </Insignia>
                </Link>
              </li>
            ))}
          </ul>
          <ListPager pager={commitmentsPager} noun={['orden', 'órdenes']} sizes={[10, 25, 50]} />
        </section>
      </>}
    </section>
    </ProductionShell>
  );
}
