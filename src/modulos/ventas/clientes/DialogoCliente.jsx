import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { getCustomerSituation, saveCustomer } from './clientes';
import { CONDICIONES_IVA, TIPOS_DOCUMENTO, errorDocumento } from './datosCliente';

const CONTACTO = [['nombre', 'Nombre'], ['cargo', 'Cargo o sector'], ['telefono', 'Teléfono'], ['email', 'Correo']];
const DIRECCION = [
  ['nombre', 'Cómo la llamás'], ['direccion', 'Calle y número'], ['localidad', 'Localidad'],
  ['provincia', 'Provincia'], ['codigo_postal', 'Código postal'], ['nota', 'Indicaciones'],
];

const texto = (valor) => (valor == null ? '' : String(valor));

/* Contactos o direcciones: varios renglones iguales. */
function Repetidos({ titulo, campos, obligatorio, filas, onCambiar, agregar }) {
  const cambiar = (indice, campo, valor) =>
    onCambiar(filas.map((fila, i) => (i === indice ? { ...fila, [campo]: valor } : fila)));
  return (
    <>
      {filas.map((fila, indice) => (
        <fieldset className="vta-grupo" key={indice}>
          <legend>{titulo} {indice + 1}</legend>
          <div className="dx-pares">
            {campos.map(([campo, etiqueta]) => (
              <label key={campo}>{etiqueta}
                <input maxLength={240} required={campo === obligatorio} value={fila[campo] ?? ''}
                  onChange={(event) => cambiar(indice, campo, event.target.value)} />
              </label>
            ))}
          </div>
          <Boton variante="texto" onClick={() => onCambiar(filas.filter((_, i) => i !== indice))}>
            <Trash2 size={16} aria-hidden="true" /> Quitar
          </Boton>
        </fieldset>
      ))}
      <Boton disabled={filas.length >= 20}
        onClick={() => onCambiar([...filas, Object.fromEntries(campos.map(([campo]) => [campo, '']))])}>
        <Plus size={16} aria-hidden="true" /> {agregar}
      </Boton>
    </>
  );
}

/* Alta o edición de un cliente. Se monta al abrirlo. cliente: null para uno nuevo. */
export default function DialogoCliente({ cliente, contexto, onCerrar, onGuardado }) {
  const { activeCompanyId, user, can } = useAuth();
  const { autoriza, tipos, listas, personas, extras, opciones } = contexto;
  const situacion = useQuery({
    queryKey: ['sales-customer-situation', user?.id, activeCompanyId, cliente?.id],
    queryFn: () => getCustomerSituation(activeCompanyId, cliente.id),
    enabled: Boolean(cliente) && autoriza && can('ventas_autorizaciones', 'ver'),
  });
  const [inicial] = useState(() => ({
    nombre: cliente?.name ?? '',
    documento_tipo: cliente ? cliente.documento_tipo ?? (cliente.tax_id ? 'otro' : '') : '',
    identificacion_fiscal: cliente?.tax_id ?? '',
    condicion_iva: cliente?.iva ?? '',
    telefono: cliente?.phone ?? '',
    email: cliente?.email ?? '',
    direccion: cliente?.address ?? '',
    nota: cliente?.notes ?? '',
    contactos: cliente?.contactos ?? [],
    direcciones: cliente?.direcciones ?? [],
    tipo_cliente_id: cliente?.tipo_id ?? '',
    vendedor_id: cliente?.vendedor_id ?? '',
    plazo_dias: texto(cliente?.plazo_dias),
    anticipo_porcentaje: texto(cliente?.anticipo),
    listas: cliente?.lista_id
      ? [cliente.lista_id, ...(extras.get(cliente.id) ?? []).filter((id) => id !== cliente.lista_id)]
      : [],
  }));
  const [form, setForm] = useState(inicial);
  // El límite llega aparte: mientras no se toca, muestra el guardado y no se envía.
  const [limite, setLimite] = useState(null);
  const [vista, setVista] = useState('datos');
  const [busy, setBusy] = useState(false);
  const set = (campo) => (event) => setForm((actual) => ({ ...actual, [campo]: event.target.value }));
  const poner = (campo, valor) => setForm((actual) => ({ ...actual, [campo]: valor }));
  const puedeLimite = !cliente || Boolean(situacion.data);
  const vistas = [
    { valor: 'datos', nombre: 'Datos' },
    ...(autoriza ? [{ valor: 'precios', nombre: 'Precios y condiciones' }] : []),
    { valor: 'contactos', nombre: 'Contactos y direcciones' },
  ];

  const documentoMal = form.identificacion_fiscal
    ? errorDocumento(form.documento_tipo, form.identificacion_fiscal)
    : '';
  const [principal = '', ...otras] = form.listas;
  const disponibles = listas.filter((lista) => !lista.archived || inicial.listas.includes(lista.id));

  async function submit(event) {
    event.preventDefault();
    // Los campos de las otras partes no están en pantalla: se revisan acá.
    if (form.nombre.trim().length < 2) {
      setVista('datos');
      notifyError(new Error('Escribí el nombre del cliente.'));
      return;
    }
    if (documentoMal) {
      setVista('datos');
      notifyError(new Error(documentoMal));
      return;
    }
    if (form.contactos.some((c) => !c.nombre.trim()) || form.direcciones.some((d) => !d.direccion.trim())) {
      setVista('contactos');
      notifyError(new Error('Cada contacto lleva nombre y cada dirección, calle. Completalos o quitalos.'));
      return;
    }
    // Se envía solo lo que cambió: así nadie pisa datos ni condiciones que no tocó.
    const datos = Object.fromEntries(
      Object.entries(form).filter(([campo, valor]) => JSON.stringify(valor) !== JSON.stringify(inicial[campo])),
    );
    if (!cliente) datos.nombre = form.nombre;
    if (limite !== null) datos.limite_credito = limite;
    if ('documento_tipo' in datos || 'identificacion_fiscal' in datos) {
      datos.documento_tipo = form.documento_tipo;
      datos.identificacion_fiscal = form.identificacion_fiscal;
    }
    setBusy(true);
    try {
      const id = await saveCustomer(activeCompanyId, cliente?.id, datos);
      notifySuccess(cliente ? 'Cliente actualizado' : 'Cliente creado', form.nombre.trim());
      await onGuardado(id);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto
      ancho
      ocupado={busy}
      titulo={cliente ? 'Editar cliente' : 'Nuevo cliente'}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="cliente" variante="principal" cargando={busy}
            disabled={!can('ventas_clientes', cliente ? 'editar' : 'crear')}>
            {cliente ? 'Guardar cambios' : 'Crear cliente'}
          </Boton>
        </>
      )}
    >
      <Vistas etiqueta="Partes de la ficha" opciones={vistas} valor={vista} onCambiar={setVista} />
      <form id="cliente" onSubmit={submit} noValidate>
        {vista === 'datos' && (
          <>
            <label>Nombre o razón social
              <input maxLength={160} value={form.nombre} onChange={set('nombre')} />
            </label>
            <div className="dx-pares">
              <label>Tipo de documento
                <select value={form.documento_tipo} onChange={set('documento_tipo')}>
                  <option value="">Sin indicar</option>
                  {Object.entries(TIPOS_DOCUMENTO).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
                </select>
              </label>
              <label>Número
                <input maxLength={30} inputMode={form.documento_tipo === 'otro' ? undefined : 'numeric'}
                  value={form.identificacion_fiscal} aria-invalid={documentoMal ? true : undefined}
                  onChange={set('identificacion_fiscal')} />
                {documentoMal && <small role="alert">{documentoMal}</small>}
              </label>
            </div>
            <div className="dx-pares">
              <label>Condición de IVA
                <select value={form.condicion_iva} onChange={set('condicion_iva')}>
                  <option value="">Sin indicar</option>
                  {Object.entries(CONDICIONES_IVA).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
                </select>
              </label>
              <label>Teléfono<input type="tel" maxLength={40} value={form.telefono} onChange={set('telefono')} /></label>
            </div>
            <label>Correo electrónico<input type="email" maxLength={160} value={form.email} onChange={set('email')} /></label>
            <label>Dirección principal<input maxLength={240} value={form.direccion} onChange={set('direccion')} /></label>
            <label>Notas<textarea maxLength={500} value={form.nota} onChange={set('nota')} /></label>
          </>
        )}

        {vista === 'precios' && (
          <>
            <label>Lista de precios principal
              <select value={principal}
                onChange={(event) => poner('listas', event.target.value
                  ? [event.target.value, ...otras.filter((id) => id !== event.target.value)]
                  : [])}>
                <option value="">Sin lista propia: la de su tipo o la general</option>
                {disponibles.map((lista) => <option key={lista.id} value={lista.id}>{lista.name} ({lista.currency})</option>)}
              </select>
            </label>
            {principal && disponibles.length > 1 && (
              <fieldset className="vta-grupo vta-opciones">
                <legend>Otras listas que puede usar</legend>
                {disponibles.filter((lista) => lista.id !== principal).map((lista) => (
                  <label className="dx-casilla" key={lista.id}>
                    <input type="checkbox" checked={otras.includes(lista.id)}
                      onChange={(event) => poner('listas', event.target.checked
                        ? [principal, ...otras, lista.id]
                        : [principal, ...otras.filter((id) => id !== lista.id)])} />
                    {lista.name} ({lista.currency})
                  </label>
                ))}
              </fieldset>
            )}
            <div className="dx-pares">
              <label>Tipo de cliente
                <select value={form.tipo_cliente_id} onChange={set('tipo_cliente_id')}>
                  <option value="">Sin tipo</option>
                  {tipos.filter((t) => t.activo || t.id === inicial.tipo_cliente_id)
                    .map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                </select>
              </label>
              <label>Vendedor
                <select value={form.vendedor_id} onChange={set('vendedor_id')}>
                  <option value="">Sin asignar: lo ven todos</option>
                  {personas.map((p) => <option key={p.usuario_id} value={p.usuario_id}>{p.nombre}</option>)}
                </select>
              </label>
              <label>Plazo de pago (días)
                <input type="number" min="0" max="730" step="1" value={form.plazo_dias} onChange={set('plazo_dias')}
                  placeholder={`Habitual: ${opciones?.plazo_dias ?? '—'}`} />
              </label>
              <label>Anticipo (%)
                <input type="number" min="0" max="100" step="any" value={form.anticipo_porcentaje}
                  onChange={set('anticipo_porcentaje')} placeholder={`Habitual: ${opciones?.anticipo_porcentaje ?? '—'}`} />
              </label>
              {puedeLimite && (
                <label>Límite de crédito
                  <input type="number" min="0" step="any" placeholder="Sin límite"
                    value={limite ?? texto(situacion.data?.limite)} onChange={(event) => setLimite(event.target.value)} />
                </label>
              )}
            </div>
          </>
        )}

        {vista === 'contactos' && (
          <>
            <Repetidos titulo="Contacto" agregar="Agregar contacto" campos={CONTACTO} obligatorio="nombre"
              filas={form.contactos} onCambiar={(filas) => poner('contactos', filas)} />
            <Repetidos titulo="Dirección" agregar="Agregar dirección de entrega" campos={DIRECCION} obligatorio="direccion"
              filas={form.direcciones} onCambiar={(filas) => poner('direcciones', filas)} />
          </>
        )}
      </form>
    </Dialogo>
  );
}
