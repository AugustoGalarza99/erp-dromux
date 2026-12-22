import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { documentSettings, packagingTypes } from '../compartido/productionDocuments';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';

const PAGE_SIZE = 25;

export default function WorkOrderOptions({ value, onChange }) {
  const { activeCompanyId: company, user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const settings = useQuery({
    queryKey: ['production-document-settings', user?.id, company],
    queryFn: () => documentSettings(company),
    enabled: Boolean(company),
  });
  const packaging = useQuery({
    queryKey: ['packaging-types', user?.id, company, page, search, 'activos'],
    queryFn: () => packagingTypes(company, page, search, { soloActivos: true }),
    enabled: Boolean(company),
  });
  const count = packaging.data?.count ?? 0;
  // Sin envases activos no se ofrece envasar. Buscando o paginando, la sección se mantiene.
  const showPackaging = Boolean(search) || page > 0 || count > 0 || value.packaging.length > 0;
  const labels = settings.data?.observation_labels ?? [];
  const error = settings.error || packaging.error;

  if (!showPackaging && !labels.length && !error) return null;

  return (
    <section className="production-work-options">
      {showPackaging && (
        <>
          <h3>Envasado previsto (opcional)</h3>
          <label>
            Buscar presentación
            <input
              value={search}
              placeholder="Nombre de la presentación"
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </label>
          {(packaging.data?.rows ?? []).map((entry) => (
            <label key={entry.id} className="work-option-row">
              <span>
                <strong>{entry.name}</strong>
                <small> · {Number(entry.capacity).toLocaleString('es-AR')} {entry.unit?.symbol} por envase</small>
              </span>
              <input
                type="number"
                min="0"
                max="999999999"
                step="1"
                placeholder="Cantidad de envases"
                value={value.packaging.find((row) => row.id === entry.id)?.count ?? ''}
                onChange={(event) => {
                  const rows = value.packaging.filter((row) => row.id !== entry.id);
                  if (Number(event.target.value) > 0)
                    rows.push({ id: entry.id, count: event.target.value });
                  onChange({ ...value, packaging: rows });
                }}
              />
            </label>
          ))}
          <p>
            {contar(value.packaging.length, 'presentación seleccionada', 'presentaciones seleccionadas')}.
            {' '}El envasado describe la distribución; los envases físicos se descuentan como materiales de la fórmula.
          </p>
          {count > PAGE_SIZE && (
            <div className="production-two-columns">
              <button
                type="button"
                className="button outline"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="button outline"
                disabled={(page + 1) * PAGE_SIZE >= count}
                onClick={() => setPage(page + 1)}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {friendlyError(error)}
        </p>
      )}
      {labels.length > 0 && <h3>Controles y observaciones</h3>}
      {labels.map((label) => (
        <label key={label}>
          {label}
          <textarea
            maxLength={500}
            rows={2}
            value={value.observations[label] ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                observations: { ...value.observations, [label]: event.target.value },
              })
            }
          />
        </label>
      ))}
    </section>
  );
}
