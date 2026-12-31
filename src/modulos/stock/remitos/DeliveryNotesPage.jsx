import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Datos from "../../../compartido/componentes/Datos";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import ListaDetalle from "../../../compartido/componentes/ListaDetalle";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Paginas from "../../../compartido/componentes/Paginas";
import Tabla from "../../../compartido/componentes/Tabla";
import Vacio from "../../../compartido/componentes/Vacio";
import useLimpieza from "../../../compartido/componentes/useLimpieza";
import { usePagedList } from "../../../compartido/componentes/ListPager";
import { fecha, fechaHora } from "../../../compartido/utilidades/formato";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { FileDown, Plus } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import {
  friendlyError,
  notifyError,
  notifySuccess,
} from "../../../compartido/utilidades/notifications";
import {
  listDeliveryNotes,
  listDeliveryItems,
  voidDeliveryNote,
} from "./deliveryNotes";
import {
  listProductionJobs,
  listProductionReservationLocations,
  listProductionWarehouses,
} from "../../produccion/compartido/production";
import { formatQuantity } from "../compartido/stockNumber";
import { listSales } from "../../ventas/compartido/sales";
import ComponerRemito from "./ComponerRemito";
import StockShell from "../compartido/StockShell";
import { situacionMarca } from "../../facturacion/compartido/estados";
import { useMarcas } from "../../facturacion/compartido/marcas";
import { lotLabel } from "../../../compartido/utilidades/display";
import { logoDocumentos } from "../../../compartido/servicios/logoDocumentos";

const kinds = {
  produccion: "Para fabricación",
  materiales: "Materiales",
  productos: "Productos y semielaborados",
  venta: "Entrega de venta",
};

export default function DeliveryNotesPage() {
  const { activeCompanyId, activeCompany, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const linkedJobId = params.get("job") ?? "";
  const linkedSaleId = params.get("sale") ?? "";
  // ?nuevo=1 abre el alta (atajo de Inicio); ?ver= recuerda el remito abierto.
  const pideNuevo = params.get("nuevo") === "1" && can("stock", "crear") && can("items", "ver");
  const ver = params.get("ver") ?? "";
  const [createOpen, setCreateOpen] = useState(
    Boolean(linkedJobId || linkedSaleId || pideNuevo),
  );
  const [voidTarget, setVoidTarget] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [search, setSearch] = useState("");
  const notesQuery = useQuery({
    queryKey: ["delivery-notes", user?.id, activeCompanyId],
    queryFn: () => listDeliveryNotes(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  const itemsQuery = useQuery({
    queryKey: ["delivery-items", user?.id, activeCompanyId],
    queryFn: () => listDeliveryItems(activeCompanyId),
    enabled: Boolean(activeCompanyId && can("items", "ver")),
  });
  const warehousesQuery = useQuery({
    queryKey: ["production-warehouses", user?.id, activeCompanyId],
    queryFn: () => listProductionWarehouses(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  const salesQuery = useQuery({
    queryKey: ["sales-history", user?.id, activeCompanyId],
    queryFn: () => listSales(activeCompanyId),
    enabled: Boolean(activeCompanyId && can("ventas_pedidos", "ver")),
  });
  const jobsQuery = useQuery({
    queryKey: ["production-jobs", user?.id, activeCompanyId],
    queryFn: () => listProductionJobs(activeCompanyId),
    enabled: Boolean(activeCompanyId && can("produccion_ordenes", "ver")),
  });
  const allocationsQuery = useQuery({
    queryKey: ["production-reservation-locations", user?.id, activeCompanyId],
    queryFn: () => listProductionReservationLocations(activeCompanyId),
    enabled: Boolean(
      activeCompanyId && can("produccion_ordenes", "ver") && can("stock_saldos", "ver"),
    ),
  });
  const items = itemsQuery.data ?? [];
  const jobs = jobsQuery.data ?? [];
  const [statusFilter, setStatusFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const allNotes = notesQuery.data ?? [];
  const marcas = useMarcas({ ventas: allNotes.map((entry) => entry.sale_id) });
  const rows = allNotes.filter(
    (entry) =>
      (statusFilter === "all" ||
        (statusFilter === "anulado") === (entry.status === "anulado")) &&
      (kindFilter === "all" || entry.kind === kindFilter) &&
      `${entry.number} ${entry.recipient} ${entry.note} ${entry.delivery_note_lines
        ?.map((line) => line.item_name)
        .join(" ")}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const voidedCount = allNotes.filter((entry) => entry.status === "anulado").length;
  const hasFilters = Boolean(search || statusFilter !== "all" || kindFilter !== "all");
  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setKindFilter("all");
  };

  useEffect(() => {
    setSearch("");
    setVoidTarget(null);
    setCreateOpen(Boolean(linkedJobId || linkedSaleId || pideNuevo));
  }, [activeCompanyId, linkedJobId, linkedSaleId, pideNuevo]);

  const pager = usePagedList(rows, { pageSize: 25, resetKey: `${search}|${statusFilter}|${kindFilter}` });

  const cambiarDireccion = (cambios) => {
    setParams((actuales) => {
      const siguiente = new URLSearchParams(actuales);
      Object.entries(cambios).forEach(([clave, valor]) => {
        if (valor) siguiente.set(clave, valor); else siguiente.delete(clave);
      });
      return siguiente;
    }, { replace: true });
  };
  const abrir = (id) => cambiarDireccion({ ver: id });

  function closeCreate(force = false) {
    if (issuing && force !== true) return;
    setCreateOpen(false);
    if (linkedJobId || linkedSaleId || params.get("nuevo")) cambiarDireccion({ job: "", sale: "", nuevo: "" });
  }

  function refresh() {
    return Promise.all([
      client.invalidateQueries({
        queryKey: ["delivery-notes", user?.id, activeCompanyId],
      }),
      client.invalidateQueries({
        queryKey: ["production-jobs", user?.id, activeCompanyId],
      }),
      client.invalidateQueries({ queryKey: ["stock"] }),
      client.invalidateQueries({ queryKey: ["stock-movements"] }),
      client.invalidateQueries({ queryKey: ["job-material-balance"] }),
      client.invalidateQueries({ queryKey: ["job-material-lots"] }),
      client.invalidateQueries({ queryKey: ["delivery-balance"] }),
      client.invalidateQueries({ queryKey: ["delivery-lots"] }),
      client.invalidateQueries({ queryKey: ["erp-dashboard"] }),
      client.invalidateQueries({ queryKey: ["operational-alerts"] }),
      client.invalidateQueries({ queryKey: ["production-reservations"] }),
      client.invalidateQueries({
        queryKey: ["production-reservation-locations"],
      }),
      client.invalidateQueries({ queryKey: ["planning-availability"] }),
    ]);
  }

  async function printNote(note) {
    try {
      const { downloadDeliveryNotePdf } = await import("./deliveryNotePdf");
      const job = jobs.find((entry) => entry.id === note.job_id);
      const product = items.find((item) => item.id === job?.product_id);
      downloadDeliveryNotePdf(
        { ...note, mark: marcaDe(note) },
        activeCompany?.name,
        job && `OF ${job.number} · ${product?.name ?? "Producto"}`,
        await logoDocumentos(activeCompanyId),
      );
    } catch (error) {
      notifyError(error);
    }
  }

  async function confirmVoid(event) {
    event.preventDefault();
    if (!voidTarget || reason.trim().length < 5 || busy) return;
    setBusy(true);
    try {
      await voidDeliveryNote(activeCompanyId, voidTarget.id, reason);
      setVoidTarget(null);
      setReason("");
      await refresh();
      notifySuccess(
        "Remito anulado",
        voidTarget.kind === "venta"
          ? "Se anuló el documento. El stock de la venta no cambió."
          : "El stock volvió al depósito de origen.",
      );
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  // Marca al día de cada venta, también para quien despacha y no ve el pedido.
  const marcaDe = (note) => situacionMarca(marcas[note.sale_id])?.nombre ?? "";
  const actual = allNotes.find((entry) => entry.id === ver);
  const puedeCrear = can("stock", "crear") && can("items", "ver");
  const fallo = notesQuery.error || itemsQuery.error || jobsQuery.error;

  const lista = (
    <>
      <Filtros
        etiqueta="Número, destinatario o material"
        texto={search}
        onBuscar={setSearch}
        valor={statusFilter}
        onFiltrar={setStatusFilter}
        opciones={[
          { valor: "all", nombre: "Todos" },
          { valor: "emitido", nombre: "Entregados" },
          { valor: "anulado", nombre: "Anulados", cantidad: voidedCount },
        ]}
      />
      <Campo etiqueta="Tipo" como="select" value={kindFilter} onChange={(event) => setKindFilter(event.target.value)}>
        <option value="all">Todos los tipos</option>
        {Object.entries(kinds).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </Campo>
      {hasFilters && <Boton variante="texto" onClick={clearFilters}>Limpiar filtros</Boton>}
      {fallo && (
        <AvisoError titulo="No se pudo cargar todo" texto={friendlyError(fallo)} onReintentar={notesQuery.refetch} />
      )}
      {notesQuery.isPending && <Esqueleto />}
      {notesQuery.isSuccess && !rows.length && (
        <Vacio
          titulo={hasFilters ? "No hay remitos con esos filtros" : "Todavía no emitiste remitos"}
          texto={hasFilters
            ? "Probá con otra búsqueda o limpiá los filtros."
            : "Usá «Nuevo remito» para registrar la primera entrega."}
        />
      )}
      <ul>
        {pager.visible.map((note) => (
          <li key={note.id}>
            <Fila
              onClick={() => abrir(note.id)}
              seleccionada={note.id === ver}
              titulo={`Nº ${note.number} · ${note.recipient}`}
              detalle={`${kinds[note.kind]} · ${fecha(note.created_at)}${marcaDe(note) ? ` · ${marcaDe(note)}` : ""}`}
              fin={note.status === "anulado" && <Insignia estado="urgente">Anulado</Insignia>}
            />
          </li>
        ))}
      </ul>
      <Paginas
        pagina={pager.page}
        total={rows.length}
        porPagina={pager.size}
        onCambiar={pager.setPage}
        nombre={["remito", "remitos"]}
      />
      {allNotes.length >= 100 && <p className="dx-nota">Se buscan los últimos 100 remitos.</p>}
    </>
  );

  const lineas = actual
    ? [...(actual.delivery_note_lines ?? [])].sort((a, b) => a.line_no - b.line_no)
    : [];

  return (
    <StockShell
      actions={(
        <>
          <MasAcciones grupos={[[{ nombre: "Archivados", a: "/archivados?type=remitos" }]]} />
          {puedeCrear && (
            <Boton variante="principal" onClick={() => setCreateOpen(true)}>
              <Plus size={17} aria-hidden="true" /> Nuevo remito
            </Boton>
          )}
        </>
      )}
    >
      <ListaDetalle
        etiqueta="Remitos"
        lista={lista}
        abierto={Boolean(actual)}
        onVolver={() => abrir("")}
        detalle={actual ? (
          <DetalleRemito
            key={actual.id}
            note={actual}
            tipo={kinds[actual.kind]}
            lineas={lineas}
            onPdf={() => printNote(actual)}
            marca={marcaDe(actual)}
            onAnular={(actual.kind === "venta" ? can("ventas_entregas", "gestionar") && !actual.sale?.pedido_id : can("stock", "eliminar")) && actual.status === "emitido"
              ? () => { setVoidTarget(actual); setReason(""); }
              : null}
            onEliminado={() => abrir("")}
          />
        ) : (
          <Vacio titulo="Elegí un remito" texto="Vas a ver lo entregado y podés descargar el PDF." />
        )}
      />
      <Dialogo
        abierto={createOpen}
        ancho
        ocupado={issuing}
        titulo="Nuevo remito de entrega"
        descripcion="Confirmar un remito registra la salida de stock. En fabricación también suma el consumo real."
        onCerrar={closeCreate}
      >
        {createOpen && (
          <ComponerRemito
            items={items}
            warehouses={warehousesQuery.data ?? []}
            jobs={jobs}
            allocations={allocationsQuery.data ?? []}
            initialKind={
              linkedJobId ? "produccion" : linkedSaleId ? "venta" : "materiales"
            }
            initialJobId={linkedJobId}
            initialSaleId={linkedSaleId}
            sales={salesQuery.data ?? []}
            notes={notesQuery.data ?? []}
            onCancel={closeCreate}
            onBusyChange={setIssuing}
            onIssued={async (id) => {
              await refresh();
              closeCreate(true);
              if (id) abrir(id);
            }}
          />
        )}
      </Dialogo>
      <Dialogo
        abierto={Boolean(voidTarget)}
        ocupado={busy}
        titulo={`¿Seguro que querés anular el remito Nº ${voidTarget?.number ?? ""}?`}
        descripcion={
          voidTarget?.kind === "venta"
            ? "El remito se anula, pero la venta y su descuento de stock siguen vigentes."
            : "La anulación reingresa lo entregado al depósito original y queda registrada en el historial."
        }
        onCerrar={() => setVoidTarget(null)}
      >
        <form onSubmit={confirmVoid}>
          <p className="stk-aviso">
            {voidTarget?.kind === "venta"
              ? "Para modificar la venta, usá su gestión de devoluciones. Este botón solo anula el remito."
              : "Si está vinculado a fabricación, la orden debe seguir en proceso y lo entregado no puede haber sido devuelto."}
          </p>
          <Campo
            etiqueta="Motivo de anulación"
            como="textarea"
            required
            minLength={5}
            maxLength={300}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="dx-dialogo-pie">
            <Boton disabled={busy} onClick={() => setVoidTarget(null)}>Volver</Boton>
            <Boton type="submit" variante="destructivo" cargando={busy} disabled={reason.trim().length < 5}>
              {voidTarget?.kind === "venta" ? "Anular documento" : "Anular y devolver stock"}
            </Boton>
          </div>
        </form>
      </Dialogo>
    </StockShell>
  );
}

/* Lo entregado en un remito, con su PDF y lo que se puede hacer con él. */
function DetalleRemito({ note, tipo, lineas, marca, onPdf, onAnular, onEliminado }) {
  const { can } = useAuth();
  const limpieza = useLimpieza("remitos", note.id, `Remito ${note.number} · ${note.recipient}`, onEliminado);
  const anulado = note.status === "anulado";

  return (
    <div className="stk-detalle">
      <div className="stk-titulo">
        <h2>
          Remito Nº {note.number}
          <small>{note.recipient}</small>
        </h2>
        <Insignia estado={anulado ? "urgente" : "bien"}>{anulado ? "Anulado" : "Entregado"}</Insignia>
      </div>
      <Datos
        datos={[
          { nombre: "Fecha", valor: fecha(note.created_at) },
          { nombre: "Renglones", valor: lineas.length },
        ]}
      />
      <p className="dx-nota">
        {tipo} · {fechaHora(note.created_at)}
        {note.sale_id && ` · Venta Nº ${note.sale?.number ?? "—"} · ${note.sale?.customer_name ?? note.recipient}`}
      </p>
      {(marca || note.address || note.received_by) && (
        <p className="dx-nota">
          {[marca, note.address && `Entregar en ${note.address}`, note.received_by && `Recibió ${note.received_by}`]
            .filter(Boolean).join(" · ")}
        </p>
      )}
      {note.sale?.pedido_id && note.status === "emitido" && (
        <p className="dx-nota">
          Es la entrega de un pedido: se anula desde Ventas › Pedidos, con «Devolver o anular».
        </p>
      )}
      {note.note && <p>{note.note}</p>}
      {note.void_reason && <p className="stk-error">Motivo de anulación: {note.void_reason}</p>}
      <div className="stk-acciones">
        <Boton onClick={onPdf}>
          <FileDown size={16} aria-hidden="true" /> Descargar PDF
        </Boton>
        <MasAcciones
          grupos={[
            [note.job_id && can("produccion_ordenes", "ver")
              && { nombre: "Ver orden de fabricación", a: `/production/orders?job=${note.job_id}` }],
            [
              onAnular && { nombre: "Anular entrega", destructiva: true, onClick: onAnular },
              limpieza.permitido && {
                nombre: "Eliminar o archivar",
                destructiva: true,
                apagada: limpieza.ocupado ? "Revisando…" : undefined,
                onClick: limpieza.revisar,
              },
            ],
          ]}
        />
      </div>
      <Tabla
        clave="line_no"
        filas={lineas}
        columnas={[
          { clave: "item_name", titulo: "Material o producto" },
          { clave: "warehouse_name", titulo: "Depósito", render: (line) => line.warehouse_name || "—" },
          { clave: "lote", titulo: "Lote", render: (line) => (line.lot_code ? lotLabel(line.lot_code) : "—") },
          {
            clave: "quantity",
            titulo: "Cantidad",
            numero: true,
            render: (line) => `${formatQuantity(line.quantity)} ${line.unit_symbol}`,
          },
        ]}
      />
      {limpieza.dialogo}
    </div>
  );
}
