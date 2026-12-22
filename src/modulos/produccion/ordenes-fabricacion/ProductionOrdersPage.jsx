import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Archive, Plus, Truck } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import ListaDetalle from "../../../compartido/componentes/ListaDetalle";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Vacio from "../../../compartido/componentes/Vacio";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { logoDocumentos } from "../../../compartido/servicios/logoDocumentos";
import { hoy } from "../../../compartido/utilidades/formato";
import { friendlyError, notifyError } from "../../../compartido/utilidades/notifications";
import ProductionShell from "../compartido/ProductionShell";
import { documentSettings } from "../compartido/productionDocuments";
import DetalleOrden from "./DetalleOrden";
import FabricacionesAnteriores from "./FabricacionesAnteriores";
import ListaOrdenes from "./ListaOrdenes";
import NuevaOrden from "./NuevaOrden";
import { etapasDe, familiasDe } from "./etapas";
import { compararOrdenes, cumpleFiltro } from "./situacionOrden";
import useOrdenes from "./usarOrdenes";

const FILTROS = ["activas", "pendiente", "en_proceso", "terminada", "cancelada"];

/*
 * Órdenes de fabricación: lista a la izquierda y el detalle de una a la derecha. La dirección
 * recuerda el filtro (?estado=, ?atrasadas=1) y la orden abierta (?job=).
 */
export default function ProductionOrdersPage() {
  const { activeCompanyId, activeCompany, can, role } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const planId = params.get("plan");
  const elegidaEnDireccion = params.get("job");
  const consultas = useOrdenes(planId);
  const [creando, setCreando] = useState(
    Boolean(planId) || (params.get("new") === "1" && can("produccion_ordenes", "crear")),
  );
  useEffect(() => {
    if (planId) setCreando(true);
  }, [planId]);

  const items = consultas.items.data ?? [];
  const jobs = consultas.ordenes.data ?? [];
  const dia = hoy();
  const soloAtrasadas = params.get("atrasadas") === "1";
  const pedida = jobs.find((orden) => orden.id === elegidaEnDireccion);
  // Sin filtro en la dirección, el de la orden pedida si ya está cerrada; si no, las activas.
  const filtro = FILTROS.includes(params.get("estado"))
    ? params.get("estado")
    : ["terminada", "cancelada"].includes(pedida?.status) ? pedida.status : "activas";

  // En pantallas anchas siempre hay un detalle: sin elegir, la primera de la lista.
  // Primero las órdenes principales que cumplen el filtro; si solo cumplen etapas, la primera etapa.
  const cumple = (orden) => cumpleFiltro(orden, filtro, soloAtrasadas, dia);
  const familias = familiasDe(jobs);
  const ordenadas = (lista) => lista.sort((a, b) => compararOrdenes(a, b, dia));
  const primera = ordenadas(familias.map((familia) => familia.principal).filter(cumple))[0]
    ?? ordenadas(familias.flatMap((familia) => familia.ordenes.filter(cumple)))[0];
  const elegida = pedida ?? primera;

  function cambiar(cambios, opciones) {
    const siguiente = new URLSearchParams(params);
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) siguiente.set(clave, valor);
      else siguiente.delete(clave);
    }
    setParams(siguiente, opciones);
  }

  async function imprimir(orden) {
    try {
      const { downloadProductionJobPdf } = await import("./productionJobPdf");
      const settings = await documentSettings(activeCompanyId);
      const logo = await logoDocumentos(activeCompanyId);
      downloadProductionJobPdf(
        orden,
        items,
        consultas.depositos.data ?? [],
        activeCompany?.name,
        { ...settings, logo_data: logo },
        {
          stages: etapasDe(orden, jobs),
          parent: jobs.find((entry) => entry.id === orden.parent_id),
          formula: (consultas.formulas.data ?? []).find((entry) => entry.product_id === orden.product_id),
        },
      );
    } catch (error) {
      notifyError(error);
    }
  }

  function cerrarAlta() {
    setCreando(false);
    if (planId) navigate("/production/orders");
    else if (params.get("new")) cambiar({ new: null, product: null, quantity: null }, { replace: true });
  }

  const historicas = (consultas.fabricaciones.data ?? []).filter(
    (fabricacion) => !jobs.some((orden) => orden.run_id === fabricacion.id),
  );
  const nueva = can("produccion_ordenes", "crear") && (
    <Boton variante="principal" onClick={() => setCreando(true)}>
      <Plus size={17} aria-hidden="true" /> Nueva orden
    </Boton>
  );

  return (
    <ProductionShell
      actions={(
        <div className="dx dx-pantalla-acciones">
          <MasAcciones etiqueta="Ver también" grupos={[[
            { nombre: "Órdenes archivadas", icono: <Archive size={16} />, a: "/archivados?type=ordenes" },
            can("stock_remitos", "ver") && { nombre: "Remitos", icono: <Truck size={16} />, a: "/inventory/delivery-notes" },
          ]]} />
          {nueva}
        </div>
      )}
    >
      <div className="dx dx-resumen orden-pantalla">
        {consultas.ordenes.isError && (
          <AvisoError
            titulo="No se pudieron cargar las órdenes"
            texto={friendlyError(consultas.ordenes.error)}
            onReintentar={() => consultas.ordenes.refetch()}
          />
        )}
        {consultas.ordenes.isPending && <Esqueleto />}
        {consultas.ordenes.data && !jobs.length && (
          <div className="dx-tarjeta">
            <Vacio titulo="Todavía no hay órdenes" texto="Una orden es un trabajo de fabricación: qué producir, cuánto y en qué paso está.">
              {nueva}
            </Vacio>
          </div>
        )}
        {jobs.length > 0 && (
          <ListaDetalle
            etiqueta="Órdenes de fabricación"
            abierto={Boolean(pedida)}
            onVolver={() => cambiar({ job: null })}
            lista={(
              <ListaOrdenes
                key={activeCompanyId}
                jobs={jobs}
                items={items}
                filtro={filtro}
                soloAtrasadas={soloAtrasadas}
                hoy={dia}
                elegida={elegida?.id}
                onElegir={(id) => cambiar({ job: id, estado: filtro })}
                onFiltrar={(valor) => cambiar({ estado: valor, atrasadas: null, job: null })}
                onAtrasadas={() => cambiar({ atrasadas: "1", estado: null, job: null })}
              />
            )}
            detalle={elegida ? (
              <DetalleOrden
                key={elegida.id}
                orden={elegida}
                jobs={jobs}
                items={items}
                warehouses={consultas.depositos.data ?? []}
                allocations={(consultas.ubicaciones.data ?? []).filter((fila) => fila.job_id === elegida.id)}
                remitos={(consultas.remitos.data ?? []).filter((nota) => nota.job_id === elegida.id)}
                onUpdated={consultas.refrescar}
                onImprimir={imprimir}
                onVer={(id) => cambiar({ job: id })}
                onEliminada={() => cambiar({ job: null }, { replace: true })}
              />
            ) : (
              <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá una orden por número o producto." />
            )}
          />
        )}
        <FabricacionesAnteriores
          fabricaciones={historicas}
          items={items}
          verCostos={role === "administrador" || can("costos_produccion", "ver")}
        />
      </div>

      <NuevaOrden
        abierto={creando}
        planId={planId}
        params={params}
        consultas={consultas}
        onCerrar={cerrarAlta}
        onCreada={async () => {
          await consultas.refrescar();
          cerrarAlta();
        }}
      />
    </ProductionShell>
  );
}
