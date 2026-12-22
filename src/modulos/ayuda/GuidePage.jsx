import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import Contenido from '../../compartido/componentes/Contenido';
import Filtros from '../../compartido/componentes/Filtros';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import Vacio from '../../compartido/componentes/Vacio';
import { useAuth } from '../../compartido/contextos/AuthContext';
import { guideSections } from './guideContent';

export default function GuidePage() {
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const { hash } = useLocation();
  const entries = guideSections.filter((entry) => can(entry.resource, 'ver')
    && `${entry.title} ${entry.description} ${entry.steps.join(' ')}`
      .toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es').trim()));

  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [hash, entries.length]);

  return (
    <Contenido>
      <Filtros texto={search} etiqueta="Buscar una tarea: recibir mercadería, vender, fabricar…" onBuscar={setSearch} />
      {!entries.length && <Vacio titulo="No hay resultados" texto="Probá con otra palabra." />}
      <div className="guia-grilla">
        {entries.map((entry) => (
          <Tarjeta key={entry.title} id={entry.title.toLowerCase()} titulo={entry.title} className="guia-tarjeta">
            <div className="dx-bloque">
              <p>{entry.description}</p>
              <ol className="guia-pasos">{entry.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              <p className="guia-dato">{entry.hint}</p>
              <Link className="guia-enlace" to={entry.path}>
                Ir a {entry.title} <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </Tarjeta>
        ))}
      </div>
    </Contenido>
  );
}
