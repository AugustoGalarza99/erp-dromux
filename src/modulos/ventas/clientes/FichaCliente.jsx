import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Insignia from '../../../compartido/componentes/Insignia';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { getCustomerSituation } from './clientes';
import { CONDICIONES_IVA, TIPOS_DOCUMENTO } from './datosCliente';

const VISTAS = [
  { valor: 'datos', nombre: 'Datos' },
  { valor: 'precios', nombre: 'Precios y condiciones' },
  { valor: 'contactos', nombre: 'Contactos y direcciones' },
];

function Renglones({ pares }) {
  return (
    <ul className="dx-renglones holgados">
      {pares.map(([nombre, valor]) => (
        <li key={nombre}><span className="dx-sub">{nombre}</span>{valor || '—'}</li>
      ))}
    </ul>
  );
}

export function documentoDe(cliente) {
  if (!cliente.tax_id) return 'Sin documento';
  const tipo = TIPOS_DOCUMENTO[cliente.documento_tipo];
  return tipo && cliente.documento_tipo !== 'otro' ? `${tipo} ${cliente.tax_id}` : cliente.tax_id;
}

/* Límite y deuda: solo para quien puede ver las autorizaciones; el servidor lo vuelve a controlar. */
function Situacion({ cliente }) {
  const { activeCompanyId, user } = useAuth();
  const query = useQuery({
    queryKey: ['sales-customer-situation', user?.id, activeCompanyId, cliente.id],
    queryFn: () => getCustomerSituation(activeCompanyId, cliente.id),
  });
  if (query.error) {
    return <AvisoError titulo="No se pudo calcular la deuda" texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />;
  }
  const s = query.data;
  const conLimite = s?.limite != null;
  return (
    <>
      <Datos datos={[
        { nombre: 'Límite de crédito', valor: !s ? '…' : conLimite ? dinero(s.limite) : 'Sin límite' },
        { nombre: 'Debe', valor: s ? dinero(s.deuda) : '…' },
        { nombre: 'Pedido sin entregar', valor: s ? dinero(s.en_pedidos) : '…' },
        ...(conLimite ? [{ nombre: 'Disponible', valor: dinero(s.disponible), urgente: Number(s.disponible) < 0 }] : []),
      ]} />
      <p className="dx-nota">Lo que se vende como Presupuesto cuenta sin IVA; lo que lleva factura, con IVA.</p>
    </>
  );
}

function Precios({ cliente, contexto }) {
  const { can, user } = useAuth();
  const { listas, extras, tipos, personas, opciones } = contexto;
  const ids = [cliente.lista_id, ...(extras.get(cliente.id) ?? []).filter((id) => id !== cliente.lista_id)].filter(Boolean);
  const nombreLista = (id) => {
    const lista = listas.find((entrada) => entrada.id === id);
    if (!lista) return 'Lista de precios';
    return `${lista.name} (${lista.currency})${lista.archived ? ' · archivada' : ''}`;
  };
  const tipo = tipos.find((entrada) => entrada.id === cliente.tipo_id);
  const vendedor = personas.find((entrada) => entrada.usuario_id === cliente.vendedor_id)?.nombre
    ?? (cliente.vendedor_id === user?.id ? 'Vos' : cliente.vendedor_id ? 'Asignado' : 'Sin asignar: lo ven todos');
  const habitual = (valor, formato) => (valor == null ? 'Lo habitual de la empresa' : `Lo habitual: ${formato(valor)}`);

  return (
    <>
      {can('ventas_autorizaciones', 'ver') && <Situacion cliente={cliente} />}
      <Renglones pares={[
        ['Listas de precios', ids.length ? (
          ids.map((id, indice) => (
            <span className="dx-sub" key={id}>
              {nombreLista(id)} {indice === 0 && ids.length > 1 && <Insignia>Principal</Insignia>}
            </span>
          ))
        ) : tipo?.lista_id ? `Las de su tipo: ${nombreLista(tipo.lista_id)}` : 'La lista general'],
        ['Tipo de cliente', tipo?.nombre ?? 'Sin tipo'],
        ['Vendedor', vendedor],
        ['Plazo de pago', cliente.plazo_dias == null
          ? habitual(opciones?.plazo_dias, (n) => contar(n, 'día', 'días'))
          : contar(cliente.plazo_dias, 'día', 'días')],
        ['Anticipo', cliente.anticipo == null
          ? habitual(opciones?.anticipo_porcentaje, porcentaje)
          : porcentaje(cliente.anticipo)],
      ]} />
      {!can('ventas_autorizaciones', 'gestionar') && (
        <p className="dx-nota">Estas condiciones las cambia quien autoriza condiciones especiales.</p>
      )}
    </>
  );
}

function Contactos({ cliente }) {
  return (
    <>
      <h3>Contactos</h3>
      {!cliente.contactos.length && <p className="dx-nota">Sin contactos cargados.</p>}
      <ul className="dx-renglones holgados">
        {cliente.contactos.map((c, indice) => (
          <li key={indice}>
            {c.nombre}
            <span className="dx-sub">{[c.cargo, c.telefono, c.email].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
      </ul>
      <h3>Direcciones de entrega</h3>
      {!cliente.direcciones.length && <p className="dx-nota">Sin otras direcciones.</p>}
      <ul className="dx-renglones holgados">
        {cliente.direcciones.map((d, indice) => (
          <li key={indice}>
            {d.nombre || d.direccion}
            <span className="dx-sub">
              {[d.nombre && d.direccion, d.localidad, d.provincia, d.codigo_postal, d.nota].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function FichaCliente({ cliente, contexto, ocupado, onEditar, onActivar, onEliminar }) {
  const { can } = useAuth();
  const [vista, setVista] = useState('datos');

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>{cliente.name}</h2>
          <p>{[documentoDe(cliente), CONDICIONES_IVA[cliente.iva]].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="dx-grupo">
          {!cliente.active && <Insignia estado="atencion">Inactivo</Insignia>}
          {can('ventas_cobranzas', 'ver') && (
            <Link className="dx-boton" to={`/sales/cobranzas?cliente=${cliente.id}`}>Ver su cuenta</Link>
          )}
          {can('ventas_clientes', 'editar') && (
            <>
              <Boton onClick={onEditar}><Pencil size={16} aria-hidden="true" /> Editar</Boton>
              <MasAcciones grupos={[
                [{
                  nombre: cliente.active ? 'Desactivar' : 'Activar',
                  apagada: ocupado ? 'Guardando…' : undefined,
                  onClick: onActivar,
                }],
                [{ nombre: 'Eliminar', destructiva: true, apagada: ocupado ? 'Guardando…' : undefined, onClick: onEliminar }],
              ]} />
            </>
          )}
        </div>
      </header>
      <Vistas etiqueta="Partes de la ficha" opciones={VISTAS} valor={vista} onCambiar={setVista} />
      {vista === 'datos' && (
        <Renglones pares={[
          ['Teléfono', cliente.phone],
          ['Correo', cliente.email],
          ['Dirección', cliente.address],
          ['Condición de IVA', CONDICIONES_IVA[cliente.iva]],
          ['Notas', cliente.notes],
        ]} />
      )}
      {vista === 'precios' && <Precios cliente={cliente} contexto={contexto} />}
      {vista === 'contactos' && <Contactos cliente={cliente} />}
    </div>
  );
}
