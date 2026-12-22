import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import Tabla from "../../../compartido/componentes/Tabla";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { cantidad as mostrar } from "../../../compartido/utilidades/formato";
import { checkManufacturingAvailability } from "../compartido/production";
import { EPS } from "./situacionOrden";

/* Paso 2 del alta: qué materiales pide y si alcanza el stock libre. Lo que no alcanza, primero. */
export default function MaterialesNecesarios({ lineas, items, productId, quantity }) {
  const { activeCompanyId, can } = useAuth();
  const [texto, setTexto] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const puedeComparar = can("produccion_disponibilidad", "ver") && can("stock_saldos", "ver");
  const disponibilidad = useQuery({
    queryKey: ["planning-availability", "orden-nueva", activeCompanyId, productId, quantity],
    queryFn: () => checkManufacturingAvailability(activeCompanyId, productId, quantity),
    enabled: Boolean(activeCompanyId && puedeComparar && productId),
    retry: false,
  });
  const nombres = new Map(items.map((item) => [item.id, item]));
  const libres = new Map((disponibilidad.data?.lines ?? []).map((linea) => [linea.item_id, linea]));

  const filas = lineas.map((linea) => {
    const item = nombres.get(linea.componentId);
    const stock = libres.get(linea.componentId);
    const falta = stock && !stock.infinite_stock ? Math.max(0, linea.expected - Number(stock.free)) : 0;
    return {
      id: linea.componentId,
      nombre: item?.name ?? "Material",
      codigo: item?.code ?? "",
      unidad: item?.units?.symbol ?? "",
      necesita: linea.expected,
      libre: stock ? (stock.infinite_stock ? null : Number(stock.free)) : undefined,
      falta,
    };
  }).sort((a, b) => b.falta - a.falta || a.nombre.localeCompare(b.nombre, "es"));
  const faltantes = filas.filter((fila) => fila.falta > EPS).length;
  const visibles = filas.filter((fila) => (filtro === "todos" || fila.falta > EPS)
    && `${fila.nombre} ${fila.codigo}`.toLowerCase().includes(texto.toLowerCase()));
  const con = (valor, fila) => mostrar(valor.toFixed(6), { unidad: fila.unidad });

  const columnas = [
    { clave: "nombre", titulo: "Material", render: (fila) => <>{fila.nombre} <small className="dx-nota">{fila.codigo}</small></> },
    { clave: "necesita", titulo: "Necesita", numero: true, render: (fila) => con(fila.necesita, fila) },
  ];
  if (disponibilidad.data) {
    columnas.push(
      { clave: "libre", titulo: "Stock libre", numero: true,
        render: (fila) => (fila.libre === null ? "Sin límite" : con(fila.libre ?? 0, fila)) },
      { clave: "falta", titulo: "Estado",
        render: (fila) => (fila.falta > EPS
          ? <Insignia estado="urgente">Faltan {con(fila.falta, fila)}</Insignia>
          : <Insignia estado="bien">Alcanza</Insignia>) },
    );
  }

  return (
    <section className="orden-bloque" aria-label="Materiales necesarios">
      <p role="status">
        <strong>{filas.length} {filas.length === 1 ? "material" : "materiales"}</strong>
        {disponibilidad.data && (faltantes
          ? <span className="orden-error"> · {faltantes} sin stock suficiente. Podés crear la orden igual.</span>
          : " · alcanza el stock libre.")}
        {puedeComparar && disponibilidad.isPending && " · comparando con el stock…"}
      </p>
      {disponibilidad.isError && <p role="alert" className="orden-error">{friendlyError(disponibilidad.error)}</p>}
      {filas.length > 8 && (
        <Filtros
          texto={texto}
          onBuscar={setTexto}
          etiqueta="Buscar material"
          opciones={disponibilidad.data
            ? [{ valor: "todos", nombre: "Todos", cantidad: filas.length }, { valor: "faltan", nombre: "Faltan", cantidad: faltantes }]
            : []}
          valor={filtro}
          onFiltrar={setFiltro}
        />
      )}
      <Tabla key={`${filtro}|${texto}`} columnas={columnas} filas={visibles} porPagina={25} />
    </section>
  );
}
