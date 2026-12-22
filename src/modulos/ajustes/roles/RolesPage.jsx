import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Lock, Plus, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess, friendlyError } from '../../../compartido/utilidades/notifications';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Vacio from '../../../compartido/componentes/Vacio';
import { contar } from '../../../compartido/utilidades/plural';
import {
  listMembers, listRoles, listRolePermissions, listPermissionCatalog, saveRole,
} from '../compartido/administration';
import PermissionsGrid from './PermissionsGrid';
import AccessHistory from './AccessHistory';
import { conNombres } from './nombresPermisos';
import { ROLE_TEMPLATES, applyTemplate } from './roleTemplates';

// Clave estable de una lista de permisos, para saber si hay cambios sin guardar.
const keyOf = (list) => [...list].map((p) => `${p.resource}:${p.action}`).sort().join('|');

export default function RolesPage() {
  const { activeCompanyId, role: myRole, user, startViewAs } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [permissions, setPermissions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pregunta, setPregunta] = useState(null);
  const [search, setSearch] = useState('');
  const [baseline, setBaseline] = useState({ name: '', permissions: '' });

  const rolesQuery = useQuery({
    queryKey: ['roles', user?.id, activeCompanyId],
    queryFn: () => listRoles(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  const permissionsQuery = useQuery({
    queryKey: ['role-permissions', user?.id, activeCompanyId],
    queryFn: () => listRolePermissions(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  const membersQuery = useQuery({
    queryKey: ['members', user?.id, activeCompanyId],
    queryFn: () => listMembers(activeCompanyId),
    enabled: Boolean(activeCompanyId && myRole === 'administrador'),
  });
  const catalogQuery = useQuery({
    queryKey: ['permission-catalog', user?.id],
    queryFn: listPermissionCatalog,
    staleTime: 5 * 60_000,
  });

  const catalog = useMemo(() => conNombres(catalogQuery.data ?? []), [catalogQuery.data]);
  // Los permisos de módulo completo los deriva el servidor: la pantalla solo maneja pantallas.
  const groups = useMemo(
    () => new Set(catalog.filter((entry) => entry.is_group || entry.admin_only).map((entry) => entry.resource)),
    [catalog],
  );
  // "Gestionar" solo se conserva en las pantallas cuyo catálogo lo declara.
  const manageable = useMemo(
    () => new Set(catalog.filter((entry) => (entry.actions ?? []).includes('gestionar')).map((entry) => entry.resource)),
    [catalog],
  );

  const roles = rolesQuery.data ?? [];
  const memberCount = useMemo(() => {
    const map = new Map();
    (membersQuery.data ?? []).forEach((member) => map.set(member.role_id, (map.get(member.role_id) ?? 0) + 1));
    return map;
  }, [membersQuery.data]);
  const selected = roles.find((role) => role.id === selectedId);
  const adminSelected = selected?.code === 'administrador';
  // Solo el administrador gestiona roles (migración 044); el servidor lo exige igual.
  const canSave = myRole === 'administrador' && !adminSelected;
  const editing = Boolean(selected) || selectedId === 'new';

  const visibleRoles = useMemo(() => {
    const term = search.trim().toLowerCase();
    return roles.filter((role) => !term || `${role.name} ${role.code}`.toLowerCase().includes(term));
  }, [roles, search]);

  useEffect(() => {
    if (!selected) return;
    const loaded = (permissionsQuery.data ?? [])
      .filter((permission) => permission.role_id === selected.id
        && (permission.action !== 'gestionar' || manageable.has(permission.resource))
        && !groups.has(permission.resource))
      .map(({ resource, action }) => ({ resource, action }));
    setName(selected.name);
    setCode(selected.code);
    setPermissions(loaded);
    setBaseline({ name: selected.name, permissions: keyOf(loaded) });
    setError('');
  }, [selected, permissionsQuery.data, catalog]);

  const dirty = editing && (name.trim() !== baseline.name || keyOf(permissions) !== baseline.permissions);

  // Con cambios sin guardar se pregunta antes; sin cambios se sigue directo.
  const siDescarta = (accion) => {
    if (!dirty) {
      accion();
      return;
    }
    setPregunta({
      titulo: '¿Descartar los cambios?',
      texto: 'Tenés cambios sin guardar en este rol. Si seguís, se pierden.',
      boton: 'Descartar cambios',
      accion,
    });
  };

  const choose = (id) => {
    if (id === selectedId) return;
    siDescarta(() => {
      setSelectedId(id);
      setError('');
      if (id === 'new') startNew();
    });
  };

  function startNew() {
    const initial = [{ resource: 'inicio', actions: ['ver'] }];
    const list = initial.flatMap(({ resource, actions }) => actions.map((action) => ({ resource, action })));
    setSelectedId('new');
    setName('');
    setCode('');
    setPermissions(list);
    setBaseline({ name: '', permissions: keyOf(list) });
    setError('');
  }

  const discard = () => {
    if (selected) {
      const loaded = (permissionsQuery.data ?? [])
        .filter((permission) => permission.role_id === selected.id
          && (permission.action !== 'gestionar' || manageable.has(permission.resource))
          && !groups.has(permission.resource))
        .map(({ resource, action }) => ({ resource, action }));
      setName(selected.name);
      setPermissions(loaded);
    } else {
      startNew();
    }
    setError('');
  };

  const useTemplate = (id) => {
    const template = ROLE_TEMPLATES.find((entry) => entry.id === id);
    if (!template) return;
    const aplicar = () => {
      setPermissions(applyTemplate(template, catalog));
      if (!name.trim() && selectedId === 'new') setName(template.label);
    };
    if (permissions.length <= 1) {
      aplicar();
      return;
    }
    setPregunta({
      titulo: '¿Reemplazar los permisos marcados?',
      texto: `Quedan los de la plantilla «${template.label}». No se guarda hasta que lo confirmes con el botón de guardar.`,
      boton: 'Reemplazar',
      accion: aplicar,
    });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const id = await saveRole(
        activeCompanyId,
        selected ?? null,
        name.trim(),
        (selected ? selected.code : code).trim().toLowerCase(),
        permissions,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['roles', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['role-permissions', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['permissions', user.id, activeCompanyId] }),
        queryClient.invalidateQueries({ queryKey: ['access-audit', user.id, activeCompanyId] }),
      ]);
      if (id) setSelectedId(id);
      setBaseline({ name: name.trim(), permissions: keyOf(permissions) });
      notifySuccess(selected ? 'Rol actualizado' : 'Rol creado', name.trim());
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  const permissionCount = permissions.filter((p) => p.action === 'ver' && !groups.has(p.resource)).length;
  const people = selected ? memberCount.get(selected.id) ?? 0 : 0;

  const nuevo = myRole === 'administrador' && (
    <Boton variante="principal" onClick={() => choose('new')}>
      <Plus size={17} aria-hidden="true" /> Nuevo rol
    </Boton>
  );
  const loadError = rolesQuery.error || permissionsQuery.error;

  const volver = () => siDescarta(() => {
    setSelectedId(null);
    setError('');
  });

  const lista = (
    <>
      <Filtros texto={search} etiqueta="Buscar rol" onBuscar={setSearch} />
      {!visibleRoles.length && <Vacio titulo="No hay roles que coincidan" />}
      <ul className="dx-renglones">
        {visibleRoles.map((role) => (
          <li key={role.id}>
            <Fila
              seleccionada={selectedId === role.id}
              onClick={() => choose(role.id)}
              icono={role.code === 'administrador' ? <Lock size={18} /> : <ShieldCheck size={18} />}
              titulo={role.name}
              detalle={[
                role.code === 'administrador' ? 'Acceso total' : null,
                membersQuery.data ? contar(memberCount.get(role.id) ?? 0, 'persona', 'personas') : null,
              ].filter(Boolean).join(' · ')}
            />
          </li>
        ))}
      </ul>
    </>
  );

  const detalle = !editing ? (
    <Vacio titulo="Elegí un rol de la lista"
      texto="Vas a ver qué puede hacer y vas a poder cambiarlo. Con «Nuevo rol» podés empezar desde una plantilla." />
  ) : (
    <form className="dx-ficha" onSubmit={handleSave}>
      <header className="dx-ficha-cabeza">
        <div>
          <h2>{selected ? selected.name : (name.trim() || 'Rol nuevo')}</h2>
          {selected && (
            <p>
              {contar(people, 'persona tiene', 'personas tienen')} este rol ·{' '}
              {adminSelected ? 'acceso total' : contar(permissionCount, 'pantalla con acceso', 'pantallas con acceso')}
            </p>
          )}
        </div>
        {selected && !adminSelected && myRole === 'administrador' && (
          <Boton onClick={() => { startViewAs(selected); navigate('/'); }}>
            <Eye size={16} aria-hidden="true" /> Ver cómo lo ve este rol
          </Boton>
        )}
      </header>
      {adminSelected && (
        <p className="aj-nota">El rol administrador está protegido: conserva todos los permisos y no se puede editar.</p>
      )}
      <div className="dx-pares">
        <Campo etiqueta="Nombre del rol" required maxLength={60} disabled={!canSave} value={name}
          onChange={(event) => setName(event.target.value)} placeholder="Ej.: Responsable de depósito" />
        {!selected && (
          <Campo etiqueta="Código interno" required pattern="[a-z][a-z0-9_]{1,39}" disabled={!canSave} value={code}
            onChange={(event) => setCode(event.target.value.toLowerCase())} placeholder="Ej.: deposito"
            ayuda="Solo minúsculas, números y guion bajo. No se puede cambiar después." />
        )}
        {canSave && (
          <Campo etiqueta="Empezar desde una plantilla" como="select" value=""
            onChange={(event) => useTemplate(event.target.value)}
            ayuda="Solo marca casillas; revisalas antes de guardar.">
            <option value="">Elegir plantilla…</option>
            {ROLE_TEMPLATES.map((template) => <option key={template.id} value={template.id}>{template.label}</option>)}
          </Campo>
        )}
      </div>

      <section className="dx-bloque" aria-label="Permisos del rol">
        <div>
          <h3>Qué puede hacer este rol</h3>
          <p className="dx-nota">Para cada módulo, elegí si puede entrar, a qué pantallas y con qué acciones.</p>
        </div>
        <PermissionsGrid permissions={permissions} onChange={setPermissions} disabled={!canSave} catalog={catalog} />
      </section>

      {error && <p role="alert" className="dx-error">{error}</p>}

      {canSave && (
        <div className={`aj-guardar ${dirty ? 'con-cambios' : ''}`} role="region" aria-label="Guardar cambios">
          <span>{dirty ? 'Tenés cambios sin guardar.' : 'Sin cambios pendientes.'}</span>
          <div className="dx-grupo">
            <Boton disabled={!dirty || busy} onClick={discard}>
              <RotateCcw size={16} aria-hidden="true" /> Descartar
            </Boton>
            <Boton type="submit" variante="principal" cargando={busy}
              disabled={!dirty || !name.trim() || (!selected && !code.trim())}>
              <Save size={16} aria-hidden="true" /> {selected ? 'Guardar cambios' : 'Crear rol'}
            </Boton>
          </div>
        </div>
      )}
    </form>
  );

  return (
    <Contenido acciones={nuevo}>
      {loadError && (
        <AvisoError titulo="No se pudieron cargar los roles" texto={friendlyError(loadError)}
          onReintentar={() => { rolesQuery.refetch(); permissionsQuery.refetch(); }} />
      )}
      {rolesQuery.isPending && <Esqueleto />}
      {rolesQuery.data && (
        <ListaDetalle etiqueta="Roles de la empresa" abierto={editing} onVolver={volver}
          lista={lista} detalle={detalle} />
      )}
      {myRole === 'administrador' && <AccessHistory />}
      <ConfirmDeleteDialog
        open={Boolean(pregunta)}
        intent="primary"
        title={pregunta?.titulo}
        description={pregunta?.texto}
        confirmLabel={pregunta?.boton}
        onCancel={() => setPregunta(null)}
        onConfirm={() => {
          pregunta.accion();
          setPregunta(null);
        }}
      />
    </Contenido>
  );
}
