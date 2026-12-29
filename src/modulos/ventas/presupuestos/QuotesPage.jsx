import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Building2, Plus, ShoppingCart } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Contenido from "../../../compartido/componentes/Contenido";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import ListaDetalle from "../../../compartido/componentes/ListaDetalle";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Paginas from "../../../compartido/componentes/Paginas";
import Vacio from "../../../compartido/componentes/Vacio";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { dinero, fecha } from "../../../compartido/utilidades/formato";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { isMissingFunction } from "../compartido/pricing";
import { getCompanyProfile, listQuotes, printQuote, setQuoteStatus } from "./quotes";
import { getSalesOptions } from "../clientes/clientes";
import EditorPedido from "../pedidos/EditorPedido";
import CompanyProfileDialog from "./CompanyProfileDialog";
import DetallePresupuesto from "./DetallePresupuesto";
import { ESTADOS_PRESUPUESTO, numeroPresupuesto } from "./estadosPresupuesto";
import QuoteEditor from "./QuoteEditor";

const FILTROS = [
  { valor: "all", nombre: "Todas" },
  { valor: "abierto", nombre: "Abiertas" },
  { valor: "vencido", nombre: "Vencidas" },
  { valor: "aceptado", nombre: "Aceptadas" },
  { valor: "rechazado", nombre: "Rechazadas" },
  { valor: "cancelado", nombre: "Canceladas" },
];
const CAMBIOS = {
  aceptado: { verbo: "Marcar como aceptada", boton: "Marcar aceptada", variante: "principal" },
  abierto: { verbo: "Reabrir", boton: "Reabrir", variante: "principal" },
  rechazado: { verbo: "Marcar como rechazada", boton: "Marcar rechazada", variante: "destructivo" },
  cancelado: { verbo: "Cancelar", boton: "Cancelar cotización", variante: "destructivo" },
};
const SIZE = 25;

/*
 * Cotizaciones (vista de Pedidos): lista paginada a la izquierda y una a la derecha. La dirección
 * recuerda la abierta (?id=); ?new=1 abre el alta y ?copiar= la llena con otra.
 */
export default function QuotesPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const scope = [user?.id, activeCompanyId];
  const isAdmin = role === "administrador" && can("ventas_pedidos", "editar");
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search);
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pasando, setPasando] = useState(null); // cotización a pasar a pedido, o "" para uno sin cotización
  const editing = params.get("new") === "1" && can("ventas_pedidos", "crear");
  const opciones = useQuery({
    queryKey: ["sales-options", ...scope],
    queryFn: () => getSalesOptions(activeCompanyId),
    enabled: Boolean(activeCompanyId), retry: false,
  });

  useEffect(() => { setPage(0); }, [term, status, activeCompanyId]);
  const query = useQuery({
    queryKey: ["quotes", ...scope, term, status, page],
    queryFn: () => listQuotes(activeCompanyId, { search: term, status, page, size: SIZE }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previous) => previous,
  });
  const profile = useQuery({
    queryKey: ["company-profile", ...scope],
    queryFn: () => getCompanyProfile(activeCompanyId),
    enabled: Boolean(activeCompanyId) && can("ventas_pedidos", "ver"),
    retry: false, staleTime: 60_000,
  });
  const rows = query.data ?? [];
  const total = Number(rows[0]?.total_count ?? 0);
  const pedido = rows.find((row) => row.id === params.get("id"));
  const elegido = pedido ?? rows[0];
  const hasFilters = Boolean(search || status !== "all");
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ["quotes", ...scope] }),
    client.invalidateQueries({ queryKey: ["quote", ...scope] }),
  ]);
  const cambiar = (cambios) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) next.set(clave, valor);
      else next.delete(clave);
    }
    return next;
  }, { replace: true });

  async function print(id) {
    setBusyId(id);
    try {
      await printQuote(activeCompanyId, id, profile.data);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusyId("");
    }
  }

  async function changeStatus() {
    const { row, next } = confirm;
    setBusyId(row.id);
    try {
      await setQuoteStatus(activeCompanyId, row.id, next);
      notifySuccess(`Cotización ${ESTADOS_PRESUPUESTO[next].nombre.toLowerCase()}`, `Nº ${numeroPresupuesto(row.number)} · ${row.customer_name}`);
      await refresh();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusyId("");
      setConfirm(null);
    }
  }

  async function created(detail, company) {
    await refresh();
    setStatus("all");
    setSearch("");
    cambiar({ new: null, copiar: null, id: null });
    try {
      const pdf = await import("./quotePdf");
      pdf.downloadQuotePdf(detail, company);
    } catch (error) {
      notifyError(error);
    }
  }

  if (isMissingFunction(query.error)) {
    return (
      <Contenido>
        <p className="dx-nota" role="note">Las cotizaciones todavía no están activas en este entorno.</p>
      </Contenido>
    );
  }

  const nuevo = can("ventas_pedidos", "crear") && (
    <Boton variante="principal" onClick={() => cambiar({ new: "1" })}>
      <Plus size={17} aria-hidden="true" /> Nueva cotización
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Número, cliente o CUIT"
        onBuscar={(valor) => { setSearch(valor); cambiar({ id: null }); }}
        opciones={FILTROS}
        valor={status}
        onFiltrar={(valor) => { setStatus(valor); cambiar({ id: null }); }}
      />
      {!rows.length && !query.isPending && (
        <Vacio titulo="No hay cotizaciones con esos filtros">
          <Boton onClick={() => { setSearch(""); setStatus("all"); }}>Limpiar filtros</Boton>
        </Vacio>
      )}
      <ul className="dx-renglones">
        {rows.map((row) => {
          const estado = ESTADOS_PRESUPUESTO[row.effective_status] ?? { nombre: row.effective_status };
          return (
            <li key={row.id}>
              <Fila
                seleccionada={row.id === elegido?.id}
                onClick={() => cambiar({ id: row.id })}
                titulo={`Nº ${numeroPresupuesto(row.number)} · ${row.customer_name}`}
                detalle={`${fecha(row.created_at)} · ${dinero(row.gross_total)}`}
                fin={<Insignia estado={estado.insignia}>{estado.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={page} total={total} onCambiar={setPage} nombre={["cotización", "cotizaciones"]} />
    </>
  );

  return (
    <Contenido
      acciones={(
        <>
          <MasAcciones grupos={[[
            can("ventas_pedidos", "crear") && { nombre: "Pedido sin cotización", icono: <ShoppingCart size={16} />, onClick: () => setPasando("") },
            isAdmin && { nombre: "Datos de la empresa", icono: <Building2 size={16} />, onClick: () => setProfileOpen(true) },
          ]]} />
          {nuevo}
        </>
      )}
    >
      {profile.isSuccess && !profile.data?.tax_id && !profile.data?.address && (
        <p className="dx-nota" role="note">
          Completá los datos de la empresa (CUIT, domicilio, teléfono y logo) para que el PDF salga con el membrete completo.
          {!isAdmin && " Pedíselo a la administración."}
        </p>
      )}
      {query.error && <AvisoError titulo="No se pudieron cargar las cotizaciones" texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {query.isPending && <Esqueleto />}
      {query.data && !rows.length && !hasFilters && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay cotizaciones" texto="Una cotización es lo que le ofrecés al cliente, en PDF: no aparta mercadería ni genera deuda.">
            {nuevo}
          </Vacio>
        </div>
      )}
      {query.data && (rows.length > 0 || hasFilters) && (
        <ListaDetalle
          etiqueta="Cotizaciones"
          abierto={Boolean(pedido)}
          onVolver={() => cambiar({ id: null })}
          lista={lista}
          detalle={elegido ? (
            <DetallePresupuesto
              key={elegido.id}
              row={elegido}
              ocupado={busyId === elegido.id}
              onPdf={() => print(elegido.id)}
              onPedido={() => setPasando(elegido.id)}
              onEstado={(next) => setConfirm({ row: elegido, next })}
            />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá por número o cliente." />
          )}
        />
      )}

      {can("ventas_pedidos", "crear") && (
        <>
          <QuoteEditor key={activeCompanyId} abierto={editing} copiar={params.get("copiar")}
            onCancel={() => cambiar({ new: null, copiar: null })} onCreated={created} />
          {pasando !== null && (
            <EditorPedido abierto cotizacionId={pasando || undefined} opciones={opciones.data}
              onCerrar={() => setPasando(null)}
              onCreado={async (id) => {
                setPasando(null);
                await client.invalidateQueries();
                navigate(`/sales/pedidos?vista=pedidos&id=${id}`);
              }} />
          )}
        </>
      )}
      <CompanyProfileDialog open={profileOpen} onClose={() => setProfileOpen(false)}
        onSaved={() => client.invalidateQueries({ queryKey: ["company-profile", ...scope] })} />
      <Dialogo
        abierto={Boolean(confirm)}
        ocupado={Boolean(busyId)}
        titulo={confirm ? `¿${CAMBIOS[confirm.next].verbo} la cotización Nº ${numeroPresupuesto(confirm.row.number)}?` : ""}
        onCerrar={() => setConfirm(null)}
        pie={confirm && (
          <>
            <Boton disabled={Boolean(busyId)} onClick={() => setConfirm(null)}>Volver</Boton>
            <Boton variante={CAMBIOS[confirm.next].variante} cargando={Boolean(busyId)} onClick={changeStatus}>
              {CAMBIOS[confirm.next].boton}
            </Boton>
          </>
        )}
      >
        <p>{confirm?.row.customer_name}. Una cotización no mueve stock ni dinero: solo cambia su estado.</p>
      </Dialogo>
    </Contenido>
  );
}
