import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { findFinanceSuppliers } from './supplierFinance';

/* Proveedor elegido: lo comparten la cuenta corriente y el pago nuevo. */
export default function useProveedorCuenta() {
  const { activeCompanyId: company, user } = useAuth();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [supplier, setSupplier] = useState(null);
  const query = useQuery({
    queryKey: ['finance-suppliers', user?.id, company, term],
    queryFn: () => findFinanceSuppliers(company, term),
    enabled: Boolean(company),
  });
  const options = [supplier, ...(query.data ?? [])].filter(
    (entry, index, all) => entry && all.findIndex((other) => other?.id === entry.id) === index,
  );

  return { search, setSearch, supplier, elegir: setSupplier, options, error: query.error };
}
