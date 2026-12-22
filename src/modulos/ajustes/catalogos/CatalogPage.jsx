import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Contenido from '../../../compartido/componentes/Contenido';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess, friendlyError } from '../../../compartido/utilidades/notifications';
import {
  listCatalog,
  saveCatalog,
  setCatalogActive,
} from './catalogs';
import { MAGNITUD_ETIQUETA } from '../../../compartido/valores';

const configurations = {
  unidades: {
    title: 'Unidades de medida',
    singular: 'unidad',
    plural: ['unidad', 'unidades'],
    fields: [
      { key: 'code', label: 'Código', placeholder: 'ej: kg', required: true },
      { key: 'name', label: 'Nombre', placeholder: 'ej: Kilogramo', required: true },
      { key: 'symbol', label: 'Símbolo', placeholder: 'ej: kg', required: true },
      {
        key: 'dimension', label: 'Magnitud', required: true,
        options: Object.entries(MAGNITUD_ETIQUETA),
      },
    ],
    detail: (item) => `${item.symbol} · ${MAGNITUD_ETIQUETA[item.dimension] ?? item.dimension}`,
  },
  categorias: {
    title: 'Categorías',
    singular: 'categoría',
    plural: ['categoría', 'categorías'],
    fields: [
      { key: 'code', label: 'Código', placeholder: 'ej: generales', required: true },
      { key: 'name', label: 'Nombre', placeholder: 'ej: Materiales generales', required: true },
      { key: 'description', label: 'Descripción', placeholder: 'Opcional' },
    ],
    detail: (item) => item.description || item.code,
  },
  depositos: {
    title: 'Depósitos',
    singular: 'depósito',
    plural: ['depósito', 'depósitos'],
    newLabel: 'Nuevo depósito',
    fields: [
      { key: 'code', label: 'Código', placeholder: 'ej: central', required: true },
      { key: 'name', label: 'Nombre', placeholder: 'ej: Depósito central', required: true },
      { key: 'location', label: 'Ubicación', placeholder: 'Dirección o sector, opcional' },
    ],
    detail: (item) => item.location || item.code,
  },
};

function cleanForm(config) {
  return Object.fromEntries(config.fields.map((field) => [field.key, '']));
}

export default function CatalogPage({ resource }) {
  const config = configurations[resource];
  const { activeCompanyId, can, user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => cleanForm(config));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setPage(0);
    setSearch('');
    setEditing(null);
    setOpen(false);
    setForm(cleanForm(config));
    setError('');
  }, [resource, activeCompanyId]);

  const query = useQuery({
    queryKey: ['catalog', user?.id, activeCompanyId, resource, page, search],
    queryFn: () => listCatalog(resource, activeCompanyId, page, search),
    enabled: Boolean(activeCompanyId),
  });

  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;
  const canEdit = can(resource, 'editar');

  const refresh = () => queryClient.invalidateQueries({
    queryKey: ['catalog', user?.id, activeCompanyId, resource],
  });

  const close = () => {
    setOpen(false);
    setEditing(null);
    setForm(cleanForm(config));
    setError('');
  };

  const startNew = () => {
    close();
    setOpen(true);
  };

  const startEditing = (item) => {
    setEditing(item);
    setForm(Object.fromEntries(
      config.fields.map((field) => [field.key, item[field.key] ?? '']),
    ));
    setError('');
    setOpen(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setBusy(true);

    try {
      const wasEditing = Boolean(editing);
      await saveCatalog(resource, activeCompanyId, editing?.id, form);
      await refresh();
      close();
      notifySuccess(
        wasEditing ? 'Registro actualizado' : 'Registro creado',
        `${config.singular}: ${form.name.trim()}`,
      );
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (item) => {
    setError('');
    setBusy(true);

    try {
      await setCatalogActive(resource, activeCompanyId, item.id, !item.active);
      await refresh();
      close();
      notifySuccess(item.active ? 'Registro desactivado' : 'Registro activado', item.name);
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  const nuevo = can(resource, 'crear') && (
    <Boton variante="principal" onClick={startNew}>
      <Plus size={17} aria-hidden="true" /> {config.newLabel ?? `Nueva ${config.singular}`}
    </Boton>
  );

  return (
    <Contenido acciones={nuevo}>
      {query.error && (
        <AvisoError titulo={`No se pudo cargar: ${config.title}`} texto={friendlyError(query.error)}
          onReintentar={() => query.refetch()} />
      )}
      {query.isPending && <Esqueleto />}
      {query.data && (
        <section className="dx-tarjeta" aria-label={config.title}>
          <Filtros texto={search} etiqueta="Buscar por nombre"
            onBuscar={(texto) => { setSearch(texto); setPage(0); }} />
          {!rows.length && (search.trim() ? (
            <Vacio titulo="Nada coincide con la búsqueda" />
          ) : (
            <Vacio titulo={`Todavía no hay ${config.plural[1]}`}
              texto="Creá lo básico antes de cargar materiales y productos.">
              {nuevo}
            </Vacio>
          ))}
          <ul className="dx-renglones holgados">
            {rows.map((item) => (
              <li key={item.id} className="dx-renglon">
                <div>
                  <strong>{item.name}</strong>
                  <span className="dx-sub">{[item.code, config.detail(item) === item.code ? null : config.detail(item)].filter(Boolean).join(' · ')}</span>
                </div>
                <div className="dx-grupo">
                  {!item.active && <Insignia estado="atencion">Inactivo</Insignia>}
                  {canEdit && (
                    <Boton aria-label={`Editar ${item.name}`} onClick={() => startEditing(item)}>Editar</Boton>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Paginas pagina={page} total={count} onCambiar={setPage} nombre={config.plural} />
        </section>
      )}

      {open && (
        <Dialogo
          abierto
          ocupado={busy}
          titulo={editing ? `Editar ${config.singular}` : (config.newLabel ?? `Nueva ${config.singular}`)}
          onCerrar={close}
        >
          <form onSubmit={handleSave}>
            {config.fields.map((field) => (
              <Campo
                key={field.key}
                etiqueta={`${field.label}${field.required ? '' : ' (opcional)'}`}
                como={field.options ? 'select' : 'input'}
                required={field.required}
                disabled={busy}
                value={form[field.key] ?? ''}
                {...(field.options ? {} : {
                  maxLength: field.key === 'description' ? 500
                    : field.key === 'location' ? 250
                      : field.key === 'symbol' ? 12 : 100,
                  pattern: field.key === 'code' ? '[a-z][a-z0-9_]*' : undefined,
                  title: field.key === 'code' ? 'Empezá con una letra minúscula; después solo minúsculas, números y guion bajo (ej.: kg, caja_x6).' : undefined,
                  placeholder: field.placeholder,
                })}
                ayuda={field.key === 'code' ? 'Minúsculas, números y guion bajo.' : undefined}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  [field.key]: field.key === 'code'
                    ? event.target.value.toLowerCase().replace(/\s+/g, '_')
                    : event.target.value,
                }))}
              >
                {field.options && (
                  <>
                    <option value="">Seleccionar magnitud</option>
                    {field.options.map(([value, label]) => (
                      <option value={value} key={value}>{label}</option>
                    ))}
                  </>
                )}
              </Campo>
            ))}
            {error && <p role="alert" className="dx-error">{error}</p>}
            <div className="dx-dialogo-pie">
              {editing && canEdit && (
                <Boton disabled={busy} onClick={() => toggleActive(editing)}>
                  {editing.active ? 'Desactivar' : 'Volver a activar'}
                </Boton>
              )}
              <Boton type="submit" variante="principal" cargando={busy}>
                {editing ? 'Guardar cambios' : 'Crear'}
              </Boton>
            </div>
          </form>
        </Dialogo>
      )}
    </Contenido>
  );
}
