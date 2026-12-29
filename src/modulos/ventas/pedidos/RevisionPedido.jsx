import Tabla from '../../../compartido/componentes/Tabla';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { motivosEnPalabras } from './estadoPedido';

/* Lo que el sistema contestó antes de guardar: precios que cambiaron, faltantes y autorizaciones. */
export default function RevisionPedido({ revision, cargando, error, opciones, cotizadas }) {
  if (error) return <p role="alert" className="dx-error">{friendlyError(error)}</p>;
  if (cargando) return <p className="dx-nota" role="status">Revisando precios y mercadería…</p>;
  if (!revision) return <p className="dx-nota">Elegí el cliente y los productos para ver el total.</p>;

  const faltan = revision.lineas.filter((l) => Number(l.falta) > 0);
  const cambios = cotizadas
    ? revision.lineas.filter((l) => cotizadas[l.item_id] && Number(cotizadas[l.item_id].precio_unitario) !== Number(l.precio_unitario))
    : [];
  const columnas = [
    { clave: 'item_nombre', titulo: 'Producto' },
    { clave: 'antes', titulo: 'Cotizado', numero: true, render: (l) => dinero(cotizadas[l.item_id].precio_unitario) },
    { clave: 'precio_unitario', titulo: 'Hoy', numero: true, render: (l) => dinero(l.precio_unitario) },
  ];

  return (
    <div className="dx-bloque" aria-live="polite">
      {cambios.length > 0 && (
        <section className="dx-bloque">
          <h3>{contar(cambios.length, 'precio cambió', 'precios cambiaron')}</h3>
          <Tabla columnas={columnas} filas={cambios} clave="item_id" porPagina={10} />
        </section>
      )}
      {opciones?.usa_stock && (faltan.length > 0 ? (
        <p className="dx-nota">
          {faltan.length === 1 ? 'Falta' : 'Faltan'} {faltan.length} de {contar(revision.lineas.length, 'producto', 'productos')}:{' '}
          {faltan.slice(0, 5).map((l) => `${l.item_nombre} (${cantidad(l.falta, { unidad: l.unidad_simbolo })})`).join(', ')}
          {faltan.length > 5 ? ` y ${faltan.length - 5} más` : ''}. El pedido se puede tomar igual.
        </p>
      ) : <p className="dx-nota">Hay mercadería para todo el pedido.</p>)}
      {revision.requiere_autorizacion && (
        <p className="dx-nota" role="note">
          <strong>{revision.puede_autorizar ? 'Al confirmar lo autorizás vos: ' : 'Necesita autorización: '}</strong>
          {motivosEnPalabras(revision.motivos).join('. ')}.
        </p>
      )}
    </div>
  );
}
