import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { fecha, hoy, porcentaje } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { savePercentages } from './comisiones';

const GENERAL = '';
const TODOS = 'vendedor:';

const numero = (texto) => {
  const limpio = texto.trim().replace(',', '.');
  if (!limpio) return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(limpio) && Number(limpio) <= 100 ? Number(limpio) : NaN;
};

/*
 * Una sola tabla: «Todas las listas» y cada lista, para todos los vendedores o para una persona.
 * Manda lo más específico: persona y lista, persona, lista, general. Un gerente solo usa los propios.
 */
export default function TablaPorcentajes({ opciones, onListo }) {
  const { activeCompanyId } = useAuth();
  const [quien, setQuien] = useState(TODOS);
  const [desde, setDesde] = useState(hoy);
  const [cambios, setCambios] = useState({});
  const [ocupado, setOcupado] = useState(false);
  const [papel, personaId] = quien.split(':');
  const persona = personaId || null;

  const vigente = (rol, id, lista) => opciones.porcentajes.find((r) => r.papel === rol
    && (r.persona_id ?? null) === id && (r.lista_id ?? '') === lista)?.porcentaje;
  const actual = (lista) => vigente(papel, persona, lista);
  // Lo que vale si la casilla queda vacía.
  const heredado = (lista) => {
    if (papel === 'gerente') return lista ? vigente(papel, persona, GENERAL) : undefined;
    if (persona) return vigente(papel, persona, GENERAL) ?? vigente(papel, null, lista) ?? vigente(papel, null, GENERAL);
    return lista ? vigente(papel, null, GENERAL) : undefined;
  };
  const escrito = (lista) => cambios[lista] ?? String(actual(lista) ?? '').replace('.', ',');

  const filas = [{ id: 'general', lista: GENERAL, nombre: 'Todas las listas' },
    ...opciones.listas.map((l) => ({ id: l.lista_id, lista: l.lista_id, nombre: l.nombre }))];
  const pendientes = filas.filter(({ lista }) => cambios[lista] !== undefined && numero(cambios[lista]) !== (actual(lista) ?? null));
  const invalido = pendientes.some(({ lista }) => Number.isNaN(numero(cambios[lista])));
  const programados = opciones.programados.filter((r) => r.papel === papel && (r.persona_id ?? null) === persona);
  const nombreLista = (id) => (id ? opciones.listas.find((l) => l.lista_id === id)?.nombre ?? 'Lista archivada' : 'Todas las listas');

  async function guardar(evento) {
    evento.preventDefault();
    if (ocupado || invalido || !pendientes.length) return;
    setOcupado(true);
    try {
      await savePercentages(activeCompanyId, pendientes.map(({ lista }) => ({
        papel, persona_id: persona, lista_id: lista || null, porcentaje: numero(cambios[lista]), vigente_desde: desde,
      })));
      notifySuccess('Porcentajes guardados', `Rigen desde el ${fecha(desde)}.`);
      await onListo();
      setCambios({});
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  const columnas = [
    { clave: 'nombre', titulo: 'Lista de precios' },
    { clave: 'porcentaje', titulo: 'Porcentaje', numero: true, render: ({ lista, nombre }) => (
      <input inputMode="decimal" aria-label={`Porcentaje para ${nombre}`} value={escrito(lista)}
        aria-invalid={Number.isNaN(numero(escrito(lista))) || undefined}
        placeholder={heredado(lista) === undefined ? 'Sin comisión' : porcentaje(heredado(lista))}
        onChange={(e) => setCambios((previos) => ({ ...previos, [lista]: e.target.value }))} />
    ) },
  ];

  return (
    <Tarjeta titulo="Porcentajes">
      <form className="dx-bloque vta-imputar" onSubmit={guardar}>
        <Campo etiqueta="Porcentajes de" como="select" value={quien}
          onChange={(e) => { setQuien(e.target.value); setCambios({}); }}>
          <option value={TODOS}>Todos los vendedores</option>
          {opciones.personas.filter((p) => p.vende).map((p) => (
            <option key={`v${p.persona_id}`} value={`vendedor:${p.persona_id}`}>{p.nombre} · como vendedor</option>
          ))}
          {opciones.personas.filter((p) => p.gerente).map((p) => (
            <option key={`g${p.persona_id}`} value={`gerente:${p.persona_id}`}>
              {p.nombre} · {p.alcance === 'empresa' ? 'participación' : 'como gerente'}
            </option>
          ))}
        </Campo>
        <p className="dx-nota">
          Una casilla vacía usa lo que se ve en gris. Lo de una persona pesa más que lo de una lista.
        </p>
        <Tabla columnas={columnas} filas={filas} porPagina={50} />
        {programados.length > 0 && (
          <p className="dx-nota">
            Ya programado: {programados.map((r) => `${nombreLista(r.lista_id)} ${r.porcentaje === null
              ? 'sin porcentaje propio' : porcentaje(r.porcentaje)} desde el ${fecha(r.vigente_desde)}`).join(' · ')}
          </p>
        )}
        <Campo etiqueta="Los cambios rigen desde" type="date" required min={hoy()} value={desde}
          onChange={(e) => setDesde(e.target.value)} ayuda="Las ventas ya hechas conservan su porcentaje." />
        {invalido && <p role="alert" className="dx-error">Un porcentaje va de 0 a 100, con hasta dos decimales.</p>}
        <div className="dx-grupo">
          <Boton type="submit" variante="principal" cargando={ocupado} disabled={invalido || !pendientes.length}>
            Guardar porcentajes
          </Boton>
        </div>
      </form>
    </Tarjeta>
  );
}
