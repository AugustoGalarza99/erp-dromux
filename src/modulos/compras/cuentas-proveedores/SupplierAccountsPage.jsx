import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import PurchasesShell from '../compartido/PurchasesShell';
import NuevoPago from './NuevoPago';
import useProveedorCuenta from './usarProveedorCuenta';
import VistaCuenta from './VistaCuenta';
import VistaEstadisticas from './VistaEstadisticas';
import VistaPagos from './VistaPagos';

/* Deudas y pagos. La dirección recuerda la vista (?vista=). Sin Finanzas solo hay estadísticas. */
export default function SupplierAccountsPage() {
  const { activeCompanyId: company, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const finance = can('finanzas', 'ver');
  const views = [
    finance && { valor: 'cuenta', nombre: 'Cuenta de cada proveedor' },
    finance && { valor: 'pagos', nombre: 'Pagos' },
    { valor: 'estadisticas', nombre: 'Compras del período' },
  ].filter(Boolean);
  const view = views.some((entry) => entry.valor === params.get('vista')) ? params.get('vista') : views[0].valor;
  const [creating, setCreating] = useState(false);
  const proveedor = useProveedorCuenta();
  const previous = useRef(company);

  useEffect(() => {
    if (previous.current === company) return;
    previous.current = company;
    setCreating(false);
    proveedor.elegir(null);
  }, [company]);

  const nuevo = finance && can('finanzas', 'crear') && (
    <Boton variante="principal" onClick={() => setCreating(true)}>
      <Plus size={17} aria-hidden="true" /> Nuevo pago
    </Boton>
  );

  return (
    <PurchasesShell actions={nuevo}>
      {views.length > 1 && (
        <Vistas etiqueta="Vistas de deudas y pagos" opciones={views} valor={view}
          onCambiar={(value) => setParams({ vista: value })} />
      )}
      {view === 'cuenta' && <VistaCuenta key={company} proveedor={proveedor} />}
      {view === 'pagos' && <VistaPagos key={company} />}
      {view === 'estadisticas' && <VistaEstadisticas />}
      {finance && (
        <NuevoPago
          abierto={creating}
          proveedor={proveedor}
          onCerrar={() => setCreating(false)}
          onCreado={() => { setCreating(false); setParams({ vista: 'pagos' }); }}
        />
      )}
    </PurchasesShell>
  );
}
