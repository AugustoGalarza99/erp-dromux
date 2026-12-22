import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { precargar } from "../../aplicacion/pantallas";
import { permitida, ubicar } from "../../aplicacion/mapa";
import { guideSections } from "../../modulos/ayuda/guideContent";
import CargaPantalla from "./CargaPantalla";
import LimitePantalla from "./LimitePantalla";
import { Building2, ChevronDown, ChevronLeft, CircleHelp, Menu, Search, X } from "lucide-react";
import { useAuth } from "../contextos/AuthContext";
import { notifyError, notifySuccess } from "../utilidades/notifications";
import NotificationCenter from "../../modulos/inicio/avisos/NotificationCenter";
import ActionDialog from "./ActionDialog";
import CommandPalette from "./CommandPalette";
import ViewAsBar from "./ViewAsBar";
import { ContextoAcciones } from "./Acciones";
import MenuPrincipal from "./MenuPrincipal";
import MenuCuenta from "./MenuCuenta";
import PestanasModulo from "./PestanasModulo";
import PanelAyuda from "./PanelAyuda";

// Desde este ancho el menú queda fijo; por debajo es un panel que se abre (mismo corte que marco.css).
const menuFijo = window.matchMedia("(min-width: 821px)");
const seguirMenuFijo = (avisar) => {
  menuFijo.addEventListener("change", avisar);
  return () => menuFijo.removeEventListener("change", avisar);
};
const CLAVE_MENU = "dromux:menu-angosto";

export default function AdminLayout() {
  const {
    activeCompany,
    memberships,
    setActiveCompanyId,
    can,
    role,
    viewingAs,
    openSupportCompany,
    isSupport,
  } = useAuth();
  const location = useLocation();
  const donde = ubicar(location.pathname);
  const modulo = donde?.modulo;
  const pantalla = donde?.pantalla;
  const enInicio = modulo?.id === "inicio";
  // Pestañas: las pantallas permitidas; la actual siempre, aunque se haya llegado sin permiso.
  const pestanas = (modulo?.pantallas ?? [])
    .map((entrada) => ({ ...entrada, bloqueada: !permitida(entrada, { can, role }) }))
    .filter((entrada) => !entrada.bloqueada || entrada.ruta === pantalla.ruta);
  const guia = guideSections.find((seccion) => seccion.title.toLowerCase() === modulo?.guia);
  const [menuOpen, setMenuOpen] = useState(false);
  const [prefiereAngosto, setPrefiereAngosto] = useState(() => localStorage.getItem(CLAVE_MENU) === "si");
  const fijo = useSyncExternalStore(seguirMenuFijo, () => menuFijo.matches);
  const angosto = fijo && prefiereAngosto;
  // Con el menú a la vista, las pantallas están ahí y el título dice cuál es; si no, lo dicen las pestañas.
  const nombrarPantalla = fijo && modulo?.pantallas.length > 1;
  const [searchOpen, setSearchOpen] = useState(false);
  const [ayuda, setAyuda] = useState(false);
  const [hueco, setHueco] = useState(null);
  const [supportTarget, setSupportTarget] = useState(null);
  const [supportReason, setSupportReason] = useState("");
  const [supportBusy, setSupportBusy] = useState(false);
  const abrirMenu = useRef(null);
  const cerrarMenu = useRef(null);
  const menuEstabaAbierto = useRef(false);

  // Al navegar se cierran el menú de celular y la ayuda.
  useEffect(() => {
    setMenuOpen(false);
    setAyuda(false);
  }, [location.pathname]);

  // En pantallas chicas el foco entra al menú al abrirlo y vuelve al botón al cerrarlo.
  useEffect(() => {
    if (menuOpen) cerrarMenu.current?.focus();
    else if (menuEstabaAbierto.current) abrirMenu.current?.focus();
    menuEstabaAbierto.current = menuOpen;
    if (!menuOpen) return undefined;
    const onKey = (event) => event.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    document.title = pantalla && !enInicio
      ? [modulo?.nombre, pantalla.nombre, "Dromux"].filter(Boolean).join(" · ")
      : "Dromux ERP";
  }, [modulo, pantalla, enInicio]);

  // Al pasar o enfocar un enlace, la pantalla se empieza a descargar.
  const anticipar = (event) => {
    const enlace = event.target.closest?.("a[href]");
    if (enlace) precargar(enlace.getAttribute("href"));
  };

  const cambiarAncho = () => {
    localStorage.setItem(CLAVE_MENU, prefiereAngosto ? "no" : "si");
    setPrefiereAngosto(!prefiereAngosto);
  };

  async function switchSupportCompany(event) {
    event.preventDefault();
    if (!supportTarget || supportReason.trim().length < 8 || supportBusy)
      return;
    setSupportBusy(true);
    try {
      await openSupportCompany(supportTarget.company_id, supportReason);
      notifySuccess("Empresa seleccionada", supportTarget.companies.name);
      setSupportTarget(null);
      setSupportReason("");
      setMenuOpen(false);
    } catch (error) {
      notifyError(error);
    } finally {
      setSupportBusy(false);
    }
  }

  return (
    <div
      className={`app-shell dx-marco ${viewingAs ? "has-view-as" : ""} ${angosto ? "menu-angosto" : ""}`}
      data-modulo={modulo?.id ?? "ajustes"}
    >
      {/* Con teclado: primera parada, para no recorrer el menú en cada pantalla. */}
      <a className="dx-saltar" href="#contenido">Ir al contenido</a>
      <aside
        id="menu-lateral"
        className={`dx-menu ${menuOpen ? "abierto" : ""}`}
        onPointerOver={anticipar}
        onFocus={anticipar}
      >
        <div className="dx-marca">
          <span className="dx-marca-signo">D</span>
          <span className="dx-marca-nombre">DROMUX</span>
          <button
            ref={cerrarMenu}
            type="button"
            className="dx-redondo dx-cerrar-menu"
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar menú"
          >
            <X size={20} />
          </button>
        </div>

        <button
          type="button"
          className="dx-ancho-menu"
          onClick={cambiarAncho}
          aria-expanded={!angosto}
          aria-controls="menu-lateral"
          aria-label={angosto ? "Ensanchar menú" : "Angostar menú"}
          title={angosto ? "Ensanchar menú" : "Angostar menú"}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>

        <div className="dx-empresa" title={angosto ? activeCompany?.name : undefined}>
          <Building2 size={18} aria-hidden="true" />
          <select
            aria-label="Empresa activa"
            value={activeCompany?.id ?? ""}
            onChange={(event) => {
              const target = memberships.find(
                (item) => item.company_id === event.target.value,
              );
              if (target?.roles?.code === "soporte") {
                setSupportTarget(target);
              } else {
                setActiveCompanyId(event.target.value);
              }
            }}
          >
            {memberships.map((membership) => (
              <option key={membership.company_id} value={membership.company_id}>
                {membership.companies.name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </div>

        <MenuPrincipal activo={modulo?.id} ruta={pantalla?.ruta} angosto={angosto} />
      </aside>
      <ActionDialog
        open={!!supportTarget}
        busy={supportBusy}
        title="Entrar como soporte"
        description={`El acceso a ${supportTarget?.companies.name ?? "esta empresa"} será completo durante 4 horas; el ingreso y el motivo quedan registrados.`}
        onClose={() => setSupportTarget(null)}
      >
        <form onSubmit={switchSupportCompany}>
          <label>
            Motivo del acceso
            <textarea
              required
              minLength={8}
              maxLength={300}
              value={supportReason}
              onChange={(event) => setSupportReason(event.target.value)}
              placeholder="Ej.: revisión solicitada por el responsable de la empresa"
            />
          </label>
          <div className="erp-action-dialog-actions">
            <button
              type="button"
              className="button outline"
              disabled={supportBusy}
              onClick={() => setSupportTarget(null)}
            >
              Cancelar
            </button>
            <button
              className="button primary"
              disabled={supportBusy || supportReason.trim().length < 8}
            >
              {supportBusy ? "Ingresando…" : "Ingresar como soporte"}
            </button>
          </div>
        </form>
      </ActionDialog>

      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />

      {menuOpen && (
        <button
          type="button"
          className="dx-velo"
          aria-label="Cerrar navegación"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="main-area">
        <header className="dx-cabecera">
          <button
            ref={abrirMenu}
            type="button"
            className="dx-redondo dx-abrir-menu"
            aria-expanded={menuOpen}
            aria-controls="menu-lateral"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menú"
          >
            <Menu size={21} />
          </button>
          <div className="dx-titulo">
            {pantalla && !enInicio && (
              <h1>
                {nombrarPantalla && <span>{modulo.nombre} <span aria-hidden="true">›</span> </span>}
                {nombrarPantalla ? pantalla.nombre : modulo?.nombre ?? pantalla.nombre}
              </h1>
            )}
          </div>
          {isSupport && (
            <span className="support-readonly">Soporte · acceso completo</span>
          )}
          <button
            type="button"
            className="dx-buscador"
            onClick={() => setSearchOpen(true)}
            aria-label="Buscar en el sistema (Ctrl+K)"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search size={18} aria-hidden="true" />
            <span>Buscar</span>
            <kbd>Ctrl K</kbd>
          </button>
          {pantalla?.ayuda && (
            <button
              type="button"
              className="dx-redondo"
              onClick={() => setAyuda(true)}
              aria-label="Ayuda de esta pantalla"
              aria-haspopup="dialog"
            >
              <CircleHelp size={20} aria-hidden="true" />
            </button>
          )}
          <NotificationCenter />
          <MenuCuenta />
        </header>

        {!fijo && pestanas.length > 1 && (
          <PestanasModulo
            key={modulo.id}
            etiqueta={`Pantallas de ${modulo.nombre}`}
            pantallas={pestanas}
            actual={pantalla.ruta}
          />
        )}

        <ContextoAcciones.Provider value={hueco}>
          <main id="contenido" tabIndex={-1} className="content" onPointerOver={anticipar} onFocus={anticipar}>
            {pantalla && !enInicio && (
              <div className="dx-proposito">
                <p>{pantalla.frase}</p>
                <div ref={setHueco} />
              </div>
            )}
            <div className="dx-contenido" key={pantalla?.ruta}>
              <LimitePantalla clave={location.pathname}>
                <Suspense fallback={<CargaPantalla />}>
                  <Outlet />
                </Suspense>
              </LimitePantalla>
            </div>
          </main>
        </ContextoAcciones.Provider>

        {pantalla?.ayuda && (
          <PanelAyuda
            abierto={ayuda}
            titulo={`Ayuda: ${pantalla.nombre}`}
            pasos={pantalla.ayuda}
            onCerrar={() => setAyuda(false)}
          >
            {guia && (
              <Link className="dx-ayuda-guia" to={`/ayuda#${modulo.guia}`} onClick={() => setAyuda(false)}>
                Ver la guía completa
              </Link>
            )}
          </PanelAyuda>
        )}
        <ViewAsBar />
        <footer className="footer">
          ERP Dromux <span>·</span> Gestión de tu empresa
        </footer>
      </div>
    </div>
  );
}
