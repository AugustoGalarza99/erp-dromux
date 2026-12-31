import { useRef, useState } from 'react';
import { Truck } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Filtros from '../../../compartido/componentes/Filtros';
import { usePagedList } from '../../../compartido/componentes/ListPager';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { comparable } from '../clientes/datosCliente';
import { deliverOrder } from './entregas';
import { cantidadElegida, claveUbicacion, repartir } from './reparto';

const POR_PAGINA = 25;
const hayAlgo = (linea) => Number(linea.se_puede_entregar) > 0;

const nombreUbicacion = (u) => `${u.deposito_nombre}${u.lote_codigo ? ` · lote ${u.lote_codigo}` : ''}${
  u.vencimiento ? ` · vence ${fecha(u.vencimiento)}` : ''}`;

/* Un producto por entregar: cuánto sale ahora y de dónde. */
function Renglon({ linea, ajuste, reparto, pedido, depositoPorDefecto, onCambiar }) {
  const enUnidad = (valor) => cantidad(valor, { unidad: linea.unidad_simbolo });
  const ubicaciones = linea.ubicaciones ?? [];
  const conDeposito = pedido.usa_stock && !linea.sin_control_de_stock;
  const aMano = Boolean(ajuste?.manual);
  const salida = reparto.partes.map((p) => {
    const u = ubicaciones.find((x) => x.deposito_id === p.deposito_id && (x.lote_codigo ?? null) === p.lote);
    return u ? `${enUnidad(p.cantidad)} de ${nombreUbicacion(u)}` : '';
  }).filter(Boolean);

  return (
    <li className="vta-entrega">
      <div className="vta-entrega-datos">
        <strong>{linea.item_nombre}</strong>
        <span className="dx-sub">
          {linea.item_codigo || 'Sin cargar'} · quedan {enUnidad(linea.pendiente)}
          {pedido.usa_stock && !linea.sin_control_de_stock
            ? ` · se pueden entregar ${enUnidad(linea.se_puede_entregar)}` : ''}
        </span>
        {salida.length > 0 && <span className="dx-sub">Sale: {salida.join(' + ')}</span>}
        {reparto.error && <span className="dx-sub dx-error" role="alert">{reparto.error}</span>}
      </div>
      <Campo
        etiqueta="Entregar ahora"
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        disabled={!hayAlgo(linea) || aMano}
        value={cantidadElegida(linea, ajuste)}
        onChange={(e) => onCambiar({ texto: e.target.value })}
      />
      {pedido.usa_stock && linea.sin_control_de_stock && !linea.suelto && pedido.depositos.length > 1 && (
        <Campo etiqueta="Depósito" como="select" value={ajuste?.deposito || depositoPorDefecto}
          onChange={(e) => onCambiar({ deposito: e.target.value })}>
          {pedido.depositos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </Campo>
      )}
      {conDeposito && ubicaciones.length > 1 && hayAlgo(linea) && (
        <details className="vta-entrega-lugares">
          <summary>Elegir de qué depósito o lote sale</summary>
          <div className="dx-pares">
            {ubicaciones.map((u) => {
              const clave = claveUbicacion(u);
              return (
                <Campo
                  key={clave}
                  etiqueta={nombreUbicacion(u)}
                  ayuda={`Hay ${enUnidad(u.disponible)}`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={ajuste?.manual?.[clave] ?? ''}
                  onChange={(e) => onCambiar({ manual: { ...ajuste?.manual, [clave]: e.target.value } })}
                />
              );
            })}
          </div>
          {aMano && <Boton variante="texto" onClick={() => onCambiar({ manual: null })}>Volver a repartir solo</Boton>}
        </details>
      )}
    </li>
  );
}

/* Armar una entrega: elegir cantidades, revisar y confirmar. Descuenta stock y deja el remito hecho. */
export default function ArmarEntrega({ pedido, onEntregado }) {
  const { activeCompanyId } = useAuth();
  const [ajustes, setAjustes] = useState({});
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [revisando, setRevisando] = useState(false);
  const [destino, setDestino] = useState({
    destinatario: pedido.cliente_nombre, direccion_entrega: pedido.direccion_entrega ?? '', nota: '',
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  // La misma entrega se reintenta con la misma solicitud: nunca sale dos veces.
  const solicitud = useRef({ envio: '', id: '' });

  const pendientes = pedido.lineas.filter((l) => Number(l.pendiente) > 0);
  const depositoPorDefecto = pedido.depositos?.[0]?.id ?? '';
  const repartos = new Map(pendientes.map((l) => [
    l.linea, repartir(l, ajustes[l.linea], { usaStock: pedido.usa_stock, depositoPorDefecto }),
  ]));
  const partes = [...repartos.values()].flatMap((r) => r.partes);
  const elegidos = [...repartos.values()].filter((r) => r.partes.length).length;
  const conError = [...repartos.values()].filter((r) => r.error).length;
  const disponibles = pendientes.filter(hayAlgo).length;

  const termino = comparable(texto);
  const filas = pendientes
    .filter((l) => (filtro === 'todos' || (filtro === 'hay' ? hayAlgo(l) : !hayAlgo(l)))
      && (!termino || comparable(`${l.item_nombre} ${l.item_codigo}`).includes(termino)))
    .sort((a, b) => Number(hayAlgo(b)) - Number(hayAlgo(a)) || a.linea - b.linea);
  const pager = usePagedList(filas, { pageSize: POR_PAGINA, resetKey: `${termino}|${filtro}` });

  const cambiar = (linea, cambios) => setAjustes((actual) => ({ ...actual, [linea]: { ...actual[linea], ...cambios } }));
  const ponerTodo = (valor) => setAjustes(valor === null
    ? {} : Object.fromEntries(pendientes.map((l) => [l.linea, { texto: valor }])));

  const revision = revisando ? partes.map((p, indice) => {
    const linea = pendientes.find((l) => l.linea === p.linea);
    const u = (linea.ubicaciones ?? []).find((x) => x.deposito_id === p.deposito_id && (x.lote_codigo ?? null) === p.lote);
    const deposito = pedido.depositos?.find((d) => d.id === p.deposito_id);
    return { id: indice, nombre: linea.item_nombre, desde: u ? nombreUbicacion(u) : deposito?.nombre ?? '—',
      cantidad: cantidad(p.cantidad, { unidad: linea.unidad_simbolo }) };
  }) : [];

  async function entregar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError('');
    const datos = {
      destinatario: destino.destinatario.trim(), direccion_entrega: destino.direccion_entrega.trim(),
      nota: destino.nota.trim(), lineas: partes,
    };
    const envio = JSON.stringify(datos);
    if (solicitud.current.envio !== envio) solicitud.current = { envio, id: crypto.randomUUID() };
    try {
      const hecha = await deliverOrder(activeCompanyId, pedido.id, datos, solicitud.current.id);
      solicitud.current = { envio: '', id: '' };
      notifySuccess('Entrega registrada', `Remito Nº ${hecha.remito_numero}`);
      setRevisando(false);
      setAjustes({});
      setDestino((actual) => ({ ...actual, nota: '' }));
      await onEntregado(hecha);
    } catch (fallo) {
      setError(friendlyError(fallo));
    } finally {
      setOcupado(false);
    }
  }

  const poner = (clave) => (e) => setDestino((actual) => ({ ...actual, [clave]: e.target.value }));

  return (
    <section className="dx-bloque">
      <h3>Por entregar ({pendientes.length})</h3>
      <p className="dx-nota">
        {pedido.usa_stock
          ? `${contar(disponibles, 'producto tiene', 'productos tienen')} mercadería para salir hoy. `
          : 'La empresa no lleva stock: se anota lo que sale. '}
        Se propone entregar todo lo que se puede; cambiá lo que haga falta.
      </p>
      {pendientes.length > 8 && (
        <Filtros
          texto={texto}
          etiqueta="Buscar producto"
          onBuscar={setTexto}
          opciones={disponibles < pendientes.length ? [
            { valor: 'todos', nombre: 'Todos' },
            { valor: 'hay', nombre: 'Con mercadería', cantidad: disponibles },
            { valor: 'no', nombre: 'Sin mercadería', cantidad: pendientes.length - disponibles },
          ] : []}
          valor={filtro}
          onFiltrar={setFiltro}
        />
      )}
      <div className="dx-grupo">
        <Boton onClick={() => ponerTodo(null)}>Entregar todo lo que se puede</Boton>
        <Boton onClick={() => ponerTodo('0')}>Poner todo en cero</Boton>
      </div>
      {!filas.length && <Vacio titulo="Ningún producto con esa búsqueda" />}
      <ul className="dx-renglones holgados">
        {pager.visible.map((linea) => (
          <Renglon
            key={linea.linea}
            linea={linea}
            ajuste={ajustes[linea.linea]}
            reparto={repartos.get(linea.linea)}
            pedido={pedido}
            depositoPorDefecto={depositoPorDefecto}
            onCambiar={(cambios) => cambiar(linea.linea, cambios)}
          />
        ))}
      </ul>
      <Paginas pagina={pager.page} total={filas.length} porPagina={POR_PAGINA} onCambiar={pager.setPage}
        nombre={['producto', 'productos']} />
      {conError > 0 && (
        <p className="dx-error" role="alert">
          {contar(conError, 'producto tiene', 'productos tienen')} una cantidad para revisar.
        </p>
      )}
      {partes.length > 500 && <p className="dx-error">Son demasiados renglones: entregá en dos veces.</p>}
      <Boton variante="principal" disabled={!partes.length || partes.length > 500 || conError > 0}
        onClick={() => { setError(''); setRevisando(true); }}>
        <Truck size={16} aria-hidden="true" /> Revisar entrega ({contar(elegidos, 'producto', 'productos')})
      </Boton>

      <Dialogo
        ancho
        abierto={revisando}
        ocupado={ocupado}
        titulo={`Entregar del pedido Nº ${pedido.numero}`}
        descripcion={pedido.usa_stock
          ? 'Al confirmar se descuenta el stock, se genera el remito y lo entregado pasa a cobrarse.'
          : 'Al confirmar se genera el remito y lo entregado pasa a cobrarse.'}
        onCerrar={() => setRevisando(false)}
        pie={(
          <>
            <Boton disabled={ocupado} onClick={() => setRevisando(false)}>Volver</Boton>
            <Boton type="submit" form="entregar-pedido" variante="principal" cargando={ocupado}
              disabled={destino.destinatario.trim().length < 3}>
              Confirmar entrega
            </Boton>
          </>
        )}
      >
        <form id="entregar-pedido" className="dx-bloque" onSubmit={entregar}>
          <div className="dx-pares">
            <Campo etiqueta="A quién se entrega" required minLength={3} maxLength={120}
              value={destino.destinatario} onChange={poner('destinatario')} />
            <Campo etiqueta="Dirección de entrega" maxLength={300}
              value={destino.direccion_entrega} onChange={poner('direccion_entrega')} />
          </div>
          <Campo etiqueta="Observaciones (opcional)" maxLength={250} value={destino.nota} onChange={poner('nota')} />
          <Tabla
            columnas={[
              { clave: 'nombre', titulo: 'Producto' },
              { clave: 'desde', titulo: 'Sale de' },
              { clave: 'cantidad', titulo: 'Cantidad', numero: true },
            ].filter((c) => pedido.usa_stock || c.clave !== 'desde')}
            filas={revision}
            porPagina={25}
          />
          {error && <p role="alert" className="dx-error">{error}</p>}
        </form>
      </Dialogo>
    </section>
  );
}
