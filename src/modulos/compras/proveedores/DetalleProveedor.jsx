import { Link } from 'react-router-dom';
import { Pencil, Power } from 'lucide-react';
import Insignia from '../../../compartido/componentes/Insignia';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { contar } from '../../../compartido/utilidades/plural';
import { SupplierCatalog } from './SupplierCatalog';

export default function DetalleProveedor({ supplier, busy, onAction, onActivate, onPreferred }) {
  const { can } = useAuth();
  const editable = can('compras_proveedores', 'editar');
  const contact = [
    supplier.tax_id && `CUIT ${supplier.tax_id}`,
    supplier.phone && `Tel. ${supplier.phone}`,
    supplier.email,
  ].filter(Boolean).join(' · ');

  return (
    <div className="cmp-detalle">
      <header className="cmp-cabeza">
        <div>
          <h2>{supplier.name}</h2>
          <p>{supplier.supplies_description || 'Sin descripción de lo que provee'}</p>
        </div>
        <div className="cmp-cabeza-acciones">
          {!supplier.active && <Insignia estado="atencion">Inactivo</Insignia>}
          {editable && supplier.active && can('compras_proveedores', 'crear') && (
            <Link className="dx-boton" to={`/purchases/orders?new=1&supplier=${supplier.id}`}>Nueva orden</Link>
          )}
          {editable && (
            <MasAcciones grupos={[
              [{ nombre: 'Editar datos', icono: <Pencil size={16} />, onClick: () => onAction('supplier', supplier) }],
              [{
                nombre: supplier.active ? 'Desactivar' : 'Activar', icono: <Power size={16} />, destructiva: supplier.active,
                apagada: busy ? 'Guardando…' : undefined,
                onClick: () => (supplier.active ? onAction('deactivate', supplier) : onActivate(supplier)),
              }],
            ]} />
          )}
        </div>
      </header>
      <p className="dx-nota">
        Entrega habitual: {contar(supplier.lead_time_days, 'día', 'días')}{contact ? ` · ${contact}` : ''}
      </p>
      {supplier.notes && <p className="cmp-aviso">{supplier.notes}</p>}
      <SupplierCatalog key={supplier.id} supplier={supplier} onAction={onAction} onPreferred={onPreferred} />
    </div>
  );
}
