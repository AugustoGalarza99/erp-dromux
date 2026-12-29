import { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import { ACCION_ETIQUETA, GRUPO_PERMISOS_ETIQUETA } from '../../../compartido/valores';

/*
 * Permisos de un rol, módulo por módulo (diseño 045):
 *  1) ¿Puede entrar al módulo? Sí / No.
 *  2) Si puede: a qué pantallas accede y qué puede hacer en cada una (ver, crear, editar, eliminar).
 *  3) Datos sensibles (costos): decisión explícita del administrador.
 * La lista viene del catálogo del servidor.
 */
const ACTIONS = ["ver", "crear", "editar", "eliminar"].map((action) => [action, ACCION_ETIQUETA[action]]);

// "Gestionar" solo existe donde el catálogo lo declara: acá se explica qué permite en cada pantalla.
const GESTIONAR_AYUDA = {
  compras_pedidos: "Rechazar y convertir pedidos ajenos",
  produccion_ordenes: "Cancelar órdenes",
  ventas_pedidos: "Anular ventas y recibir devoluciones",
  ventas_entregas: "Anular remitos de ventas",
  ventas_cobranzas: "Anular cobros y devolver dinero",
};
const SCREEN_ACTIONS = [...ACTIONS, ["gestionar", ACCION_ETIQUETA.gestionar]];

// Pantallas que necesitan ver el stock para mostrar datos correctos (el servidor las exige junto con Stock actual).
const DEPENDENCIES = [
  { screen: 'produccion_disponibilidad', needs: 'stock_saldos', why: 'para calcular si alcanza el stock' },
  { screen: 'produccion_reposicion', needs: 'stock_saldos', why: 'para proyectar qué reponer' },
  { screen: 'produccion_ordenes', needs: 'stock_saldos', why: 'para elegir depósito y lote al entregar, devolver y terminar' },
  { screen: 'produccion_ordenes', needs: 'items', why: 'para mostrar materiales y productos' },
  { screen: 'ventas_pedidos', needs: 'ventas_clientes', why: 'para elegir a quién se le vende' },
  { screen: 'ventas_pedidos', needs: 'items', why: 'para elegir los productos' },
  { screen: 'ventas_pedidos', needs: 'stock_saldos', why: 'para saber si alcanza lo que hay' },
  { screen: 'ventas_entregas', needs: 'ventas_pedidos', why: 'para elegir la venta que se entrega' },
];

export default function PermissionsGrid({ permissions, onChange, disabled = false, catalog = [] }) {
  const screens = useMemo(
    () => catalog.filter((entry) => !entry.is_group && !entry.admin_only).sort((a, b) => a.sort - b.sort),
    [catalog],
  );
  const modules = useMemo(() => {
    const map = new Map();
    for (const screen of screens) {
      if (!map.has(screen.module)) map.set(screen.module, []);
      map.get(screen.module).push(screen);
    }
    return [...map.entries()];
  }, [screens]);

  const has = (resource, action) => permissions.some((p) => p.resource === resource && p.action === action);
  const [openState, setOpenState] = useState({});
  const isOpen = (module, rows) => openState[module]
    ?? rows.some((screen) => permissions.some((p) => p.resource === screen.resource));

  if (!catalog.length) return <p role="status" className="dx-nota">Cargando la lista de pantallas…</p>;

  const userActions = (screen) => SCREEN_ACTIONS.map(([a]) => a).filter((a) => screen.actions.includes(a));
  const without = (resources) => permissions.filter((p) => !resources.includes(p.resource));
  const setScreen = (screen, actions) => onChange([
    ...without([screen.resource]),
    ...actions.map((action) => ({ resource: screen.resource, action })),
  ]);
  const toggleAction = (screen, action) => {
    // Stock: ver se da pantalla por pantalla; registrar (crear/editar/eliminar) es todo o nada para todo el módulo (el servidor lo exige así).
    if (screen.module === 'stock' && action !== 'ver') {
      const stockRows = screen.module && modules.find(([name]) => name === 'stock')?.[1];
      if (stockRows) {
        if (has(screen.resource, action)) {
          const stockResources = stockRows.map((row) => row.resource);
          onChange(permissions.filter((p) => !(stockResources.includes(p.resource) && p.action !== 'ver')));
        } else {
          setModule(stockRows, 'all');
        }
        return;
      }
    }
    const current = userActions(screen).filter((a) => has(screen.resource, a));
    if (action === 'ver') {
      setScreen(screen, current.includes('ver') ? [] : [...current, 'ver']);
    } else {
      setScreen(screen, current.includes(action) ? current.filter((a) => a !== action) : [...new Set([...current, 'ver', action])]);
    }
  };
  const setModule = (rows, mode) => onChange([
    ...without(rows.map((screen) => screen.resource)),
    ...(mode === 'none' ? [] : rows.flatMap((screen) => (mode === 'all' ? userActions(screen) : ['ver'])
      .filter((a) => screen.actions.includes(a)).map((action) => ({ resource: screen.resource, action })))),
  ]);

  const labelOf = (resource) => catalog.find((entry) => entry.resource === resource)?.label ?? resource;
  const missing = DEPENDENCIES.filter((dep) => has(dep.screen, 'ver') && !has(dep.needs, 'ver')
    && catalog.some((entry) => entry.resource === dep.needs));
  const addMissing = () => onChange([
    ...permissions,
    ...[...new Set(missing.map((dep) => dep.needs))].map((resource) => ({ resource, action: 'ver' })),
  ]);

  return (
    <div className="dx-bloque">
      {missing.length > 0 && (
        <div className="aj-aviso" role="alert">
          <ShieldAlert size={18} aria-hidden="true" />
          <div>
            <strong>Falta un acceso que va de la mano</strong>
            <ul>
              {missing.map((dep) => (
                <li key={`${dep.screen}-${dep.needs}`}>
                  «{labelOf(dep.screen)}» necesita poder ver «{labelOf(dep.needs)}» {dep.why}.
                </li>
              ))}
            </ul>
            <Boton disabled={disabled} onClick={addMissing}>Agregar «Ver» en las pantallas que faltan</Boton>
          </div>
        </div>
      )}
      {modules.map(([module, rows]) => {
        const open = isOpen(module, rows);
        const withAccess = rows.filter((screen) => has(screen.resource, 'ver'));
        const sensitive = module === 'sensible';
        const moduleName = GRUPO_PERMISOS_ETIQUETA[module] ?? module;
        return (
          <section className="aj-modulo" key={module} aria-label={moduleName}>
            <header>
              <div>
                <h4>{moduleName}</h4>
                <span className="dx-sub">
                  {open
                    ? `${withAccess.length} de ${rows.length} ${sensitive ? 'permisos' : 'pantallas'} con acceso`
                    : sensitive ? 'Sin acceso a datos sensibles' : 'No puede entrar a este módulo'}
                </span>
              </div>
              <label className="dx-casilla">
                <input type="checkbox" role="switch" checked={open} disabled={disabled}
                  aria-label={sensitive ? 'Permitir ver datos sensibles' : `¿Puede entrar al módulo ${moduleName}?`}
                  onChange={(event) => {
                    if (event.target.checked) setOpenState({ ...openState, [module]: true });
                    else { setOpenState({ ...openState, [module]: false }); setModule(rows, 'none'); }
                  }} />
                <span>{open ? 'Puede entrar' : 'No puede entrar'}</span>
              </label>
            </header>
            {sensitive && open && (
              <p className="aj-nota">Estos datos son sensibles: tildá solo lo que este rol realmente necesita.</p>
            )}
            {open && rows.some((screen) => !screen.enforced && (screen.parent || sensitive)) && (
              <p className="aj-nota">
                {sensitive
                  ? "El servidor exigirá estos permisos desde la próxima actualización; hasta entonces se mantiene el comportamiento actual."
                  : withAccess.length > 0 && withAccess.length < rows.length
                    ? "Atención: hasta que se active el control por pantalla, el servidor solo habilita este módulo si el rol tiene TODAS sus pantallas. Un acceso parcial hoy NO le abre estas pantallas en el servidor."
                    : "Por ahora el servidor aplica el acceso a todo el módulo; el control pantalla por pantalla se activa en la próxima actualización."}
              </p>
            )}
            {open && module === 'stock' && (
              <p className="aj-nota">
                Cómo funciona Stock: <strong>Ver</strong> se da pantalla por pantalla. Si marcás <strong>Crear, Editar o Eliminar</strong> en
                cualquiera, la persona recibe acceso completo a todo Stock (movimientos, remitos e ingresos), porque todos esos movimientos
                comparten el mismo control. Cada movimiento queda registrado con quién lo hizo.
              </p>
            )}
            {open && (
              <>
                {rows.length > 1 && !sensitive && (
                  <div className="dx-grupo">
                    <Boton variante="texto" disabled={disabled} onClick={() => setModule(rows, 'all')}>Acceso total al módulo</Boton>
                    <Boton variante="texto" disabled={disabled} onClick={() => setModule(rows, 'ver')}>Solo ver todo</Boton>
                    <Boton variante="texto" disabled={disabled} onClick={() => setModule(rows, 'none')}>Quitar todo</Boton>
                  </div>
                )}
                <ul className="dx-renglones holgados">
                  {rows.map((screen) => {
                    const access = has(screen.resource, 'ver');
                    return (
                      <li key={screen.resource} className="aj-permiso">
                        <div>
                          <strong>{screen.label}</strong>
                          <span className="dx-sub">{screen.help}</span>
                        </div>
                        <div className="aj-acciones">
                          <label className="dx-casilla">
                            <input type="checkbox" checked={access} disabled={disabled}
                              aria-label={`${screen.label}: ver`} onChange={() => toggleAction(screen, 'ver')} />
                            Ver
                          </label>
                          {!sensitive && SCREEN_ACTIONS.slice(1)
                            .filter(([action]) => screen.actions.includes(action))
                            .map(([action, label]) => (
                              <label key={action} className="dx-casilla"
                                title={action === 'gestionar' ? GESTIONAR_AYUDA[screen.resource] : undefined}>
                                <input type="checkbox" aria-label={`${screen.label}: ${label}`}
                                  checked={has(screen.resource, action)} disabled={disabled || !access}
                                  onChange={() => toggleAction(screen, action)} />
                                {label}
                              </label>
                            ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>
        );
      })}

      <details className="dx-plegable">
        <summary>Resumen: qué puede y qué no puede este rol</summary>
        <div className="dx-bloque" aria-label="Resumen de accesos">
          {modules.map(([module, rows]) => {
            const yes = rows.filter((screen) => has(screen.resource, 'ver'));
            const no = rows.filter((screen) => !has(screen.resource, 'ver'));
            return (
              <p key={module}>
                <strong>{GRUPO_PERMISOS_ETIQUETA[module] ?? module}:</strong>{' '}
                {yes.length === 0 ? 'sin acceso.' : (
                  <>
                    Puede: {yes.map((s) => s.label).join(', ')}.
                    {no.length > 0 && <span className="dx-nota"> No puede: {no.map((s) => s.label).join(', ')}.</span>}
                  </>
                )}
              </p>
            );
          })}
          <p className="dx-nota">Usuarios y roles solo los gestiona el administrador.</p>
        </div>
      </details>
    </div>
  );
}
