/* Estados de un presupuesto; «vencido» sale de la fecha de validez. */
export const ESTADOS_PRESUPUESTO = {
  abierto: { nombre: "Abierto", insignia: "" },
  vencido: { nombre: "Vencido", insignia: "atencion" },
  aceptado: { nombre: "Aceptado", insignia: "bien" },
  rechazado: { nombre: "Rechazado", insignia: "urgente" },
  cancelado: { nombre: "Cancelado", insignia: "urgente" },
};

export const numeroPresupuesto = (numero) => String(numero).padStart(5, "0");
