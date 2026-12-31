import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { getCommissionOptions } from './comisiones';
import VistaComisiones from './VistaComisiones';
import VistaConfiguracion from './VistaConfiguracion';
import VistaLiquidaciones from './VistaLiquidaciones';

/*
 * Vendedores y comisiones. Cada persona ve lo suyo (el gerente, su equipo); quien configura o liquida ve
 * todo. El servidor decide qué devuelve: acá solo se muestran los botones que sirven.
 */
export default function VendedoresPage() {
  const { activeCompanyId, user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const configura = can('ventas_comisiones', 'editar');
  const deTodos = configura || can('ventas_comisiones', 'gestionar');
  const opciones = useQuery({
    queryKey: ['comisiones-opciones', user?.id, activeCompanyId],
    queryFn: () => getCommissionOptions(activeCompanyId),
    enabled: Boolean(activeCompanyId) && deTodos,
    retry: false,
  });

  const vistas = [
    { valor: 'comisiones', nombre: 'Comisiones' },
    { valor: 'liquidaciones', nombre: 'Liquidaciones' },
    ...(configura && opciones.data ? [{ valor: 'configuracion', nombre: 'Configuración' }] : []),
  ];
  const vista = vistas.find((v) => v.valor === params.get('vista'))?.valor ?? 'comisiones';
  const ir = (valor) => setParams(valor === 'comisiones' ? {} : { vista: valor });

  return (
    <div className="dx-con-vistas">
      <div className="dx">
        <Vistas etiqueta="Vistas de Vendedores" opciones={vistas} valor={vista} onCambiar={ir} />
      </div>
      {vista === 'comisiones' && (
        <VistaComisiones key={activeCompanyId} opciones={opciones.data}
          onConfigurar={configura ? () => ir('configuracion') : null} onLiquidado={() => ir('liquidaciones')} />
      )}
      {vista === 'liquidaciones' && <VistaLiquidaciones key={activeCompanyId} />}
      {vista === 'configuracion' && <VistaConfiguracion key={activeCompanyId} opciones={opciones.data} />}
    </div>
  );
}
