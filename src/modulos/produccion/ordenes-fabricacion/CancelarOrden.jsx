import { useState } from "react";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { cancelProductionJob } from "../compartido/production";
import { cancelJobWithStages } from "../compartido/productionDocuments";
import { etapasDe, ordenActiva } from "./etapas";

const nombrar = (ordenes) => {
  const numeros = ordenes.slice(0, 12).map((orden) => `OF ${orden.number}`).join(", ");
  return ordenes.length > 12 ? `${numeros} y ${ordenes.length - 12} más` : numeros;
};

export default function CancelarOrden({ orden, jobs, companyId, onCerrar, onListo }) {
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const activa = ordenActiva(orden);
  const conEtapas = jobs.some((entry) => entry.parent_id === orden.id && entry.status !== "cancelada");
  // Se cancelan las etapas en cola sin movimientos; las ya trabajadas siguen activas.
  const vivas = etapasDe(orden, jobs).filter(ordenActiva);
  const seCancelan = vivas.filter((etapa) => etapa.status === "pendiente" && !etapa.production_job_events?.length);
  const siguen = vivas.filter((etapa) => !seCancelan.includes(etapa));

  async function cancelar(event) {
    event.preventDefault();
    if (motivo.trim().length < 5 || ocupado) return;
    setOcupado(true);
    try {
      if (conEtapas) {
        const resultado = await cancelJobWithStages(companyId, orden.id, motivo);
        await onListo();
        notifySuccess(
          activa ? "Orden cancelada" : "Etapas canceladas",
          [
            `Etapas canceladas: ${resultado.cancelled}.`,
            resultado.active.length
              ? `Siguen activas porque ya se trabajó en ellas: OF ${resultado.active.join(", ")}.`
              : "",
          ].join(" "),
        );
      } else {
        await cancelProductionJob(companyId, orden.id, motivo);
        await onListo();
        notifySuccess("Orden cancelada");
      }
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
      titulo={activa ? `¿Cancelar la OF ${orden.number}?` : "¿Cancelar las etapas en cola?"}
      descripcion={activa
        ? "No se puede deshacer."
        : "Esta orden ya está cerrada: solo cambian sus etapas sin material entregado."}
      ocupado={ocupado}
      onCerrar={onCerrar}
    >
      <form onSubmit={cancelar}>
        {seCancelan.length > 0 && <p>También se cancelan: <strong>{nombrar(seCancelan)}</strong>.</p>}
        {siguen.length > 0 && (
          <p>Siguen activas porque ya se trabajó en ellas: <strong>{nombrar(siguen)}</strong>.</p>
        )}
        <label>
          Motivo de cancelación
          <textarea required rows={3} minLength={5} maxLength={300} value={motivo}
            onChange={(event) => setMotivo(event.target.value)} />
        </label>
        <div className="dx-dialogo-pie">
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" variante="destructivo" cargando={ocupado} disabled={motivo.trim().length < 5}>
            {activa ? "Cancelar orden" : "Cancelar etapas"}
          </Boton>
        </div>
      </form>
    </Dialogo>
  );
}
