import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Contenido from '../../../compartido/componentes/Contenido';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { saveCommissionOptions } from './comisiones';
import DialogoPersona from './DialogoPersona';
import TablaPorcentajes from './TablaPorcentajes';

function Opciones({ opciones, onListo }) {
  const { activeCompanyId } = useAuth();
  const [datos, setDatos] = useState({
    activas: opciones.activas, momento: opciones.momento, en_presupuesto: opciones.en_presupuesto,
    dia_pago: opciones.dia_pago ?? '',
  });
  const [ocupado, setOcupado] = useState(false);
  const { planIncluye } = useAuth();
  const cambiar = (cambios) => setDatos((actual) => ({ ...actual, ...cambios }));

  async function guardar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await saveCommissionOptions(activeCompanyId, {
        ...datos, dia_pago: datos.dia_pago === '' ? null : Number(datos.dia_pago),
      });
      notifySuccess('Opciones guardadas');
      await onListo();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Tarjeta titulo="Cómo se calculan">
      <form className="dx-bloque" onSubmit={guardar}>
        <label className="dx-casilla">
          <input type="checkbox" checked={datos.activas} onChange={(e) => cambiar({ activas: e.target.checked })} />
          <span>Calcular comisiones en las ventas nuevas</span>
        </label>
        <Campo etiqueta="Cuándo se gana" como="select" value={datos.momento}
          onChange={(e) => cambiar({ momento: e.target.value })}>
          <option value="cobrado">A medida que el cliente paga</option>
          <option value="vendido">Apenas se vende</option>
        </Campo>
        {planIncluye('facturacion') && (
          <label className="dx-casilla">
            <input type="checkbox" checked={datos.en_presupuesto}
              onChange={(e) => cambiar({ en_presupuesto: e.target.checked })} />
            <span>Las ventas marcadas Presupuesto también dan comisión</span>
          </label>
        )}
        <Campo etiqueta="Día de pago del mes siguiente (opcional)" type="number" min="1" max="28" value={datos.dia_pago}
          onChange={(e) => cambiar({ dia_pago: e.target.value })} ayuda="Es un recordatorio: no impide pagar antes." />
        <div className="dx-grupo">
          <Boton type="submit" cargando={ocupado}>Guardar opciones</Boton>
        </div>
      </form>
    </Tarjeta>
  );
}

/* Opciones de la empresa, quién cobra comisión y cuánto. */
export default function VistaConfiguracion({ opciones }) {
  const client = useQueryClient();
  const [busqueda, setBusqueda] = useState('');
  const [editando, setEditando] = useState(null);
  const refrescar = () => client.invalidateQueries();
  const texto = busqueda.trim().toLowerCase();
  const nombres = new Map(opciones.personas.map((p) => [p.persona_id, p.nombre]));
  // Primero quienes ya cobran comisión.
  const personas = opciones.personas
    .filter((p) => p.nombre.toLowerCase().includes(texto))
    .sort((a, b) => Number(b.vende || b.gerente) - Number(a.vende || a.gerente))
    .map((p) => ({ ...p, id: p.persona_id }));

  const columnas = [
    { clave: 'nombre', titulo: 'Persona', render: (p) => (
      <span>
        {p.nombre}
        {p.gerente && p.alcance === 'equipo' && (
          <span className="dx-sub">
            {contar(p.equipo.length, 'persona a cargo', 'personas a cargo')}
            {p.equipo.length > 0 && p.equipo.length <= 3 ? `: ${p.equipo.map((id) => nombres.get(id)).join(', ')}` : ''}
          </span>
        )}
      </span>
    ) },
    { clave: 'papel', titulo: 'Cobra comisión como', render: (p) => (
      <span className="dx-grupo">
        {p.vende && <Insignia estado="bien">Vendedor</Insignia>}
        {p.gerente && <Insignia estado="bien">{p.alcance === 'empresa' ? 'Participación' : 'Gerente'}</Insignia>}
        {!p.vende && !p.gerente && <Insignia>No cobra</Insignia>}
        {!p.activa && <Insignia estado="atencion">Sin acceso</Insignia>}
      </span>
    ) },
    { clave: 'editar', titulo: '', render: (p) => (
      <Boton variante="texto" onClick={() => setEditando(p)} aria-label={`Cambiar ${p.nombre}`}>Cambiar</Boton>
    ) },
  ];

  return (
    <Contenido>
      <Opciones opciones={opciones} onListo={refrescar} />
      <Tarjeta titulo="Quién cobra comisión">
        <div className="dx-bloque">
          <Filtros texto={busqueda} etiqueta="Buscar persona" onBuscar={setBusqueda} />
          <Tabla columnas={columnas} filas={personas} porPagina={25} vacio={<Vacio titulo="Nadie con ese nombre" />} />
          <p className="dx-nota">Las personas se dan de alta en Ajustes › Usuarios.</p>
        </div>
      </Tarjeta>
      <TablaPorcentajes opciones={opciones} onListo={refrescar} />
      {editando && (
        <DialogoPersona persona={editando} personas={opciones.personas} onCerrar={() => setEditando(null)}
          onListo={refrescar} />
      )}
    </Contenido>
  );
}
