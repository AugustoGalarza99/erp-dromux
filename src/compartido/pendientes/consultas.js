/*
 * Consultas que comparten Inicio y los resúmenes. Las claves son las de siempre, para que
 * la memoria de consultas se reutilice entre pantallas y con el resto del sistema.
 */
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contextos/AuthContext';
import { supabase } from '../utilidades/supabase';
import { getReplenishmentForecast } from '../../modulos/produccion/reposicion/replenishment';
import { listPurchaseRequests } from '../../modulos/compras/pedidos-internos/purchaseRequests';

async function rpc(nombre, empresa) {
  const { data, error } = await supabase.rpc(nombre, { p_company: empresa });
  if (error) throw error;
  return data;
}

function useAlcance() {
  const { activeCompanyId, user } = useAuth();
  return { empresa: activeCompanyId, alcance: [user?.id, activeCompanyId] };
}

/* Lo que devuelve ya viene filtrado por permiso: una clave ausente es "no la ve", no cero. */
export function useTableroOperativo(activa, opciones = { staleTime: 60_000 }) {
  const { empresa, alcance } = useAlcance();
  return useQuery({
    queryKey: ['erp-dashboard', ...alcance],
    queryFn: () => rpc('erp_operational_dashboard', empresa),
    enabled: Boolean(empresa) && activa,
    ...opciones,
  });
}

export function useTableroProduccion(activa) {
  const { empresa, alcance } = useAlcance();
  return useQuery({
    queryKey: ['production-dashboard', ...alcance],
    queryFn: () => rpc('erp_production_dashboard', empresa),
    enabled: Boolean(empresa) && activa,
    refetchInterval: 60_000,
  });
}

export function usePronostico(activa) {
  const { empresa, alcance } = useAlcance();
  return useQuery({
    queryKey: ['replenishment-forecast', ...alcance],
    queryFn: () => getReplenishmentForecast(empresa),
    enabled: Boolean(empresa) && activa,
    staleTime: 60_000,
  });
}

/* Si la base no tiene la función de pedidos, la consulta falla y se omite sin aviso. */
export function usePedidosPendientes(activa) {
  const { empresa, alcance } = useAlcance();
  const consulta = useQuery({
    queryKey: ['purchase-requests', ...alcance, 'overview'],
    queryFn: () => listPurchaseRequests(empresa, { page: 0, status: 'pendiente' }),
    enabled: Boolean(empresa) && activa,
    retry: false,
    staleTime: 30_000,
  });
  return {
    ...consulta,
    cuantos: consulta.data?.count ?? 0,
    urgentes: (consulta.data?.rows ?? []).filter((fila) => fila.priority === 'urgente').length,
  };
}
