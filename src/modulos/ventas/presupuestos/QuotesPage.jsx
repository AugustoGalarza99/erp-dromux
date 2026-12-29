import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Building2, Plus } from "lucide-react";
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
import { getCompanyProfile, getQuote, listQuotes, setQuoteStatus } from "./quotes";
import CompanyProfileDialog from "./CompanyProfileDialog";
import DetallePresupuesto from "./DetallePresupuesto";
import { ESTADOS_PRESUPUESTO, numeroPresupuesto } from "./estadosPresupuesto";
import QuoteEditor from "./QuoteEditor";

const FILTROS = [
  { valor: "all", nombre: "Todos" },
  { valor: "abierto", nombre: "Abiertos" },
  { valor: "vencido", nombre: "Vencidos" },
  { valor: "aceptado", nombre: "Aceptados" },
  { valor: "rechazado", nombre: "Rechazados" },
  { valor: "cancelado", nombre: "Cancelados" },
];
const CAMBIOS = {
  aceptado: { verbo: "Marcar como aceptado", boton: "Marcar aceptado", variante: "principal" },
  abierto: { verbo: "Reabrir", boton: "Reabrir", variante: "principal" },
  rechazado: { verbo: "Marcar como rechazado", boton: "Marcar rechazado", variante: "destructivo" },
  cancelado: { verbo: "Cancelar", boton: "Cancelar presupuesto", variante: "destructivo" },
};
const SIZE = 25;

async function printQuote(companyId, quoteId, profile) {
  const [detail, company, pdf] = await Promise.all([
    getQuote(companyId, quoteId),
    profile ?? getCompanyProfile(companyId),
    import("./quotePdf"), // se carga recién al imprimir: no pesa en el resto de la aplicación
  ]);
  pdf.downloadQuotePdf(detail, company);
}

/*
 * Presupuestos: lista paginada a la izquierda y uno a la derecha. La dirección recuerda el abierto
 * (?id=) y ?new=1 abre el alta.
 */
export default function QuotesPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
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
  const editing = params.get("new") === "1" && can("ventas_pedidos", "crear");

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
      notifySuccess(`Presupuesto ${ESTADOS_PRESUPUESTO[next].nombre.toLowerCase()}`, `Nº ${numeroPresupuesto(row.number)} · ${row.customer_name}`);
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
    cambiar({ new: null, id: null });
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
        <p className="dx-nota" role="note">Los presupuestos todavía no están activos en este entorno.</p>
      </Contenido>
    );
  }

  const nuevo = can("ventas_pedidos", "crear") && (
    <Boton variante="principal" onClick={() => cambiar({ new: "1" })}>
      <Plus size={17} aria-hidden="true" /> Nuevo presupuesto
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
        <Vacio titulo="No hay presupuestos con esos filtros">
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
      <Paginas pagina={page} total={total} onCambiar={setPage} nombre={["presupuesto", "presupuestos"]} />
    </>
  );

  return (
    <Contenido
      acciones={(
        <>
          {isAdmin && (
            <MasAcciones grupos={[[{ nombre: "Datos de la empresa", icono: <Building2 size={16} />, onClick: () => setProfileOpen(true) }]]} />
          )}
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
      {query.error && <AvisoError titulo="No se pudieron cargar los presupuestos" texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {query.isPending && <Esqueleto />}
      {query.data && !rows.length && !hasFilters && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay presupuestos" texto="Un presupuesto es una cotización en PDF: no descuenta stock ni genera deuda.">
            {nuevo}
          </Vacio>
        </div>
      )}
      {query.data && (rows.length > 0 || hasFilters) && (
        <ListaDetalle
          etiqueta="Presupuestos"
          abierto={Boolean(pedido)}
          onVolver={() => cambiar({ id: null })}
          lista={lista}
          detalle={elegido ? (
            <DetallePresupuesto
              key={elegido.id}
              row={elegido}
              ocupado={busyId === elegido.id}
              onPdf={() => print(elegido.id)}
              onEstado={(next) => setConfirm({ row: elegido, next })}
            />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá por número o cliente." />
          )}
        />
      )}

      {can("ventas_pedidos", "crear") && (
        <QuoteEditor key={activeCompanyId} abierto={editing} onCancel={() => cambiar({ new: null })} onCreated={created} />
      )}
      <CompanyProfileDialog open={profileOpen} onClose={() => setProfileOpen(false)}
        onSaved={() => client.invalidateQueries({ queryKey: ["company-profile", ...scope] })} />
      <Dialogo
        abierto={Boolean(confirm)}
        ocupado={Boolean(busyId)}
        titulo={confirm ? `¿${CAMBIOS[confirm.next].verbo} el presupuesto Nº ${numeroPresupuesto(confirm.row.number)}?` : ""}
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
        <p>{confirm?.row.customer_name}. Un presupuesto no mueve stock ni dinero: solo cambia su estado.</p>
      </Dialogo>
    </Contenido>
  );
}
