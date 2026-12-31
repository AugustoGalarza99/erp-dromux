import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { isMissingFunction } from '../../ventas/compartido/pricing';
import CompanyProfileDialog from '../../ventas/presupuestos/CompanyProfileDialog';
import { eliminarPunto, getOpciones, guardarOpciones, guardarPunto } from '../compartido/facturacion';

const FALTANTES = {
  condicion_iva: 'La condición de IVA de la empresa',
  inicio_actividades: 'La fecha de inicio de actividades',
  ingresos_brutos: 'El número de Ingresos Brutos',
  razon_social: 'La razón social (Datos de la empresa)',
  domicilio: 'El domicilio (Datos de la empresa)',
  cuit: 'El CUIT (Datos de la empresa)',
  punto_venta: 'Un punto de venta activo',
};

const MOMENTOS = {
  al_entregar: 'Cuando se entrega',
  al_vender: 'Apenas se vende',
  al_cobrar: 'Cuando se cobra',
  fin_de_mes: 'A fin de mes',
};

function DatosFiscales({ opciones, onGuardado }) {
  const { activeCompanyId } = useAuth();
  const [form, setForm] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    setForm({
      condicion_iva: opciones.condicion_iva ?? '',
      ingresos_brutos: opciones.ingresos_brutos,
      inicio_actividades: opciones.inicio_actividades ?? '',
      momento: opciones.momento,
      iva_cero: opciones.iva_cero,
    });
  }, [opciones]);
  if (!form) return null;
  const set = (clave) => (e) => setForm({ ...form, [clave]: e.target.value });
  const fijo = !opciones.puede_configurar;

  async function guardar(e) {
    e.preventDefault();
    setOcupado(true);
    try {
      await guardarOpciones(activeCompanyId, form);
      notifySuccess('Datos fiscales guardados');
      await onGuardado();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="dx-tarjeta dx-bloque fac-caja" onSubmit={guardar}>
      <h2>Datos fiscales</h2>
      <div className="dx-pares">
        <label>Condición de IVA de la empresa
          <select required disabled={fijo} value={form.condicion_iva} onChange={set('condicion_iva')}>
            <option value="">Elegí…</option>
            <option value="responsable_inscripto">Responsable Inscripto</option>
            <option value="monotributista">Monotributista</option>
            <option value="exento">Exento</option>
          </select>
        </label>
        <label>Ingresos Brutos
          <input disabled={fijo} maxLength={40} value={form.ingresos_brutos} onChange={set('ingresos_brutos')} />
        </label>
        <label>Inicio de actividades
          <input type="date" disabled={fijo} value={form.inicio_actividades} onChange={set('inicio_actividades')} />
        </label>
        <label>¿Cuándo facturás?
          <select disabled={fijo} value={form.momento} onChange={set('momento')}>
            {Object.entries(MOMENTOS).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
          </select>
        </label>
        <label>Un producto con IVA 0 es
          <select disabled={fijo} value={form.iva_cero} onChange={set('iva_cero')}>
            <option value="exento">Exento</option>
            <option value="no_gravado">No gravado</option>
            <option value="gravado">Gravado al 0 %</option>
          </select>
        </label>
      </div>
      {!fijo && (
        <div className="dx-grupo"><Boton type="submit" variante="principal" cargando={ocupado}>Guardar datos fiscales</Boton></div>
      )}
    </form>
  );
}

function DialogoPunto({ punto, onCerrar, onGuardado }) {
  const { activeCompanyId } = useAuth();
  const [form, setForm] = useState({
    numero: punto.numero ?? '', nombre: punto.nombre ?? '', predeterminado: Boolean(punto.predeterminado), activo: punto.activo ?? true,
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  async function guardar(e) {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError('');
    try {
      await guardarPunto(activeCompanyId, punto.id ?? null, form);
      notifySuccess('Punto de venta guardado');
      await onGuardado();
      onCerrar();
    } catch (fallo) {
      setError(friendlyError(fallo));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo abierto ocupado={ocupado} onCerrar={onCerrar}
      titulo={punto.id ? `Punto de venta ${punto.numero}` : 'Nuevo punto de venta'}
      descripcion="El número tiene que ser el mismo que diste de alta en ARCA para facturar desde un sistema."
      pie={(
        <>
          <Boton onClick={onCerrar} disabled={ocupado}>Volver</Boton>
          <Boton type="submit" form="punto-venta" variante="principal" cargando={ocupado}>Guardar</Boton>
        </>
      )}
    >
      <form id="punto-venta" className="dx-bloque" onSubmit={guardar}>
        <label>Número
          <input type="number" min={1} max={99998} required disabled={punto.usado} value={form.numero}
            onChange={(e) => setForm({ ...form, numero: e.target.value })} />
        </label>
        <label>Nombre
          <input required minLength={2} maxLength={80} value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej.: Casa central" />
        </label>
        <label className="vta-marcar">
          <input type="checkbox" checked={form.predeterminado} onChange={(e) => setForm({ ...form, predeterminado: e.target.checked })} />
          Usarlo por defecto
        </label>
        <label className="vta-marcar">
          <input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} />
          Activo
        </label>
        {error && <p role="alert" className="dx-error">{error}</p>}
      </form>
    </Dialogo>
  );
}

/* Lo que se configura una vez: quién factura y desde qué puntos de venta. */
export default function PuntosVentaPage() {
  const { activeCompanyId, user, role } = useAuth();
  const client = useQueryClient();
  const [editando, setEditando] = useState(null);
  const [borrando, setBorrando] = useState(null);
  const [empresa, setEmpresa] = useState(false);
  const consulta = useQuery({
    queryKey: ['facturacion-opciones', user?.id, activeCompanyId],
    queryFn: () => getOpciones(activeCompanyId),
    enabled: Boolean(activeCompanyId), retry: false,
  });
  const actualizar = () => client.invalidateQueries();

  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">La facturación todavía no está activa en este entorno.</p></Contenido>;
  }
  const opciones = consulta.data;

  async function eliminar() {
    try {
      await eliminarPunto(activeCompanyId, borrando.id);
      notifySuccess('Punto de venta eliminado');
      await actualizar();
    } catch (error) {
      notifyError(error);
    } finally {
      setBorrando(null);
    }
  }

  return (
    <Contenido acciones={opciones?.puede_configurar && (
      <Boton variante="principal" onClick={() => setEditando({})}>
        <Plus size={17} aria-hidden="true" /> Nuevo punto de venta
      </Boton>
    )}>
      {consulta.error && (
        <AvisoError titulo="No se pudo cargar la configuración" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {opciones && (
        <>
          {opciones.entorno === 'prueba' && (
            <p className="fac-atencion" role="note">
              La empresa está en modo de prueba de ARCA: las facturas no tienen validez. Pasar a modo real lo hace Dromux.
            </p>
          )}
          {opciones.faltan.length > 0 && (
            <div className="fac-error" role="alert">
              Para poder facturar falta: {opciones.faltan.map((f) => FALTANTES[f] ?? f).join(' · ')}.
            </div>
          )}
          <section className="dx-tarjeta dx-lista" aria-label="Puntos de venta">
            {!opciones.puntos_venta.length && (
              <Vacio titulo="Sin puntos de venta" texto="Cargá el número que diste de alta en ARCA para facturar desde un sistema." />
            )}
            <ul className="dx-renglones holgados">
              {opciones.puntos_venta.map((p) => (
                <li key={p.id} className="dx-renglon">
                  <div>
                    <strong>{p.numero} · {p.nombre}</strong>
                    <span className="dx-sub">{p.usado ? 'Ya tiene comprobantes' : 'Sin comprobantes'}</span>
                  </div>
                  <div className="dx-grupo">
                    {p.predeterminado && <Insignia estado="bien">Por defecto</Insignia>}
                    {!p.activo && <Insignia>Desactivado</Insignia>}
                    {opciones.puede_configurar && <Boton onClick={() => setEditando(p)}>Editar</Boton>}
                    {opciones.puede_configurar && !p.usado && <Boton variante="texto" onClick={() => setBorrando(p)}>Eliminar</Boton>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="dx-tarjeta dx-bloque fac-caja">
            <h2>Datos de la empresa</h2>
            <p className="dx-nota">
              {[opciones.razon_social, opciones.cuit && `CUIT ${opciones.cuit}`, opciones.domicilio].filter(Boolean).join(' · ') || 'Sin cargar.'}
            </p>
            {role === 'administrador' && (
              <div className="dx-grupo">
                <Boton onClick={() => setEmpresa(true)}><Building2 size={16} aria-hidden="true" /> Cambiar datos de la empresa</Boton>
              </div>
            )}
          </section>
          <DatosFiscales opciones={opciones} onGuardado={actualizar} />
        </>
      )}
      {editando && <DialogoPunto punto={editando} onCerrar={() => setEditando(null)} onGuardado={actualizar} />}
      <Dialogo abierto={Boolean(borrando)} titulo={`Eliminar el punto de venta ${borrando?.numero ?? ''}`} onCerrar={() => setBorrando(null)}
        descripcion="Todavía no tiene comprobantes: se puede borrar."
        pie={(
          <>
            <Boton onClick={() => setBorrando(null)}>Volver</Boton>
            <Boton variante="destructivo" onClick={eliminar}>Eliminar</Boton>
          </>
        )}
      />
      <CompanyProfileDialog open={empresa} onClose={() => setEmpresa(false)} onSaved={actualizar} />
    </Contenido>
  );
}
