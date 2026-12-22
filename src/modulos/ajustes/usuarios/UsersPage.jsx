import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { listMembers, listRoles, updateMember } from '../compartido/administration';

const PAGE = 25;

export default function UsersPage() {
  const { activeCompanyId, user, role } = useAuth();
  const client = useQueryClient();
  const [saving, setSaving] = useState(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [pendingChange, setPendingChange] = useState(null);

  const membersQuery = useQuery({
    queryKey: ['members', user?.id, activeCompanyId],
    queryFn: () => listMembers(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  const rolesQuery = useQuery({
    queryKey: ['roles', user?.id, activeCompanyId],
    queryFn: () => listRoles(activeCompanyId),
    enabled: Boolean(activeCompanyId && role === 'administrador'),
  });
  const members = membersQuery.data ?? [];
  const roles = rolesQuery.data ?? [];

  function askChangeRole(member, roleId) {
    if (roleId === member.role_id || saving) return;
    setPendingChange({ member, roleId });
  }

  async function changeRole() {
    const { member, roleId } = pendingChange;
    setPendingChange(null);
    setSaving(member.user_id);
    try {
      await updateMember(activeCompanyId, member.user_id, roleId, member.active);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['members'] }),
        client.invalidateQueries({ queryKey: ['memberships'] }),
        client.invalidateQueries({ queryKey: ['permissions'] }),
      ]);
      notifySuccess('Rol actualizado', 'Los permisos de la persona se actualizaron.');
    } catch (error) {
      notifyError(error);
    } finally {
      setSaving(null);
    }
  }

  const initials = (member) => (member.display_name || member.email || '?').trim().slice(0, 2).toUpperCase();
  const term = search.trim().toLowerCase();
  const visible = members.filter((member) => (
    (!term || `${member.display_name ?? ''} ${member.email ?? ''}`.toLowerCase().includes(term))
    && (!roleFilter || member.role_id === roleFilter)
    && (!statusFilter || (statusFilter === 'active') === Boolean(member.active))
  ));
  const shown = visible.slice(0, limit);
  const active = members.filter((member) => member.active).length;
  const error = membersQuery.error || rolesQuery.error;

  return (
    <Contenido>
      {error && (
        <AvisoError titulo="No se pudo cargar el equipo" texto={friendlyError(error)}
          onReintentar={() => { membersQuery.refetch(); rolesQuery.refetch(); }} />
      )}
      {membersQuery.isPending && <Esqueleto />}
      {membersQuery.data && (
        <section className="dx-tarjeta" aria-label="Personas del equipo">
          <div className="aj-barra">
            <Filtros
              texto={search}
              etiqueta="Nombre o correo"
              onBuscar={(texto) => { setSearch(texto); setLimit(PAGE); }}
              opciones={[
                { valor: '', nombre: 'Todas', cantidad: members.length },
                { valor: 'active', nombre: 'Activas', cantidad: active },
                { valor: 'suspended', nombre: 'Suspendidas', cantidad: members.length - active },
              ]}
              valor={statusFilter}
              onFiltrar={(valor) => { setStatusFilter(valor); setLimit(PAGE); }}
            />
            {role === 'administrador' && (
              <select className="aj-selector" aria-label="Filtrar por rol" value={roleFilter}
                onChange={(event) => { setRoleFilter(event.target.value); setLimit(PAGE); }}>
                <option value="">Todos los roles</option>
                {roles.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            )}
          </div>
          {!visible.length && (
            <Vacio titulo={members.length ? 'Ninguna persona coincide' : 'Todavía no hay personas en el equipo'} />
          )}
          <ul className="dx-renglones holgados">
            {shown.map((member) => (
              <li key={member.user_id} className="dx-renglon">
                <div className="aj-persona">
                  <span className="aj-inicial" aria-hidden="true">{initials(member)}</span>
                  <span>
                    <strong>{member.display_name || member.email?.split('@')[0]}</strong>
                    <span className="dx-sub">{member.email}</span>
                  </span>
                </div>
                <div className="dx-grupo">
                  <Insignia estado={member.active ? 'bien' : 'atencion'}>
                    {member.active ? 'Activa' : 'Suspendida'}
                  </Insignia>
                  {role === 'administrador' ? (
                    <select className="aj-selector" aria-label={`Rol de ${member.display_name || member.email}`}
                      value={member.role_id} disabled={saving === member.user_id || rolesQuery.isPending}
                      onChange={(event) => askChangeRole(member, event.target.value)}>
                      {roles.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                    </select>
                  ) : <span>{member.role_name}</span>}
                </div>
              </li>
            ))}
          </ul>
          {visible.length > shown.length && (
            <div className="dx-tabla-pie">
              <span>{shown.length} de {visible.length}</span>
              <Boton onClick={() => setLimit(limit + PAGE)}>Mostrar más</Boton>
            </div>
          )}
        </section>
      )}
      <ConfirmDeleteDialog
        open={Boolean(pendingChange)}
        intent="primary"
        title="¿Cambiar el rol de esta persona?"
        description={pendingChange
          ? `${pendingChange.member.display_name || pendingChange.member.email} pasará a "${roles.find((entry) => entry.id === pendingChange.roleId)?.name ?? ''}". Sus permisos cambian de inmediato y queda registrado en el historial de accesos.`
          : ''}
        confirmLabel="Cambiar rol"
        onCancel={() => setPendingChange(null)}
        onConfirm={changeRole}
      />
    </Contenido>
  );
}
