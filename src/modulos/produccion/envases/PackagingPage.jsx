import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { packagingTypes, savePackaging } from '../compartido/productionDocuments';
import { searchItemOptions } from '../../stock/items/items';
import { listProductionItems } from '../compartido/production';
import { asignarEnvaseVacio } from '../envasado/envasado';
import { notifyError, notifySuccess, friendlyError } from '../../../compartido/utilidades/notifications';
import ProductionShell from '../compartido/ProductionShell';
import { contar } from '../../../compartido/utilidades/plural';

const empty = { id: '', name: '', capacity: '', unit_id: '', active: true, item_envase_id: '' };
const PAGE_SIZE = 25;

export default function PackagingPage() {
  const { activeCompanyId: company, user, can } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [inputSearch, setInputSearch] = useState('');
  const search = useDebouncedValue(inputSearch);
  const [unitSearch, setUnitSearch] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const canEdit = can('produccion_envasado', 'editar');

  const query = useQuery({
    queryKey: ['packaging-types', user?.id, company, page, search],
    queryFn: () => packagingTypes(company, page, search),
    enabled: Boolean(company),
  });
  const units = useQuery({
    queryKey: ['item-options', user?.id, company, 'unit', unitSearch],
    queryFn: () => searchItemOptions(company, 'unit', unitSearch),
    enabled: Boolean(company && form),
  });
  const items = useQuery({
    queryKey: ['production-items', user?.id, company],
    queryFn: () => listProductionItems(company),
    enabled: Boolean(company && form),
  });
  const vacios = (items.data ?? []).filter((item) => ['insumo', 'materia_prima'].includes(item.item_type));
  const options = [form?.unit, ...(units.data ?? [])].filter(
    (entry, index, all) => entry && all.findIndex((other) => other?.id === entry.id) === index,
  );
  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const isNew = form && !form.id;

  useEffect(() => {
    setPage(0);
    setForm(null);
  }, [company]);
  useEffect(() => setPage(0), [search]);

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const id = await savePackaging(company, form);
      const previo = rows.find((row) => row.id === form.id)?.item_envase_id ?? '';
      if ((form.item_envase_id || '') !== previo) {
        await asignarEnvaseVacio(company, id, form.item_envase_id || null);
      }
      await client.invalidateQueries({ queryKey: ['packaging-types'] });
      notifySuccess(
        isNew ? 'Presentación creada' : 'Presentación actualizada',
        `${form.name.trim()} · ${Number(form.capacity).toLocaleString('es-AR')} por envase`,
      );
      setForm(null);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const nueva = canEdit && (
    <Boton variante="principal" onClick={() => setForm(empty)}>
      <Plus size={17} aria-hidden="true" /> Nueva presentación
    </Boton>
  );

  return (
    <ProductionShell
      actions={nueva && <div className="dx dx-pantalla-acciones">{nueva}</div>}
    >
    <section className="dx dx-resumen envases-pantalla">
      <p className="dx-nota">
        La presentación describe cómo se reparte lo fabricado. Si le asignás un envase vacío, se descuenta
        del stock al envasar.
      </p>

      {query.error && <AvisoError titulo="No se pudieron cargar las presentaciones"
        texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {query.isPending && <Esqueleto />}

      {query.data && <div className="dx-tarjeta">
        <Filtros texto={inputSearch} onBuscar={setInputSearch} etiqueta="Buscar presentación" />
        {!rows.length && (
          <Vacio
            titulo={search ? 'No hay presentaciones con ese nombre' : 'Todavía no definiste presentaciones'}
            texto={search
              ? 'Probá con otra palabra.'
              : 'Creá la primera para indicar el envasado previsto en las órdenes de fabricación.'}
          >
            {!search && nueva}
          </Vacio>
        )}

        {rows.length > 0 && (
          <div className="dx-tabla-marco">
            <table className="dx-tabla">
              <thead>
                <tr>
                  <th scope="col">Presentación</th>
                  <th scope="col" className="num">Capacidad por envase</th>
                  <th scope="col">Estado</th>
                  <th scope="col"><span className="dx-solo-lector">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-titulo="Presentación"><strong>{row.name}</strong></td>
                    <td className="num" data-titulo="Capacidad">
                      {Number(row.capacity).toLocaleString('es-AR')} {row.unit?.symbol}
                    </td>
                    <td data-titulo="Estado">
                      <Insignia estado={row.active ? 'bien' : ''}>{row.active ? 'Activa' : 'Inactiva'}</Insignia>
                    </td>
                    <td className="num" data-titulo="">
                      {canEdit && (
                        <Boton
                          aria-label={`Editar ${row.name}`}
                          onClick={() => setForm({ ...row, capacity: String(row.capacity), item_envase_id: row.item_envase_id ?? '' })}
                        >
                          <Pencil size={15} aria-hidden="true" /> Editar
                        </Boton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {count > PAGE_SIZE && (
          <nav className="mod-pager" aria-label="Paginación de presentaciones">
            <span className="mod-pager-count">{contar(count, 'presentación', 'presentaciones')}</span>
            <div className="mod-pager-buttons">
              <button type="button" aria-label="Página anterior" disabled={!page}
                onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
              <span aria-live="polite">Página {page + 1} de {pages}</span>
              <button type="button" aria-label="Página siguiente" disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
            </div>
          </nav>
        )}
      </div>}

      <Dialogo
        abierto={Boolean(form)}
        titulo={isNew ? 'Nueva presentación' : 'Editar presentación'}
        descripcion="Indicá cómo se llama, cuánto contiene cada envase y en qué unidad."
        ocupado={busy}
        onCerrar={() => setForm(null)}
      >
        {form && (
          <form onSubmit={save}>
            <label>
              Nombre de la presentación *
              <input
                required
                minLength={2}
                maxLength={100}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Ej.: Caja de 12 unidades, Bolsa de 25 kg, Rollo de 50 m"
              />
            </label>
            <label>
              Capacidad por envase *
              <input
                required
                type="number"
                min="0.000001"
                step="0.000001"
                value={form.capacity}
                onChange={(event) => setForm({ ...form, capacity: event.target.value })}
              />
            </label>
            <label>
              Unidad *
              <select
                required
                value={form.unit_id}
                onChange={(event) => setForm({ ...form, unit_id: event.target.value })}
              >
                <option value="">Seleccionar unidad</option>
                {options.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name} ({unit.symbol})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Filtrar unidades
              <input
                type="search"
                value={unitSearch}
                placeholder="Escribí para acotar la lista de unidades"
                onChange={(event) => setUnitSearch(event.target.value)}
              />
            </label>
            {units.error && (
              <p className="envases-error" role="alert">{friendlyError(units.error)}</p>
            )}
            <label>
              Envase vacío que se descuenta (opcional)
              <select
                value={form.item_envase_id}
                onChange={(event) => setForm({ ...form, item_envase_id: event.target.value })}
              >
                <option value="">Ninguno</option>
                {vacios.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
              <small className="dx-nota">
                Es un insumo del stock. Se usa al crear presentaciones nuevas; en las ya creadas, sumalo en su fórmula.
              </small>
            </label>
            <label className="dx-casilla">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(event) => setForm({ ...form, active: event.target.checked })}
              />
              Disponible para nuevas órdenes
            </label>
            <p className="dx-nota">Si la desactivás deja de ofrecerse, pero las órdenes anteriores la conservan.</p>
            <div className="dx-dialogo-pie">
              <Boton disabled={busy} onClick={() => setForm(null)}>Cancelar</Boton>
              <Boton type="submit" variante="principal" cargando={busy}>
                {busy ? 'Guardando…' : isNew ? 'Crear presentación' : 'Guardar cambios'}
              </Boton>
            </div>
          </form>
        )}
      </Dialogo>
    </section>
    </ProductionShell>
  );
}
