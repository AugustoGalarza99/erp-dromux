import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "../compartido/contextos/AuthContext";
import { createCompany } from "../compartido/servicios/core";
import {
  friendlyError,
  notifyError,
  notifySuccess,
} from "../compartido/utilidades/notifications";
import Login from "../modulos/acceso/Login";
import MarcoIngreso from "../modulos/acceso/MarcoIngreso";
import Boton from "../compartido/componentes/Boton";
import Campo from "../compartido/componentes/Campo";
import Dashboard from "../modulos/inicio/Dashboard";
import AdminLayout from "../compartido/componentes/AdminLayout";
import ConVistas from "../compartido/componentes/ConVistas";
import Restringida from "../compartido/componentes/Restringida";
import { modulos, redirecciones } from "./mapa";
import {
  ArchivesPage, CatalogPage, CostsPage, CustomersPage, DeliveryNotesPage, FormulasPage, GuidePage,
  ItemEditor, ItemsPage, ManufacturingAvailabilityPage, MovementsPage, PackagingPage, PriceListsPage,
  ProductionDocumentSettings, ProductionOrdersPage, ProductionOverview, ProductionPlanningPage,
  ProductionStatsPage, EnvasadoPage, ProfilePage, PurchaseOrdersPage, PurchaseRequestsPage, PurchasesOverview,
  CobranzasPage, EntregasPage, MostradorPage, PedidosPage, QuotesPage, ReplenishmentPage, ReportsPage, RolesPage, SalesOrdersPage,
  SalesOverview, StockOverview, StockPage, SupplierAccountsPage, SuppliersPage, TreasuryPage,
  UpdatesPage, UsersPage, VendedoresPage, PorFacturarPage, ComprobantesPage, PuntosVentaPage, LibroIvaPage, VentasReportPage,
} from "./pantallas";
// Muestrario de piezas: en la versión publicada no existe ni la ruta ni el archivo.
const PiezasPage = import.meta.env.DEV ? lazy(() => import("../modulos/ayuda/PiezasPage")) : null;

function SetupCompany() {
  const { refresh, signOut } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");

    try {
      await createCompany(name.trim());
      await refresh();
      notifySuccess("Empresa creada", name.trim());
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MarcoIngreso titulo="Creá tu empresa"
      texto="Escribí el nombre para comenzar. Tu cuenta tendrá el rol administrador.">
      <form onSubmit={handleSubmit}>
        <Campo etiqueta="Nombre de la empresa" required minLength={2} maxLength={100} value={name}
          onChange={(event) => setName(event.target.value)} />
        {error && <p role="alert" className="dx-error">{error}</p>}
        <Boton type="submit" variante="principal" cargando={busy}>Crear empresa</Boton>
      </form>
      <Boton variante="texto" onClick={signOut}>Cerrar sesión</Boton>
    </MarcoIngreso>
  );
}

function PermissionGate({ resource, anyOf, action = "ver", adminOnly = false, children }) {
  const { can, role, planIncluye } = useAuth();
  const inPlan = (anyOf ?? [resource]).some((entry) => planIncluye(entry));
  const allowed = (!adminOnly || role === "administrador")
    && (anyOf ?? [resource]).some((entry) => can(entry, action));

  if (!inPlan || !allowed) return <Restringida fueraDelPlan={!inPlan} />;

  return children;
}

// Cada dirección del mapa y lo que muestra. Las que tienen vistas eligen según ?vista=.
const contenidos = {
  "/inventory": <StockOverview />,
  "/inventory/stock": <StockPage />,
  "/inventory/items": <ItemsPage />,
  "/inventory/movements": <MovementsPage />,
  "/inventory/delivery-notes": <DeliveryNotesPage />,
  "/production": <ProductionOverview />,
  "/production/orders": <ProductionOrdersPage />,
  "/production/planning": (
    <ConVistas
      ruta="/production/planning"
      contenidos={{ plan: ProductionPlanningPage, alcanza: ManufacturingAvailabilityPage }}
    />
  ),
  "/production/replenishment": <ReplenishmentPage />,
  "/production/formulas": <FormulasPage />,
  "/production/envasado": (
    <ConVistas
      ruta="/production/envasado"
      contenidos={{ envasar: EnvasadoPage, presentaciones: PackagingPage }}
    />
  ),
  "/sales": <SalesOverview />,
  "/sales/pedidos": (
    <ConVistas ruta="/sales/pedidos" contenidos={{ pedidos: PedidosPage, cotizaciones: QuotesPage, entregas: EntregasPage }} />
  ),
  "/sales/orders": <ConVistas ruta="/sales/orders" contenidos={{ ventas: SalesOrdersPage, mostrador: MostradorPage }} />,
  "/sales/cobranzas": <CobranzasPage />,
  "/sales/customers": <CustomersPage />,
  "/sales/vendedores": <VendedoresPage />,
  "/sales/lista-precios": <PriceListsPage />,
  "/facturacion": <PorFacturarPage />,
  "/facturacion/comprobantes": <ComprobantesPage />,
  "/facturacion/puntos-de-venta": <PuntosVentaPage />,
  "/facturacion/libro-iva": <LibroIvaPage />,
  "/purchases": <PurchasesOverview />,
  "/purchases/requests": <PurchaseRequestsPage />,
  "/purchases/orders": <PurchaseOrdersPage />,
  "/purchases/suppliers": <SuppliersPage />,
  "/purchases/accounts": <SupplierAccountsPage />,
  "/finance/treasury": <TreasuryPage />,
  "/finance/costs": <CostsPage />,
  "/reports": <ReportsPage />,
  "/reports/sales": <VentasReportPage />,
  "/reports/production": <ProductionStatsPage />,
  "/settings/users": <UsersPage />,
  "/settings/roles": <RolesPage />,
  "/settings/lists": (
    <ConVistas
      ruta="/settings/lists"
      contenidos={{
        depositos: () => <CatalogPage resource="depositos" />,
        unidades: () => <CatalogPage resource="unidades" />,
        categorias: () => <CatalogPage resource="categorias" />,
      }}
    />
  ),
  "/settings/production-documents": <ProductionDocumentSettings />,
  "/archivados": <ArchivesPage />,
};

// Lleva una dirección anterior a la nueva sin perder los parámetros que traía.
function Redirigir({ a }) {
  const { search, hash } = useLocation();
  const [pathname, propios] = a.split("?");
  const parametros = new URLSearchParams(search);
  new URLSearchParams(propios).forEach((valor, clave) => parametros.set(clave, valor));
  const consulta = parametros.toString();
  return <Navigate to={{ pathname, search: consulta ? `?${consulta}` : "", hash }} replace />;
}

function SuspendedCompany({ companies }) {
  const { signOut, refresh } = useAuth();

  return (
    <MarcoIngreso titulo="El acceso a tu empresa está suspendido"
      texto={`${companies.map((item) => item.companies.name).join(", ")}. Contactá al administrador del servicio para regularizar la cuenta.`}>
      <Boton variante="principal" onClick={refresh}>Comprobar estado</Boton>
      <Boton variante="texto" onClick={signOut}>Cerrar sesión</Boton>
    </MarcoIngreso>
  );
}

function SupportAccess() {
  const {
    activeCompany,
    activeCompanyId,
    memberships,
    setActiveCompanyId,
    openSupportCompany,
    signOut,
  } = useAuth();
  const ownCompanies = memberships.filter((item) => item.roles?.code !== "soporte");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function enter(event) {
    event.preventDefault();
    if (busy || reason.trim().length < 8) return;
    setBusy(true);
    setError("");
    try {
      await openSupportCompany(activeCompanyId, reason);
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <MarcoIngreso titulo="Acceso de soporte"
      texto={`Para trabajar en ${activeCompany?.name}, indicá el motivo. Vas a tener acceso completo durante 4 horas y el ingreso quedará registrado.`}>
      <form onSubmit={enter}>
        <Campo etiqueta="Motivo de acceso" required minLength={8} maxLength={300} value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Ej.: asistencia solicitada por el cliente" />
        {error && <p role="alert" className="dx-error">{error}</p>}
        <Boton type="submit" variante="principal" cargando={busy} disabled={reason.trim().length < 8}>
          Ingresar
        </Boton>
      </form>
      {ownCompanies.map((item) => (
        <Boton key={item.company_id} variante="texto" onClick={() => setActiveCompanyId(item.company_id)}>
          Volver a {item.companies.name}
        </Boton>
      ))}
      <Boton variante="texto" onClick={signOut}>Cerrar sesión</Boton>
    </MarcoIngreso>
  );
}

function Gate() {
  const {
    user,
    authLoading,
    error,
    memberships,
    suspendedCompanies,
    supportNeedsAccess,
    can,
  } = useAuth();

  if (authLoading) {
    return (
      <MarcoIngreso titulo="Preparando tu empresa">
        <p className="dx-nota" role="status">Un momento, estamos cargando tu acceso.</p>
      </MarcoIngreso>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  if (error) {
    return (
      <MarcoIngreso titulo="No pudimos cargar tu acceso" texto={friendlyError(error)}>
        <Boton variante="principal" onClick={() => window.location.reload()}>Reintentar</Boton>
      </MarcoIngreso>
    );
  }

  if (!memberships.length && suspendedCompanies.length) {
    return <SuspendedCompany companies={suspendedCompanies} />;
  }
  if (!memberships.length) return <SetupCompany />;

  if (supportNeedsAccess) return <SupportAccess />;

  if (!can("inicio", "ver")) {
    return (
      <MarcoIngreso titulo="Acceso limitado"
        texto="Tu cuenta no tiene permiso para ver el inicio. Pedí acceso al administrador." />
    );
  }

  return <AdminLayout />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {PiezasPage && (
        <Route path="/piezas" element={<Suspense fallback={null}><PiezasPage /></Suspense>} />
      )}
      <Route element={<Gate />}>
        <Route index element={<Dashboard />} />
        <Route path="/mi-perfil" element={<ProfilePage />} />
        <Route path="/ayuda" element={<GuidePage />} />
        <Route path="/actualizaciones" element={<UpdatesPage />} />
        {modulos.flatMap((modulo) => modulo.pantallas).filter((pantalla) => pantalla.ruta !== "/")
          .map((pantalla) => (
            <Route
              key={pantalla.ruta}
              path={pantalla.ruta}
              element={pantalla.libre ? contenidos[pantalla.ruta] : (
                <PermissionGate anyOf={pantalla.recursos} adminOnly={pantalla.soloAdmin}>
                  {contenidos[pantalla.ruta]}
                </PermissionGate>
              )}
            />
          ))}
        <Route
          path="/inventory/items/new"
          element={
            <PermissionGate resource="items" action="crear">
              <ItemEditor />
            </PermissionGate>
          }
        />
        <Route
          path="/inventory/items/:itemId"
          element={
            <PermissionGate resource="items">
              <ItemEditor />
            </PermissionGate>
          }
        />
        {redirecciones.map(({ desde, a }) => (
          <Route key={desde} path={desde} element={<Redirigir a={a} />} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
