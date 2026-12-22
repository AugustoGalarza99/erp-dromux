import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Filtros from '../../../compartido/componentes/Filtros';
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
        <Filtros
          texto={search}
          onBuscar={setSearch}
          etiqueta="Buscar material por nombre o código"
          opciones={[
            { valor: 'missing', nombre: 'Con faltante', cantidad: missing.length },
            { valor: 'all', nombre: 'Todos', cantidad: lines.length },
          ]}
          valor={filter}
          onFiltrar={setFilter}
        />
      )}
      {!filtered.length && (
        <p className="dx-nota">
          {filter === 'missing' && !search
            ? 'No falta ningún material: hay stock libre suficiente.'
            : 'No hay materiales con ese filtro.'}
          {filter === 'missing' && !search && lines.length > 0 && (
            <> <Boton variante="texto" onClick={() => setFilter('all')}>
              Ver el detalle de {lines.length === 1 ? 'el material' : `los ${lines.length} materiales`}
            </Boton></>
          )}
        </p>
      )}
      {filtered.length > 0 && <div className="dx-tabla-marco">
        <table className="dx-tabla alcanza-tabla">
          <thead><tr><th>Material y ubicación</th><th className="num">Necesario</th><th className="num">Físico</th>
            <th className="num">Utilizable</th><th className="num">Reservado</th><th className="num">Libre</th>
            <th className="num">Faltante</th></tr></thead>
          <tbody>{pager.visible.map((line) => {
            const shortage = shortageOf(line);
            return <tr key={line.item_id}>
              <td data-titulo="Material"><strong>{line.item_name}</strong><small>{line.item_code} · {line.unit_symbol}</small>
                {!!line.used_in?.length && <details>
                  <summary>Se usa en {contar(line.used_in.length, 'producto', 'productos')}</summary>
                  {line.used_in.map((use) => <small key={use.producto_id}>
                    {use.nombre}: {part(use.cantidad)} {line.unit_symbol}
                    {use.ordenes > 1 && ` (en ${use.ordenes} órdenes)`}
                  </small>)}
                </details>}
                {!!line.locations?.length && <details>
                  <summary>Ver {contar(line.locations.length, 'ubicación disponible', 'ubicaciones disponibles')}</summary>
                  {line.locations.map((slot) => <small
                    key={`${slot.warehouse_id}:${slot.lot_code ?? ''}`}>
                    {slot.warehouse_name}{slot.lot_code && ` · Lote ${lotLabel(slot.lot_code)}`}
                    {slot.expires_on && ` · Vence ${slot.expires_on.split('-').reverse().join('/')}`}
                    {' · '}{part(slot.free)} libre de {part(slot.physical)}
                  </small>)}
                </details>}
              </td>
              <td className="num" data-titulo="Necesario">{part(line.required)}</td>
              <td className="num" data-titulo="Físico">{line.infinite_stock ? '∞' : part(line.physical)}</td>
              <td className="num" data-titulo="Utilizable">{line.infinite_stock ? '∞' : part(line.usable ?? line.physical)}</td>
              <td className="num" data-titulo="Reservado">{part(line.reserved)}</td>
              <td className="num" data-titulo="Libre">{line.infinite_stock ? '∞' : part(line.free)}</td>
              <td data-titulo="Faltante" className={shortage > 0.000001 ? 'num alcanza-falta' : 'num'}>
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
