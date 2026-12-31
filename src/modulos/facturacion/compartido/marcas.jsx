import { useQuery } from '@tanstack/react-query';
import Insignia from '../../../compartido/componentes/Insignia';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { getMarcas } from './facturacion';
import { situacionMarca } from './estados';

const TOPE = 500;

/*
 * Marcas al día de una tanda de pedidos y ventas, por id. Sin el módulo Facturación no consulta
 * nada y devuelve vacío: cada pantalla sigue como antes.
 */
export function useMarcas({ pedidos = [], ventas = [] }) {
  const { activeCompanyId, user, planIncluye } = useAuth();
  const p = [...new Set(pedidos.filter(Boolean))].slice(0, TOPE);
  const v = [...new Set(ventas.filter(Boolean))].slice(0, TOPE - p.length);
  const consulta = useQuery({
    queryKey: ['marcas', user?.id, activeCompanyId, p, v],
    queryFn: () => getMarcas(activeCompanyId, p, v),
    enabled: Boolean(activeCompanyId) && planIncluye('facturacion') && p.length + v.length > 0,
    retry: false,
  });
  return consulta.data ?? {};
}

export function InsigniaMarca({ marca }) {
  const situacion = situacionMarca(marca);
  return situacion ? <Insignia estado={situacion.insignia}>{situacion.nombre}</Insignia> : null;
}
