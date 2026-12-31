import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Filtros from '../../../compartido/componentes/Filtros';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { saveSeller } from './comisiones';

/* Qué hace una persona: vende, es gerente de un equipo o participa de todas las ventas. */
export default function DialogoPersona({ persona, personas, onCerrar, onListo }) {
  const { activeCompanyId } = useAuth();
  const [datos, setDatos] = useState({
    vende: persona.vende, gerente: persona.gerente, alcance: persona.alcance,
    incluye_propias: persona.incluye_propias, equipo: persona.equipo,
  });
  const [busqueda, setBusqueda] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const texto = busqueda.trim().toLowerCase();
  const candidatos = personas.filter((otra) => otra.persona_id !== persona.persona_id
    && (otra.activa || datos.equipo.includes(otra.persona_id)) && otra.nombre.toLowerCase().includes(texto));
  const cambiar = (cambios) => setDatos((actual) => ({ ...actual, ...cambios }));
  const alternar = (id) => cambiar({
    equipo: datos.equipo.includes(id) ? datos.equipo.filter((otro) => otro !== id) : [...datos.equipo, id],
  });

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await saveSeller(activeCompanyId, persona.persona_id, datos);
      notifySuccess('Guardado', persona.nombre);
      await onListo();
      onCerrar();
    } catch (error) {
      notifyError(error);
      setOcupado(false);
    }
  }

  return (
    <Dialogo abierto titulo={persona.nombre} ocupado={ocupado} onCerrar={onCerrar}
      descripcion="Los cambios valen para las ventas de ahora en adelante."
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="persona-comision" variante="principal" cargando={ocupado}>Guardar</Boton>
        </>
      )}>
      <form id="persona-comision" onSubmit={enviar} className="dx-bloque">
        <label className="dx-casilla">
          <input type="checkbox" checked={datos.vende} onChange={(e) => cambiar({ vende: e.target.checked })} />
          <span>Cobra comisión por lo que vende</span>
        </label>
        <label className="dx-casilla">
          <input type="checkbox" checked={datos.gerente} onChange={(e) => cambiar({ gerente: e.target.checked })} />
          <span>Cobra además por ventas de otros</span>
        </label>
        {datos.gerente && (
          <>
            <Campo etiqueta="Sobre qué ventas" como="select" value={datos.alcance}
              onChange={(e) => cambiar({ alcance: e.target.value })}>
              <option value="equipo">Las de su equipo (gerente)</option>
              <option value="empresa">Todas las de la empresa (participación)</option>
            </Campo>
            {datos.alcance === 'equipo' && (
              <>
                <label className="dx-casilla">
                  <input type="checkbox" checked={datos.incluye_propias}
                    onChange={(e) => cambiar({ incluye_propias: e.target.checked })} />
                  <span>También cobra como gerente por sus propias ventas</span>
                </label>
                <Filtros texto={busqueda} etiqueta="Buscar en la empresa" onBuscar={setBusqueda} />
                <fieldset className="vta-grupo vta-opciones">
                  <legend>Su equipo: {contar(datos.equipo.length, 'persona', 'personas')}</legend>
                  {candidatos.map((otra) => (
                    <label key={otra.persona_id} className="dx-casilla">
                      <input type="checkbox" checked={datos.equipo.includes(otra.persona_id)}
                        onChange={() => alternar(otra.persona_id)} />
                      <span>{otra.nombre}</span>
                    </label>
                  ))}
                </fieldset>
              </>
            )}
            <p className="dx-nota">El porcentaje de gerente se carga abajo, en «Porcentajes».</p>
          </>
        )}
      </form>
    </Dialogo>
  );
}
