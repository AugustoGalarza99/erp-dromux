import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Filtros from '../../../compartido/componentes/Filtros';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { listPublicPrices } from '../compartido/sales';

const COLUMNAS = [
  { clave: 'name', titulo: 'Producto', render: (item) => <span>{item.name}<small className="dx-sub">{item.code}</small></span> },
  { clave: 'unit_symbol', titulo: 'Unidad' },
  { clave: 'price', titulo: 'Precio final', numero: true, render: (item) => dinero(item.price, { vacio: 'Sin precio' }) },
];

/*
 * Consulta del precio único por producto. Se muestra mientras la base no tiene las listas de precios
 * múltiples (migración 039); después la reemplaza PriceListsPage.
 */
export default function LegacyPriceList() {
  const { activeCompanyId, user } = useAuth();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const query = useQuery({
    queryKey: ['public-price-list', user?.id, activeCompanyId, term],
    queryFn: () => listPublicPrices(activeCompanyId, term),
    enabled: Boolean(activeCompanyId),
  });

  return (
    <section className="dx-tarjeta dx-bloque" aria-label="Precios vigentes por unidad">
      <Filtros texto={search} onBuscar={setSearch} etiqueta="Código o producto" />
      {query.error && <p role="alert" className="dx-error">{friendlyError(query.error)}</p>}
      {!query.isPending && !query.error && (
        <Tabla columnas={COLUMNAS} filas={query.data ?? []} porPagina={50}
          vacio={<Vacio titulo="No hay productos para esta búsqueda" />} />
      )}
    </section>
  );
}
