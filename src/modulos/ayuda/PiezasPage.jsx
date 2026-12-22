/*
 * Muestrario de piezas, solo en desarrollo (/piezas). Datos inventados y de rubros variados.
 */
import { useState } from 'react';
import { Clock, Plus, TriangleAlert } from 'lucide-react';
import AvisoError from '../../compartido/componentes/AvisoError';
import Avance from '../../compartido/componentes/Avance';
import Boton from '../../compartido/componentes/Boton';
import Campo from '../../compartido/componentes/Campo';
import Datos from '../../compartido/componentes/Datos';
import Dialogo from '../../compartido/componentes/Dialogo';
import Esqueleto from '../../compartido/componentes/Esqueleto';
import Fila from '../../compartido/componentes/Fila';
import Filtros from '../../compartido/componentes/Filtros';
import Insignia from '../../compartido/componentes/Insignia';
import ListaDetalle from '../../compartido/componentes/ListaDetalle';
import MasAcciones from '../../compartido/componentes/MasAcciones';
import LoQueSigue from '../../compartido/componentes/LoQueSigue';
import PanelAyuda from '../../compartido/componentes/PanelAyuda';
import Pantalla from '../../compartido/componentes/Pantalla';
import Pasos from '../../compartido/componentes/Pasos';
import Pestanas from '../../compartido/componentes/Pestanas';
import Tabla from '../../compartido/componentes/Tabla';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import Vacio from '../../compartido/componentes/Vacio';
import Vistas from '../../compartido/componentes/Vistas';
import { cantidad, dinero, fecha, fechaHora, hoy, porcentaje } from '../../compartido/utilidades/formato';

const MODULOS = ['inicio', 'produccion', 'stock', 'ventas', 'compras', 'finanzas', 'reportes', 'ajustes']
  .map((valor) => ({ valor, nombre: valor }));

const PASOS = ['En cola', 'Materiales', 'Fabricación', 'Terminada'];

const PRODUCTOS = ['Mesa plegable', 'Jabón líquido neutro', 'Bolsa tejida', 'Soporte metálico'];

/* 220 filas para revisar listas largas (D-007). */
const FILAS = Array.from({ length: 220 }, (_, i) => ({
  id: i + 1,
  material: `Material de ejemplo ${i + 1}`,
  previsto: String(((i * 7) % 90) + 1.5),
  costo: ((i * 137) % 900) * 10.5,
  falta: i % 9 === 0,
}));

const COLUMNAS = [
  { clave: 'material', titulo: 'Material' },
  { clave: 'previsto', titulo: 'Previsto', numero: true, render: (f) => cantidad(f.previsto, { unidad: 'u' }) },
  { clave: 'costo', titulo: 'Importe', numero: true, render: (f) => dinero(f.costo) },
  {
    clave: 'estado',
    titulo: 'Estado',
    render: (f) => (f.falta
      ? <Insignia estado="urgente">Falta stock</Insignia>
      : <Insignia estado="bien">Entregado</Insignia>),
  },
];

export default function PiezasPage() {
  const [modulo, setModulo] = useState('produccion');
  const [vista, setVista] = useState('planes');
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [elegida, setElegida] = useState(0);
  const [dialogo, setDialogo] = useState(false);
  const [ayuda, setAyuda] = useState(false);

  const filas = FILAS.filter((f) => (filtro === 'todos' || f.falta)
    && f.material.toLowerCase().includes(texto.toLowerCase()));

  return (
    <main className="dx dx-muestrario" data-modulo={modulo}>
      <Pantalla
        titulo="Piezas"
        frase="Muestrario del diseño nuevo, visible solo en desarrollo."
        acciones={(
          <>
            <Boton onClick={() => setAyuda(true)} aria-label="Ayuda de esta pantalla">?</Boton>
            <Boton variante="principal"><Plus size={18} aria-hidden="true" /> Nueva orden</Boton>
          </>
        )}
      >
        <Pestanas etiqueta="Color por módulo" opciones={MODULOS} valor={modulo} onCambiar={setModulo} />
        <Tarjeta titulo="Más acciones, avance y proceso cortado" aria-label="Piezas de la sesión 5">
          <MasAcciones grupos={[
            [{ nombre: 'Iniciar sin entregar' }, { nombre: 'Envasado y controles' }],
            [{ nombre: 'Cancelar orden', destructiva: true, apagada: 'Primero devolvé los materiales' }],
          ]} />
          <Avance hecho={3} total={8} texto="etapas terminadas" />
          <Pasos pasos={PASOS} actual={0} cortado={1} />
        </Tarjeta>

        <Tarjeta titulo="Botones">
          <div className="dx-pantalla-acciones">
            <Boton variante="principal">Principal</Boton>
            <Boton>Secundario</Boton>
            <Boton variante="texto">Texto</Boton>
            <Boton variante="destructivo">Eliminar</Boton>
            <Boton variante="principal" cargando>Guardando</Boton>
            <Boton disabled>Deshabilitado</Boton>
          </div>
        </Tarjeta>

        <Datos
          datos={[
            { nombre: 'En fabricación', valor: 2 },
            { nombre: 'Atrasadas', valor: 1, urgente: true },
            { nombre: 'Por cobrar', valor: dinero(2930000) },
          ]}
        />

        <Tarjeta titulo="Para resolver" accion={<Insignia estado="urgente">2 urgentes</Insignia>}>
          <ul>
            <li>
              <Fila
                icono={<Clock size={20} />}
                nivel="urgente"
                titulo="1 orden de fabricación atrasada"
                detalle="Mesa plegable, prevista para el 18/12"
                accion="Ver orden"
                onClick={() => {}}
              />
            </li>
            <li>
              <Fila
                icono={<TriangleAlert size={20} />}
                nivel="atencion"
                titulo="Nombre muy largo de un material que tiene que partirse en varias líneas sin desbordar la tarjeta"
                detalle="Fila informativa, sin acción"
                fin={<Insignia estado="atencion">Revisar</Insignia>}
              />
            </li>
            <li>
              <Fila titulo="Fila deshabilitada" detalle="Sin permiso" onClick={() => {}} disabled />
            </li>
          </ul>
        </Tarjeta>

        <Vistas
          etiqueta="Vista"
          opciones={[{ valor: 'planes', nombre: 'Planes' }, { valor: 'alcanza', nombre: '¿Me alcanza?' }]}
          valor={vista}
          onCambiar={setVista}
        />

        <ListaDetalle
          etiqueta="Lista de órdenes"
          lista={(
            <ul>
              {PRODUCTOS.map((producto, i) => (
                <li key={producto}>
                  <Fila
                    titulo={producto}
                    detalle={`Orden N.º ${24 + i}`}
                    seleccionada={elegida === i}
                    onClick={() => setElegida(i)}
                  />
                </li>
              ))}
            </ul>
          )}
          detalle={(
            <div className="dx-pantalla">
              <h2>{PRODUCTOS[elegida]}</h2>
              <Pasos pasos={PASOS} actual={elegida} terminado={elegida === 3} />
              <LoQueSigue titulo="Entregá los materiales" texto="Al entregarlos se descuentan del stock.">
                <Boton variante="principal" onClick={() => setDialogo(true)}>Entregar materiales</Boton>
              </LoQueSigue>
            </div>
          )}
        />

        <Tarjeta titulo="Tabla con 220 filas">
          <Filtros
            etiqueta="Buscar material"
            texto={texto}
            onBuscar={setTexto}
            opciones={[
              { valor: 'todos', nombre: 'Todos', cantidad: FILAS.length },
              { valor: 'faltan', nombre: 'Con faltante', cantidad: FILAS.filter((f) => f.falta).length },
            ]}
            valor={filtro}
            onFiltrar={setFiltro}
          />
          <Tabla
            columnas={COLUMNAS}
            filas={filas}
            porPagina={10}
            vacio={<Vacio titulo="Sin resultados" texto="Probá con otro nombre." />}
          />
        </Tarjeta>

        <Tarjeta titulo="Campos">
          <div className="dx-pantalla">
            <Campo etiqueta="Nombre" placeholder="Nombre del material" ayuda="Como lo conoce tu equipo." />
            <Campo etiqueta="Cantidad" inputMode="decimal" defaultValue="-1" error="La cantidad tiene que ser mayor que cero." />
            <Campo etiqueta="Unidad" como="select">
              <option>Unidad</option>
              <option>Kilogramo</option>
              <option>Metro</option>
            </Campo>
            <Campo etiqueta="Observaciones" como="textarea" disabled defaultValue="Campo deshabilitado" />
          </div>
        </Tarjeta>

        <Tarjeta titulo="Carga, vacío y error">
          <div className="dx-pantalla">
            <Esqueleto />
            <Vacio titulo="Todavía no hay fórmulas" texto="Una fórmula dice qué materiales lleva cada producto.">
              <Boton variante="principal">Crear la primera</Boton>
            </Vacio>
            <AvisoError
              titulo="No pudimos cargar las órdenes"
              texto="Revisá la conexión y probá de nuevo."
              onReintentar={() => {}}
            />
          </div>
        </Tarjeta>

        <Tarjeta titulo="Formatos">
          <Datos
            datos={[
              { nombre: 'dinero', valor: dinero('1284500.5') },
              { nombre: 'cantidad', valor: cantidad('12500.250000', { unidad: 'kg' }) },
              { nombre: 'fecha', valor: fecha('2026-12-18') },
              { nombre: 'fecha y hora', valor: fechaHora('2026-12-18T23:30:00Z') },
              { nombre: 'porcentaje', valor: porcentaje(12.345) },
              { nombre: 'hoy', valor: hoy() },
              { nombre: 'sin dato', valor: dinero(null) },
            ]}
          />
        </Tarjeta>
      </Pantalla>

      <Dialogo
        abierto={dialogo}
        titulo="Entregar materiales"
        onCerrar={() => setDialogo(false)}
        pie={(
          <>
            <Boton onClick={() => setDialogo(false)}>Cancelar</Boton>
            <Boton variante="principal" onClick={() => setDialogo(false)}>Entregar</Boton>
          </>
        )}
      >
        <p>Se van a descontar del stock.</p>
      </Dialogo>
      <PanelAyuda
        abierto={ayuda}
        titulo="Órdenes"
        onCerrar={() => setAyuda(false)}
        pasos={['Creá la orden.', 'Entregá los materiales.', 'Al terminar, indicá cuánto se obtuvo.']}
      />
    </main>
  );
}
