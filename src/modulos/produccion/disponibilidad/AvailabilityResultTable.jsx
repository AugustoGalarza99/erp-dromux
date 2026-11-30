import { useState } from 'react';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { lotLabel } from '../../../compartido/utilidades/display';
import { contar } from '../../../compartido/utilidades/plural';
import { part, shortageOf } from './availabilityFormat';

const normalize = (text) => String(text ?? '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

/* Materiales del cálculo: faltantes primero, con filtro, búsqueda y paginación (D-007). */
export default function AvailabilityResultTable({ lines, resetKey }) {
  const [filter, setFilter] = useState('missing');
  const [search, setSearch] = useState('');
  const missing = lines.filter((line) => shortageOf(line) > 0.000001);
  const filtered = lines
    .filter((line) => (filter === 'all' || shortageOf(line) > 0.000001)
      && normalize(`${line.item_name} ${line.item_code}`).includes(normalize(search)))
    .sort((a, b) => shortageOf(b) - shortageOf(a)
      || String(a.item_name).localeCompare(String(b.item_name)));
  const pager = usePagedList(filtered, { pageSize: 25, resetKey: `${filter}|${search}|${resetKey}` });

  return (
    <>
      {lines.length > 8 && (
        <div className="mod-filters">
          <div className="mod-segments" role="group" aria-label="Filtrar materiales">
            <button type="button" className="mod-segment" aria-pressed={filter === 'missing'}
              onClick={() => setFilter('missing')}>Con faltante <b>{missing.length}</b></button>
            <button type="button" className="mod-segment" aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}>Todos <b>{lines.length}</b></button>
          </div>
          <label className="mod-filter-grow">
            <span className="sr-only">Buscar material</span>
            <input type="search" value={search} placeholder="Buscar material por nombre o código"
              onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
      )}
      {!filtered.length && (
        <p className="mod-muted">
          {filter === 'missing' && !search
            ? 'No falta ningún material: hay stock libre suficiente.'
            : 'No hay materiales con ese filtro.'}
          {filter === 'missing' && !search && lines.length > 0 && (
            <> <button type="button" className="button outline" onClick={() => setFilter('all')}>
              Ver el detalle de {lines.length === 1 ? 'el material' : `los ${lines.length} materiales`}
            </button></>
          )}
        </p>
      )}
      {filtered.length > 0 && <div className="manufacturing-table-wrap">
        <table>
          <thead><tr><th>Material y ubicación</th><th>Necesario</th><th>Físico</th>
            <th>Utilizable</th><th>Reservado</th><th>Libre</th><th>Faltante</th></tr></thead>
          <tbody>{pager.visible.map((line) => {
            const shortage = shortageOf(line);
            return <tr key={line.item_id}>
              <td><strong>{line.item_name}</strong><small>{line.item_code} · {line.unit_symbol}</small>
                {!!line.used_in?.length && <details className="manufacturing-slots">
                  <summary>Se usa en {contar(line.used_in.length, 'producto', 'productos')}</summary>
                  {line.used_in.map((use) => <small key={use.producto_id}>
                    {use.nombre}: {part(use.cantidad)} {line.unit_symbol}
                    {use.ordenes > 1 && ` (en ${use.ordenes} órdenes)`}
                  </small>)}
                </details>}
                {!!line.locations?.length && <details className="manufacturing-slots">
                  <summary>Ver {contar(line.locations.length, 'ubicación disponible', 'ubicaciones disponibles')}</summary>
                  {line.locations.map((slot) => <small
                    key={`${slot.warehouse_id}:${slot.lot_code ?? ''}`}>
                    {slot.warehouse_name}{slot.lot_code && ` · Lote ${lotLabel(slot.lot_code)}`}
                    {slot.expires_on && ` · Vence ${slot.expires_on.split('-').reverse().join('/')}`}
                    {' · '}{part(slot.free)} libre de {part(slot.physical)}
                  </small>)}
                </details>}
              </td>
              <td>{part(line.required)}</td><td>{line.infinite_stock ? '∞' : part(line.physical)}</td>
              <td>{line.infinite_stock ? '∞' : part(line.usable ?? line.physical)}</td>
              <td>{part(line.reserved)}</td><td>{line.infinite_stock ? '∞' : part(line.free)}</td>
              <td className={shortage > 0.000001 ? 'manufacturing-shortage' : ''}>
                {shortage > 0.000001 ? part(shortage) : '—'}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      <ListPager pager={pager} noun={['material', 'materiales']} sizes={[25, 50, 100]} />
    </>
  );
}
