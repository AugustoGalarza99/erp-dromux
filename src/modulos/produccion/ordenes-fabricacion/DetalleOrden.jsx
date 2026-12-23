import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { Ban, CheckCircle2, ClipboardList, Download, PackageOpen, PackagePlus, Play, Trash2, Truck } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Datos from "../../../compartido/componentes/Datos";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Insignia from "../../../compartido/componentes/Insignia";
import LoQueSigue from "../../../compartido/componentes/LoQueSigue";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Pasos from "../../../compartido/componentes/Pasos";
import useLimpieza from "../../../compartido/componentes/useLimpieza";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { cantidad, dinero, fecha, hoy } from "../../../compartido/utilidades/formato";
import RemitoProduccion from "../../stock/remitos/RemitoProduccion";
import { listProductionBalances, startProductionJob } from "../compartido/production";
import { presentacionesDe, paginaEnvasados } from "../envasado/envasado";
import EnvasarDialog from "../envasado/EnvasarDialog";
import CancelarOrden from "./CancelarOrden";
import DevolverMaterial from "./DevolverMaterial";
import EntregarMaterial from "./EntregarMaterial";
import FinishJobDialog from "./FinishJobDialog";
import HistorialMateriales from "./HistorialMateriales";
import JobComponentsTable from "./JobComponentsTable";
import JobStages from "./JobStages";
import WorkDetailsDialog from "./WorkDetailsDialog";
import { accionesOrden } from "./accionesOrden";
import { etapasDe, ordenActiva } from "./etapas";
import { EPS, PASOS, atrasada, loQueSigue, nombrePaso, situacionOrden } from "./situacionOrden";
import { unidadDeCarga, unidadProducto } from "../compartido/unidadCarga";

const TONO = { en_proceso: "atencion", terminada: "bien", cancelada: "urgente" };

/* Saldos de lo que falta entregar, para avisar cuando no hay stock. null = no se puede saber. */
function useSinStock(companyId, orden, pendientes, items, puedeVer) {
  const ids = pendientes.map((linea) => linea.id);
  const consultar = puedeVer && ordenActiva(orden) && ids.length > 0;
  const saldos = useQuery({
    queryKey: ["job-material-balance", companyId, orden.id, ids.join(",")],
    queryFn: () => listProductionBalances(companyId, ids),
    enabled: Boolean(companyId && consultar),
  });
  // La consulta trae hasta 1.000 filas: si llega al tope, no se afirma que falte nada.
  if (!consultar || !saldos.data || saldos.data.length >= 1000) return null;
  const total = new Map();
  for (const fila of saldos.data) {
    total.set(fila.item_id, (total.get(fila.item_id) ?? 0) + Number(fila.quantity));
  }
  return ids.filter((id) => !items.find((item) => item.id === id)?.infinite_stock
    && (total.get(id) ?? 0) <= EPS);
}

/* Cuánto queda por envasar de una orden terminada. null = no tiene presentaciones o no se sabe. */
function useEnvasado(companyId, userId, orden) {
  const terminada = orden.status === "terminada";
  const presentaciones = useQuery({
    queryKey: ["presentaciones", userId, companyId, orden.product_id],
    queryFn: () => presentacionesDe(companyId, orden.product_id),
    enabled: Boolean(companyId && terminada),
    retry: false,
  });
  const tiene = Boolean(presentaciones.data?.presentaciones?.length);
  const envasados = useQuery({
    queryKey: ["envasados-orden", userId, companyId, orden.product_id],
    queryFn: () => paginaEnvasados(companyId, orden.product_id, 0),
    enabled: Boolean(companyId && terminada && tiene),
    retry: false,
  });
  // Con más de una página no se puede sumar lo de esta orden sin traer todo el historial.
  const datos = envasados.data;
  if (!tiene || !datos || datos.total > (datos.filas?.length ?? 0)) return null;
  const usado = datos.filas
    .filter((fila) => fila.orden === orden.number && fila.estado !== "anulado")
    .reduce((suma, fila) => suma + Number(fila.envasado) + Number(fila.merma), 0);
  return { queda: Number((Number(orden.actual_quantity ?? 0) - usado).toFixed(6)) };
}

export default function DetalleOrden({
  orden, jobs, items, warehouses, allocations, remitos, onUpdated, onImprimir, onVer, onEliminada,
}) {
  const { activeCompanyId, user, can, role } = useAuth();
  const navigate = useNavigate();
  const [accion, setAccion] = useState(null);
  const [devolucion, setDevolucion] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const solicitudes = useRef(new Map());
  const cerrar = () => setAccion(null);

  const puede = accionesOrden(can, role);
  const producto = items.find((item) => item.id === orden.product_id);
  const unidad = unidadProducto(producto);
  const unidadCarga = unidadDeCarga(orden.load_unit, producto);
  const otraUnidad = unidadCarga !== unidad;
  const nombreDe = (id) => items.find((item) => item.id === id)?.name ?? "material";
  const situacion = situacionOrden(orden);
  const activa = ordenActiva(orden);
  const etapas = etapasDe(orden, jobs);
  const etapasPendientes = jobs.filter((entry) => entry.parent_id === orden.id && ordenActiva(entry));
  // Una orden ya cerrada puede haber dejado etapas en cola que siguen reservando material.
  const etapasEnCola = etapasPendientes.some(
    (entry) => entry.status === "pendiente" && !entry.production_job_events?.length,
  );
  const hayEtapasVivas = jobs.some((entry) => entry.parent_id === orden.id && entry.status !== "cancelada");
  const sinStock = useSinStock(activeCompanyId, orden, situacion.pendientes, items, puede.verSaldos);
  const envasado = useEnvasado(activeCompanyId, user?.id, orden);
  const sigue = loQueSigue({
    orden, situacion, etapas: etapasPendientes, sinStock, envasado, puede, unidad, nombreDe, formatear: cantidad,
  });
  const titulo = `OF ${orden.number} · ${producto?.name ?? "Producto"}`;
  const limpieza = useLimpieza("ordenes", orden.id, titulo, async () => {
    await onUpdated();
    onEliminada();
  });

  /* El mismo contenido reintentado usa el mismo identificador; así el servidor no duplica. */
  function pedir(clave, huella) {
    if (huella === undefined) return solicitudes.current.delete(clave);
    const anterior = solicitudes.current.get(clave);
    if (anterior?.huella === huella) return anterior.id;
    const id = crypto.randomUUID();
    solicitudes.current.set(clave, { huella, id });
    return id;
  }

  async function iniciar() {
    if (ocupado) return;
    setOcupado(true);
    try {
      await startProductionJob(activeCompanyId, orden.id);
      await onUpdated();
      notifySuccess("Fabricación iniciada");
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  function seguir() {
    const { id, etapa } = sigue.accion;
    if (id === "ver-etapa") onVer(etapa);
    else if (id === "ver-faltantes") navigate("/production/replenishment");
    else if (id === "iniciar") iniciar();
    else setAccion(id);
  }

  const principal = sigue.accion?.id;
  const puedeQuitarse = !activa || (orden.status === "pendiente" && !situacion.conEntregas
    && !(orden.production_job_events?.length) && !hayEtapasVivas);
  const grupos = [
    [
      orden.status === "pendiente" && puede.editar && principal !== "iniciar" && {
        nombre: "Iniciar sin entregar", icono: <Play size={16} />, onClick: iniciar,
      },
      activa && puede.entregar && !["entregar", "entregar-uno"].includes(principal) && situacion.pendientes.length > 0 && {
        nombre: "Entregar materiales", icono: <Truck size={16} />,
        onClick: () => setAccion(puede.entregarRemito ? "entregar" : "entregar-uno"),
      },
      activa && puede.entregar && principal !== "entregar-uno" && {
        nombre: "Entregar un material suelto", icono: <PackagePlus size={16} />,
        onClick: () => setAccion("entregar-uno"),
      },
      orden.status === "en_proceso" && puede.entregar && principal !== "terminar" && {
        nombre: situacion.pendientes.length ? "Terminar con lo entregado" : "Terminar",
        icono: <CheckCircle2 size={16} />, onClick: () => setAccion("terminar"),
      },
      orden.status === "terminada" && puede.envasar && principal !== "envasar" && {
        nombre: "Envasar", icono: <PackageOpen size={16} />, onClick: () => setAccion("envasar"),
      },
      orden.status !== "cancelada" && puede.editar && {
        nombre: "Envasado y controles", icono: <ClipboardList size={16} />, onClick: () => setAccion("controles"),
      },
    ],
    [{ nombre: "PDF del proceso", icono: <Download size={16} />, onClick: () => onImprimir(orden) }],
    [
      activa && puede.cancelar && {
        nombre: "Cancelar orden", icono: <Ban size={16} />, destructiva: true,
        apagada: situacion.conEntregas ? "Primero devolvé los materiales" : undefined,
        onClick: () => setAccion("cancelar"),
      },
      !activa && etapasEnCola && puede.cancelar && {
        nombre: "Cancelar etapas en cola", icono: <Ban size={16} />, destructiva: true,
        onClick: () => setAccion("cancelar"),
      },
      limpieza.permitido && {
        nombre: "Eliminar o archivar", icono: <Trash2 size={16} />, destructiva: true,
        apagada: puedeQuitarse ? undefined : "Antes hay que terminar o cancelar la orden",
        onClick: () => limpieza.revisar(),
      },
    ],
  ];

  const tarde = atrasada(orden, hoy());
  const datos = [
    { nombre: otraUnidad ? "A cargar" : "A fabricar", valor: cantidad(orden.planned_quantity, { unidad: unidadCarga }) },
    orden.expected_output != null
      && (otraUnidad || Number(orden.expected_output) !== Number(orden.planned_quantity))
      && { nombre: "Salida esperada", valor: cantidad(orden.expected_output, { unidad }) },
    orden.actual_quantity != null && { nombre: "Obtenido", valor: cantidad(orden.actual_quantity, { unidad }) },
    { nombre: "Entrega", valor: fecha(orden.due_on, { vacio: "Sin fecha" }), urgente: tarde },
    puede.verCostos && {
      nombre: "Costo de materiales",
      valor: dinero((orden.production_job_events ?? []).reduce(
        (suma, evento) => suma + (evento.kind === "entrega" ? 1 : -1)
          * Number(evento.quantity) * Number(evento.unit_cost), 0)),
    },
  ].filter(Boolean);

  return (
    <article className="orden-detalle">
      <header className="orden-cabeza">
        <div>
          <h2>{titulo}</h2>
          <p className="dx-nota">
            Creada el {fecha(orden.created_at)} · Fórmula v{orden.formula_version}
            {orden.plan_id && " · Viene de un plan"}
            {orden.parent_number != null && (
              <>
                {" · Etapa de "}
                <button type="button" className="orden-enlace" onClick={() => onVer(orden.parent_id)}>
                  OF {orden.parent_number}
                </button>
                {orden.parent_status === "cancelada" && " (cancelada)"}
              </>
            )}
          </p>
        </div>
        <div className="orden-cabeza-acciones">
          <Insignia estado={tarde ? "urgente" : TONO[orden.status]}>
            {nombrePaso(orden, situacion)}{tarde && " · atrasada"}
          </Insignia>
          <MasAcciones grupos={grupos} />
        </div>
      </header>

      <Pasos pasos={PASOS} actual={situacion.paso} terminado={orden.status === "terminada"}
        cortado={situacion.cortado} />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {sigue.accion && (
          <Boton variante="principal" cargando={ocupado} onClick={seguir}>{sigue.accion.nombre}</Boton>
        )}
      </LoQueSigue>

      <Datos datos={datos} />

      {etapas.length > 0 && <JobStages stages={etapas} jobs={jobs} items={items} onVer={onVer} />}

      <JobComponentsTable
        key={orden.id}
        expected={orden.formula_snapshot ?? []}
        net={situacion.neto}
        allocations={allocations}
        warehouses={warehouses}
        items={items}
        active={activa}
      />

      {remitos.length > 0 && (
        <p className="orden-remitos">
          Remitos:{" "}
          {remitos.map((nota, posicion) => (
            <span key={nota.id}>
              {posicion > 0 && " · "}
              {puede.verRemitos
                ? <Link to="/inventory/delivery-notes">Nº {nota.number}</Link>
                : `Nº ${nota.number}`}
              {nota.status === "anulado" && " (anulado)"}
            </span>
          ))}
        </p>
      )}

      <HistorialMateriales
        orden={orden}
        items={items}
        puedeDevolver={puede.devolver}
        onDevolver={(entrega, material, pendiente) => setDevolucion({ entrega, material, pendiente })}
      />

      {limpieza.dialogo}
      {accion === "entregar" && (
        <Dialogo
          abierto
          ancho
          titulo={`Entregar materiales · OF ${orden.number}`}
          descripcion="Se emite un remito que registra lo entregado y descuenta stock una sola vez."
          ocupado={ocupado}
          onCerrar={cerrar}
        >
          <RemitoProduccion
            items={items}
            warehouses={warehouses}
            jobs={[orden]}
            allocations={allocations}
            initialJobId={orden.id}
            onCancel={cerrar}
            onBusyChange={setOcupado}
            onIssued={async () => {
              cerrar();
              await onUpdated();
            }}
          />
        </Dialogo>
      )}
      {accion === "entregar-uno" && (
        <EntregarMaterial
          orden={orden}
          items={items}
          warehouses={warehouses}
          allocations={allocations}
          neto={situacion.neto}
          completa={puede.entregarRemito}
          companyId={activeCompanyId}
          pedir={pedir}
          onCerrar={cerrar}
          onListo={onUpdated}
        />
      )}
      {devolucion && (
        <DevolverMaterial
          orden={orden}
          {...devolucion}
          companyId={activeCompanyId}
          pedir={pedir}
          onCerrar={() => setDevolucion(null)}
          onListo={onUpdated}
        />
      )}
      {accion === "terminar" && (
        <FinishJobDialog
          job={orden}
          product={producto}
          items={items}
          warehouses={warehouses}
          events={orden.production_job_events ?? []}
          allocations={allocations}
          companyId={activeCompanyId}
          pendingStages={etapasPendientes}
          onClose={cerrar}
          onFinished={async () => {
            cerrar();
            await onUpdated();
          }}
        />
      )}
      {accion === "envasar" && (
        <EnvasarDialog granelId={orden.product_id} orden={orden} onClose={cerrar} onListo={onUpdated} />
      )}
      {accion === "controles" && <WorkDetailsDialog job={orden} onUpdated={onUpdated} onClose={cerrar} />}
      {accion === "cancelar" && (
        <CancelarOrden orden={orden} jobs={jobs} companyId={activeCompanyId} onCerrar={cerrar} onListo={onUpdated} />
      )}
    </article>
  );
}
