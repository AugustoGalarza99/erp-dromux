import { useState } from 'react';
import { dateTimeEs } from '../../../compartido/utilidades/display';
import { useQuery } from '@tanstack/react-query';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { listAccessAudit } from '../compartido/administration';
import { AUDITORIA_ETIQUETA } from '../../../compartido/valores';

const PAGE_SIZE = 25;

const missingMigration = (error) =>
  /Could not find the function|PGRST202|42883/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`);

/* Texto corto de lo que cambió, para personas. */
function summary(row) {
  const d = row.detail ?? {};
  if (row.action === 'rol_creado') {
    return `Rol “${d.name}” con ${(d.permissions ?? []).length} permisos`;
  }
  if (row.action === 'rol_editado') {
    const parts = [];
    if (d.name_before !== d.name_after) parts.push(`nombre: ${d.name_before} → ${d.name_after}`);
    if (d.added?.length) parts.push(`agregó ${d.added.length} permiso(s)`);
    if (d.removed?.length) parts.push(`quitó ${d.removed.length} permiso(s)`);
    return parts.join(' · ') || 'Sin cambios de permisos';
  }
  const before = d.before ?? {};
  const after = d.after ?? {};
  const parts = [];
  if (before.role !== after.role) parts.push(`rol: ${before.role} → ${after.role}`);
  if (before.active !== after.active) parts.push(after.active ? 'reactivado' : 'suspendido');
  return parts.join(' · ') || 'Sin cambios';
}

/* Quién cambió qué y cuándo. Paginado en el servidor. Solo lo ve el administrador. */
export default function AccessHistory() {
  const { activeCompanyId, user } = useAuth();
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ['access-audit', user?.id, activeCompanyId, page],
    queryFn: () => listAccessAudit(activeCompanyId, page),
    enabled: Boolean(activeCompanyId),
    placeholderData: (old) => old,
  });
  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;

  const columns = [
    { clave: 'quien', titulo: 'Quién', render: (row) => row.actor_email ?? 'Usuario' },
    { clave: 'fecha', titulo: 'Fecha', render: (row) => dateTimeEs(row.created_at) },
    {
      clave: 'que',
      titulo: 'Qué hizo',
      render: (row) => [
        AUDITORIA_ETIQUETA[row.action] ?? row.action,
        row.target_email || row.target_role_name,
      ].filter(Boolean).join(' · '),
    },
    { clave: 'detalle', titulo: 'Detalle', render: summary },
  ];

  return (
    <details className="dx-tarjeta aj-historial">
      <summary>Historial: quién cambió roles, permisos y usuarios</summary>
      <p className="dx-nota">Cada cambio queda registrado y no se puede borrar. Solo lo ve el administrador.</p>
      {query.isError && (
        <p role="alert" className="dx-error">
          {missingMigration(query.error)
            ? 'El historial necesita la migración 044 en la base.'
            : friendlyError(query.error)}
        </p>
      )}
      {query.isSuccess && !rows.length && <p>Todavía no hay cambios registrados.</p>}
      {rows.length > 0 && (
        <Tabla columnas={columns} porPagina={PAGE_SIZE}
          filas={rows.map((row, index) => ({ ...row, id: `${row.created_at}-${index}` }))} />
      )}
      <Paginas pagina={page} total={count} porPagina={PAGE_SIZE} onCambiar={setPage} nombre={['cambio', 'cambios']} />
    </details>
  );
}
