import { useQuery } from '@tanstack/react-query';
import AvisoError from '../../compartido/componentes/AvisoError';
import Contenido from '../../compartido/componentes/Contenido';
import Esqueleto from '../../compartido/componentes/Esqueleto';
import Insignia from '../../compartido/componentes/Insignia';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import { fecha } from '../../compartido/utilidades/formato';

async function loadUpdates() {
  const response = await fetch(`/updates.json?check=${Date.now()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('No pudimos cargar las novedades.');
  return response.json();
}

export default function UpdatesPage() {
  const query = useQuery({ queryKey: ['product-updates'], queryFn: loadUpdates,
    staleTime: 120_000 });
  return (
    <Contenido className="guia-novedades">
      {query.isPending && <Esqueleto />}
      {query.isError && (
        <AvisoError titulo={query.error.message} onReintentar={() => query.refetch()} />
      )}
      {(query.data ?? []).map((release, index) => (
        <Tarjeta key={release.version} titulo={release.title}
          accion={index === 0 && <Insignia estado="bien">Más reciente</Insignia>}>
          <p className="dx-nota">Versión {release.version} · {fecha(release.publishedAt)}</p>
          <ul className="guia-pasos">{release.changes.map((change) => <li key={change}>{change}</li>)}</ul>
        </Tarjeta>
      ))}
    </Contenido>
  );
}
