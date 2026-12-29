/* Estados de una cotización; «vencido» sale de la fecha de validez. */
export const ESTADOS_PRESUPUESTO = {
  abierto: { nombre: "Abierta", insignia: "" },
  vencido: { nombre: "Vencida", insignia: "atencion" },
  aceptado: { nombre: "Aceptada", insignia: "bien" },
  rechazado: { nombre: "Rechazada", insignia: "urgente" },
  cancelado: { nombre: "Cancelada", insignia: "urgente" },
};

export const numeroPresupuesto = (numero) => String(numero).padStart(5, "0");
