import { useState } from "react";
import Filtros from "../../../compartido/componentes/Filtros";
import { familiasDe } from "./etapas";
import { atrasada, compararOrdenes, cumpleFiltro } from "./situacionOrden";
import JobFamilies from "./JobFamilies";

const FILTROS = [
  { valor: "activas", nombre: "Activas" },
  { valor: "pendiente", nombre: "En cola" },
  { valor: "en_proceso", nombre: "En fabricación" },
  // El servidor entrega solo las últimas cerradas: se dicen «recientes» y no se muestran como total.
  { valor: "terminada", nombre: "Terminadas recientes" },
  { valor: "cancelada", nombre: "Canceladas recientes" },
];

/* Buscador, filtros y lista. El buscador encuentra también las etapas. */
export default function ListaOrdenes({
  jobs, items, filtro, soloAtrasadas, hoy, elegida, onFiltrar, onAtrasadas, onElegir,
}) {
  const [texto, setTexto] = useState("");
  const [sueltas, setSueltas] = useState(false);
  const nombres = new Map(items.map((item) => [item.id, item]));
  const palabras = texto.toLowerCase().split(/\s+/).filter(Boolean);
  const coincide = (orden) => {
    const item = nombres.get(orden.product_id);
    const contenido = `of ${orden.number} ${item?.code ?? ""} ${item?.name ?? ""}`.toLowerCase();
    return palabras.every((palabra) => contenido.includes(palabra));
  };
  // Buscando se mira en todas las órdenes; sin texto, mandan los filtros.
  const entra = (orden) => (palabras.length ? coincide(orden) : cumpleFiltro(orden, filtro, soloAtrasadas, hoy));

  const filas = (sueltas
    ? jobs.filter(entra).map((orden) => ({ clave: orden.id, principal: orden, familia: [orden], coinciden: new Set() }))
    : familiasDe(jobs)
      .filter((familia) => familia.ordenes.some(entra))
      .map(({ clave, principal, ordenes }) => ({
        clave,
        principal,
        familia: ordenes,
        // Si la principal no coincide, se muestran las etapas que sí.
        coinciden: new Set(entra(principal) ? [] : ordenes.filter(entra).map((orden) => orden.id)),
      })))
    .sort((a, b) => compararOrdenes(a.principal, b.principal, hoy));

  const cuantas = (valor) => jobs.filter((orden) => cumpleFiltro(orden, valor, false, hoy)).length;
  const atrasadas = jobs.filter((orden) => atrasada(orden, hoy)).length;
  const opciones = FILTROS.map((opcion) => (
    ["activas", "pendiente", "en_proceso"].includes(opcion.valor)
      ? { ...opcion, cantidad: cuantas(opcion.valor) }
      : opcion
  ));
  if (atrasadas || soloAtrasadas) opciones.push({ valor: "atrasadas", nombre: "Atrasadas", cantidad: atrasadas });
  const hayEtapas = jobs.some((orden) => orden.parent_id);

  return (
    <>
      <Filtros
        texto={texto}
        onBuscar={setTexto}
        etiqueta="Buscar número o producto"
        opciones={opciones}
        valor={soloAtrasadas ? "atrasadas" : filtro}
        onFiltrar={(valor) => {
          setTexto("");
          if (valor === "atrasadas") onAtrasadas();
          else onFiltrar(valor);
        }}
      />
      {hayEtapas && (
        <label className="dx-casilla">
          <input type="checkbox" checked={sueltas} onChange={(event) => setSueltas(event.target.checked)} />
          Ver todas las órdenes sueltas
        </label>
      )}
      {filas.length ? (
        <JobFamilies
          filas={filas}
          jobs={jobs}
          items={items}
          elegida={elegida}
          hoy={hoy}
          onElegir={onElegir}
          resetKey={`${filtro}|${soloAtrasadas}|${texto}|${sueltas}`}
        />
      ) : (
        <p className="dx-nota">{palabras.length ? "Ninguna orden coincide con la búsqueda." : "No hay órdenes en este filtro."}</p>
      )}
    </>
  );
}
