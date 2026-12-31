import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link } from "react-router-dom";
import { Ban, Copy, FileDown, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Datos from "../../../compartido/componentes/Datos";
import Insignia from "../../../compartido/componentes/Insignia";
import LoQueSigue from "../../../compartido/componentes/LoQueSigue";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Pasos from "../../../compartido/componentes/Pasos";
import Tabla from "../../../compartido/componentes/Tabla";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { hasInternalId } from "../../../compartido/utilidades/display";
import { cantidad, dinero, fecha } from "../../../compartido/utilidades/formato";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { contar } from "../../../compartido/utilidades/plural";
import { numeroPedido } from "../pedidos/estadoPedido";
import { getQuoteSource } from "../pedidos/pedidos";
import { getQuote } from "./quotes";
import { ESTADOS_PRESUPUESTO, numeroPresupuesto } from "./estadosPresupuesto";

/* Si el perfil del autor guarda un identificador interno en lugar de un nombre, no se muestra. */
const authorOf = (label) => (!label || hasInternalId(label) ? "Usuario" : label);

const COLUMNAS = [
  { clave: "item_name", titulo: "Producto", render: (line) => (
    <span>{line.item_name}<small className="dx-sub">{line.item_code || "Sin cargar"}{Number(line.discount_percent) > 0 ? ` · descuento ${line.discount_percent} %` : ""}</small></span>
  ) },
  { clave: "quantity", titulo: "Cantidad", numero: true, render: (line) => cantidad(line.quantity, { unidad: line.unit_symbol }) },
  { clave: "unit_price", titulo: "Precio c/u", numero: true, render: (line) => dinero(line.unit_price) },
  { clave: "line_total", titulo: "Importe", numero: true, render: (line) => dinero(line.line_total) },
];

export default function DetallePresupuesto({ row, ocupado, onPdf, onEstado, onPedido }) {
  const { activeCompanyId, user, can, role } = useAuth();
  const navigate = useNavigate();
  const detail = useQuery({
    queryKey: ["quote", user?.id, activeCompanyId, row.id],
    queryFn: () => getQuote(activeCompanyId, row.id),
    enabled: Boolean(activeCompanyId),
    retry: false,
  });
  const origen = useQuery({
    queryKey: ["quote-source", user?.id, activeCompanyId, row.id],
    queryFn: () => getQuoteSource(activeCompanyId, row.id),
    enabled: Boolean(activeCompanyId),
    retry: false,
  });
  const pedido = origen.data?.pedido;
  const estado = ESTADOS_PRESUPUESTO[row.effective_status] ?? { nombre: row.effective_status };
  const puedeEditar = can("ventas_pedidos", "editar");
  const puedeCrear = can("ventas_pedidos", "crear");
  const esAdmin = role === "administrador" && puedeEditar;
  const abierto = row.status === "abierto";
  const vencido = row.effective_status === "vencido";
  const cerrada = row.status === "rechazado" || row.status === "cancelado";
  // Sin saber si ya tiene pedido no se ofrece crear otro.
  const puedePasar = puedeCrear && !cerrada && origen.isSuccess && !pedido;

  let sigue;
  if (pedido) {
    sigue = { titulo: `Ya es el pedido Nº ${numeroPedido(pedido.numero)}`, texto: "Lo que falta entregar se sigue desde el pedido." };
  } else if (cerrada) {
    sigue = { titulo: `Cotización ${estado.nombre.toLowerCase()}`, texto: "No tiene nada pendiente." };
  } else if (vencido) {
    sigue = { titulo: `Venció el ${fecha(row.valid_until)}`, texto: "Si el cliente la acepta, el pedido sale con los precios de hoy: vas a ver qué cambió antes de confirmar." };
  } else if (abierto) {
    sigue = { titulo: "Esperando respuesta del cliente", texto: `Válida hasta el ${fecha(row.valid_until)}. Si acepta, pasa a pedido sin volver a cargar nada.` };
  } else {
    sigue = { titulo: "Aceptada, sin pedido", texto: "Pasala a pedido para apartar la mercadería." };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Cotización Nº {numeroPresupuesto(row.number)}</h2>
          <p>{row.customer_name}</p>
        </div>
        <div className="dx-grupo">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[
            [
              { nombre: "Descargar PDF", icono: <FileDown size={16} />, onClick: onPdf, apagada: ocupado ? "Preparando…" : undefined },
              puedeCrear && { nombre: "Duplicar", icono: <Copy size={16} />,
                onClick: () => navigate(`/sales/pedidos?vista=cotizaciones&new=1&copiar=cotizacion:${row.id}`) },
              abierto && !vencido && puedeEditar && { nombre: "Marcar aceptada sin pedido", icono: <ThumbsUp size={16} />, onClick: () => onEstado("aceptado") },
              vencido && esAdmin && abierto && { nombre: "Aceptar con el precio anterior", icono: <ThumbsUp size={16} />, onClick: () => onEstado("aceptado") },
              !abierto && !pedido && esAdmin && { nombre: "Reabrir", icono: <RotateCcw size={16} />, onClick: () => onEstado("abierto") },
            ],
            [
              abierto && puedeEditar && { nombre: "Rechazada", icono: <ThumbsDown size={16} />, onClick: () => onEstado("rechazado") },
              abierto && puedeEditar && { nombre: "Cancelar cotización", icono: <Ban size={16} />, onClick: () => onEstado("cancelado"), destructiva: true },
            ],
          ]} />
        </div>
      </header>

      <Pasos
        pasos={["Cotización", "Pedido", "Entrega"]}
        actual={pedido ? { por_autorizar: 1, confirmado: 2 }[pedido.estado] ?? 3 : 0}
        cortado={cerrada ? 0 : undefined}
      />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {puedePasar && (
          <Boton variante="principal" disabled={ocupado} onClick={onPedido}>
            {vencido ? "Ver precios y pasar a pedido" : abierto ? "El cliente aceptó: pasar a pedido" : "Pasar a pedido"}
          </Boton>
        )}
        {pedido && <Link className="dx-boton" to={`/sales/pedidos?vista=pedidos&id=${pedido.id}`}>Ver el pedido</Link>}
      </LoQueSigue>

      <div className="vta-datos">
        <Datos datos={[
          { nombre: "Total con IVA", valor: dinero(row.gross_total) },
          { nombre: "Neto", valor: dinero(row.net_total) },
          { nombre: "Fecha", valor: fecha(row.created_at) },
          { nombre: "Válida hasta", valor: fecha(row.valid_until) },
        ]} />
      </div>
      <p className="dx-nota">{contar(Number(row.line_count), "producto", "productos")} · armada por {authorOf(row.created_by_label)}</p>

      <section className="dx-bloque">
        <h3>Productos</h3>
        {detail.error && <p role="alert" className="dx-error">{friendlyError(detail.error)}</p>}
        {detail.isPending && <p className="dx-nota">Buscando el detalle…</p>}
        {detail.data && <Tabla columnas={COLUMNAS} filas={detail.data.lines ?? []} clave="line_no" porPagina={25} />}
      </section>
    </div>
  );
}
