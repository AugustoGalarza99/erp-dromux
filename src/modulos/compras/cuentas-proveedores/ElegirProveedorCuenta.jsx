import { friendlyError } from '../../../compartido/utilidades/notifications';

export default function ElegirProveedorCuenta({ proveedor }) {
  return (
    <div className="cmp-pares">
      <label className="cmp-etiqueta">
        Buscar proveedor
        <input type="search" className="cmp-texto" value={proveedor.search} placeholder="Filtrar por nombre"
          onChange={(event) => proveedor.setSearch(event.target.value)} />
      </label>
      <label className="cmp-etiqueta">
        Proveedor
        <select className="cmp-texto" value={proveedor.supplier?.id ?? ''}
          onChange={(event) => proveedor.elegir(proveedor.options.find((entry) => entry.id === event.target.value) ?? null)}>
          <option value="">Seleccionar proveedor</option>
          {proveedor.options.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.name}{!entry.active && ' (inactivo)'}</option>
          ))}
        </select>
      </label>
      {proveedor.error && <p role="alert" className="cmp-error">{friendlyError(proveedor.error)}</p>}
    </div>
  );
}
