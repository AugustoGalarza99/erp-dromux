import { Sparkles } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import { friendlyError } from '../../../compartido/utilidades/notifications';

export default function ElegirProveedor({ compra }) {
  const blocked = compra.busy || compra.choosingSupplier;

  return (
    <section className="cmp-bloque">
      <div className="cmp-pares">
        <label>
          Buscar proveedor
          <input type="search" className="cmp-texto" value={compra.supplierSearch} disabled={Boolean(compra.supplierId)}
            onChange={(event) => compra.setSupplierSearch(event.target.value)}
            placeholder="Nombre del proveedor" />
        </label>
        <label>
          Proveedor *
          <select required value={compra.supplierId} disabled={blocked}
            onChange={(event) => compra.chooseSupplier(event.target.value, compra.supplierOptions)}>
            <option value="">{compra.choosingSupplier ? 'Verificando cotizaciones…' : 'Seleccionar proveedor'}</option>
            {compra.supplierOptions.filter((entry) => entry.active).map((entry) => (
              <option value={entry.id} key={entry.id}>{entry.name}</option>
            ))}
          </select>
        </label>
      </div>
      {compra.filteringByItems && (
        <p className="dx-nota">Se muestran los proveedores que cotizan todos los materiales elegidos.</p>
      )}
      {compra.noSupplierQuotesAll && (
        <p className="cmp-aviso">
          Ningún proveedor cotiza todos estos materiales. Revisá las cotizaciones en Proveedores o separá la compra en varias órdenes.
        </p>
      )}
      {compra.supplierError && <p className="cmp-error" role="alert">{friendlyError(compra.supplierError)}</p>}
      {compra.supplierId && (
        <div className="cmp-botones">
          <Boton disabled={blocked} onClick={() => compra.chooseSupplier('', compra.supplierOptions)}>
            Cambiar proveedor
          </Boton>
          {compra.canForecast && (
            <Boton disabled={compra.loadingSuggested || compra.busy} onClick={() => compra.addSuggested()}>
              <Sparkles size={16} aria-hidden="true" />
              {compra.loadingSuggested ? 'Buscando…' : 'Agregar lo que conviene comprarle'}
            </Boton>
          )}
        </div>
      )}
    </section>
  );
}
