import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Banknote, FileDown, HandCoins, PiggyBank, UserRound } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { situacionMarca } from '../../facturacion/compartido/estados';
import { useMarcas } from '../../facturacion/compartido/marcas';
import { aCentavos, comoPaga, nombreMovimiento, pesos, saldoEnPalabras } from './calculoCobranza';
import { getAccount } from './cobranzas';
import DetalleRecibo from './DetalleRecibo';
import { DevolverSaldo, ResumenCuenta, UsarSaldo } from './DialogosCuenta';
import NuevoRecibo from './NuevoRecibo';

const DE_A = 10;

/* La cuenta de un cliente. ?venta= o ?pedido= con ?cobrar=1 abren el cobro ya preparado. */
export default function CuentaCliente({ clienteId, cuentas, onCambio }) {
  const { activeCompanyId, user, can, planIncluye } = useAuth();
  const [params, setParams] = useSearchParams();
  const [pagina, setPagina] = useState(0);
  const [visibles, setVisibles] = useState(DE_A);
  const [dialogo, setDialogo] = useState('');
  const [recibo, setRecibo] = useState(null);
  const consulta = useQuery({
    queryKey: ['cuenta-cliente', user?.id, activeCompanyId, clienteId, pagina],
    queryFn: () => getAccount(activeCompanyId, clienteId, { pagina }),
    retry: false,
    placeholderData: (previa) => previa,
  });
  const cuenta = consulta.data;
  const marcas = useMarcas({ ventas: (cuenta?.pendientes ?? []).map((v) => v.venta_id) });
  const puedeCobrar = can('ventas_cobranzas', 'crear');
  // La venta o el pedido desde donde se llegó valen solo para ese cobro: los siguientes reparten solos.
  const [preparado, setPreparado] = useState({});

  // Se llegó desde una venta o un pedido: el cobro se abre solo, una vez.
  useEffect(() => {
    if (!cuenta || params.get('cobrar') !== '1') return;
    if (puedeCobrar) {
      setPreparado({ ventaId: params.get('venta'), pedidoId: params.get('pedido') });
      setDialogo('cobro');
    }
    setParams((actual) => {
      const siguiente = new URLSearchParams(actual);
      ['cobrar', 'venta', 'pedido'].forEach((clave) => siguiente.delete(clave));
      return siguiente;
    }, { replace: true });
  }, [cuenta, puedeCobrar]);

  if (consulta.isPending) return <Esqueleto />;
  if (consulta.error) {
    return <AvisoError titulo="No se pudo cargar la cuenta" texto={friendlyError(consulta.error)} onReintentar={() => consulta.refetch()} />;
  }

  const { cliente, completa } = cuenta;
  const pendiente = Number(cuenta.pendiente);
  const vencido = Number(cuenta.vencido);
  // Las señas de pedidos abiertos están reservadas: no se usan ni se devuelven desde acá.
  // Ventas de mostrador: cada una es de otra persona, así que se cobra y se devuelve por venta.
  const mostrador = Boolean(cliente.mostrador);
  const libre = completa && !mostrador ? pesos(Math.max(0, aCentavos(cuenta.a_favor) - aCentavos(cuenta.senas))) : 0;
  const puedeUsar = puedeCobrar && libre > 0 && pendiente > 0;
  const usaCuentas = planIncluye('finanzas');
  const puedeDevolver = libre > 0 && can('ventas_cobranzas', 'gestionar')
    && (!usaCuentas || (can('finanzas', 'crear') && can('finanzas', 'ver')));

  const actualizar = async () => {
    await onCambio();
    await consulta.refetch();
  };

  let sigue;
  if (mostrador) {
    sigue = pendiente > 0
      ? { titulo: 'Cobrar una venta', texto: 'Son de distintas personas: elegí abajo cuál se cobra.' }
      : { titulo: 'No queda nada por cobrar', texto: 'Las ventas sin ficha están cobradas.' };
  } else if (vencido > 0) sigue = { titulo: 'Cobrar lo vencido', texto: `Hay ${dinero(vencido)} vencidos de ${dinero(pendiente)} pendientes.` };
  else if (pendiente > 0) sigue = { titulo: 'Registrar un cobro', texto: `Faltan cobrar ${dinero(pendiente)}, sin nada vencido.` };
  else sigue = { titulo: 'No debe nada', texto: 'Podés registrar una seña o un pago por adelantado.' };
  if (!puedeCobrar) sigue = { titulo: pendiente > 0 ? 'Falta cobrar' : 'No debe nada', texto: 'Cobra alguien con permiso para registrar cobros.' };

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>{cliente.nombre}</h2>
          <p>{mostrador ? 'Ventas de mostrador, sin cliente cargado' : [cliente.identificacion, cliente.telefono, `Plazo ${cliente.plazo_dias} días`].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="dx-grupo">
          {vencido > 0 && <Insignia estado="urgente">Con deuda vencida</Insignia>}
          <MasAcciones grupos={[[
            completa && !mostrador && { nombre: 'Resumen de cuenta (PDF)', icono: <FileDown size={16} />, onClick: () => setDialogo('resumen') },
            puedeUsar && { nombre: 'Usar el saldo a favor', icono: <PiggyBank size={16} />, onClick: () => setDialogo('usar') },
            puedeDevolver && { nombre: 'Devolver dinero', icono: <HandCoins size={16} />, onClick: () => setDialogo('devolver') },
            !mostrador && can('ventas_clientes', 'ver') && { nombre: 'Ver el cliente', icono: <UserRound size={16} />, a: `/sales/customers?id=${cliente.id}` },
          ]]} />
        </div>
      </header>

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {puedeCobrar && !mostrador && (
          <Boton variante="principal" onClick={() => { setPreparado({}); setDialogo('cobro'); }}>
            <Banknote size={16} aria-hidden="true" /> Registrar cobro
          </Boton>
        )}
      </LoQueSigue>

      {completa ? (
        <div className="vta-datos">
          <Datos datos={[
            { nombre: 'Debe', valor: dinero(cuenta.pendiente) },
            { nombre: 'Vencido', valor: dinero(cuenta.vencido), urgente: vencido > 0 },
            { nombre: 'A favor', valor: dinero(cuenta.a_favor) },
            ...(cuenta.limite === undefined || mostrador ? [] : [{ nombre: 'Límite de crédito', valor: dinero(cuenta.limite, { vacio: 'Sin límite' }) }]),
          ]} />
        </div>
      ) : (
        <p className="dx-nota">Ves solo tus ventas pendientes de este cliente, sin su saldo total.</p>
      )}
      {completa && Number(cuenta.senas) > 0 && (
        <p className="dx-nota">De lo que tiene a favor, {dinero(cuenta.senas)} son señas de pedidos abiertos.</p>
      )}
      {completa && !mostrador && <p className="dx-nota">{comoPaga(cuenta.pagos)}</p>}

      <section className="dx-bloque">
        <h3>Ventas pendientes ({cuenta.ventas_pendientes})</h3>
        {!cuenta.pendientes.length && <p className="dx-nota">No hay ventas pendientes.</p>}
        <ul className="dx-renglones">
          {cuenta.pendientes.slice(0, visibles).map((venta) => (
            <li key={venta.venta_id}>
              <Fila
                titulo={`Venta Nº ${venta.numero}${mostrador ? ` · ${venta.cliente_nombre}` : ''} · falta ${dinero(venta.pendiente)}`}
                detalle={`${fecha(venta.creado_en)} · ${venta.vencida ? 'venció' : 'vence'} ${fecha(venta.vence_en)}${
                  Number(venta.pagado) > 0 ? ` · pagado ${dinero(venta.pagado)}` : ''}${
                  situacionMarca(marcas[venta.venta_id]) ? ` · ${situacionMarca(marcas[venta.venta_id]).nombre}` : ''}`}
                fin={<Insignia estado={venta.vencida ? 'urgente' : 'atencion'}>{venta.vencida ? 'Vencida' : 'Por vencer'}</Insignia>}
                a={can('ventas_pedidos', 'ver') ? `/sales/orders?id=${venta.venta_id}` : undefined}
              />
              {mostrador && puedeCobrar && (
                <Boton onClick={() => { setPreparado({ ventaId: venta.venta_id }); setDialogo('cobro'); }}>
                  <Banknote size={16} aria-hidden="true" /> Cobrar la venta Nº {venta.numero}
                </Boton>
              )}
            </li>
          ))}
        </ul>
        {cuenta.pendientes.length > visibles && (
          <Boton onClick={() => setVisibles(visibles + 40)}>Mostrar más ({cuenta.pendientes.length - visibles})</Boton>
        )}
        {cuenta.ventas_pendientes > cuenta.pendientes.length && (
          <p className="dx-nota">
            Se muestran las {cuenta.pendientes.length} que vencen antes. Al cobrarlas aparecen las siguientes.
          </p>
        )}
      </section>

      {completa && (
        <section className="dx-bloque">
          <h3>Movimientos</h3>
          {!cuenta.movimientos.length && <Vacio titulo="Sin movimientos" />}
          <ul className="dx-renglones">
            {cuenta.movimientos.map((m) => {
              const esRecibo = m.tipo === 'recibo' || m.tipo === 'recibo_anulado';
              const importe = Number(m.debe) ? `+ ${dinero(m.debe)}` : `− ${dinero(m.haber)}`;
              return (
                <li key={`${m.tipo}-${m.documento_id}-${m.saldo}`}>
                  <Fila
                    onClick={esRecibo ? () => setRecibo({ id: m.documento_id }) : undefined}
                    titulo={`${nombreMovimiento(m)} · ${importe}`}
                    detalle={`${fecha(m.fecha)} · ${saldoEnPalabras(m.saldo)}${m.detalle ? ` · ${m.detalle}` : ''}`}
                    accion={esRecibo ? 'Ver' : undefined}
                  />
                </li>
              );
            })}
          </ul>
          <Paginas pagina={pagina} total={cuenta.total_movimientos} porPagina={50} onCambiar={setPagina}
            nombre={['movimiento', 'movimientos']} />
        </section>
      )}
      {!completa && (
        <p className="dx-nota">{contar(cuenta.pendientes.length, 'venta tuya pendiente', 'ventas tuyas pendientes')}.</p>
      )}

      {dialogo === 'cobro' && (
        <NuevoRecibo ventaId={preparado.ventaId} pedidoId={preparado.pedidoId} cuentas={cuentas}
          cuenta={mostrador ? { ...cuenta, pendientes: cuenta.pendientes.filter((v) => v.venta_id === preparado.ventaId) } : cuenta}
          onCerrar={() => setDialogo('')}
          onRegistrado={async (nuevo) => {
            setDialogo('');
            setRecibo({ id: nuevo.recibo_id, recien: true });
            setPagina(0);
            await actualizar();
          }} />
      )}
      {dialogo === 'usar' && (
        <UsarSaldo cuenta={cuenta} disponible={libre} onCerrar={() => setDialogo('')} onListo={actualizar} />
      )}
      {dialogo === 'devolver' && (
        <DevolverSaldo cuenta={cuenta} disponible={libre} cuentas={cuentas} onCerrar={() => setDialogo('')} onListo={actualizar} />
      )}
      {dialogo === 'resumen' && <ResumenCuenta clienteId={cliente.id} onCerrar={() => setDialogo('')} />}
      {recibo && (
        <DetalleRecibo reciboId={recibo.id} recien={recibo.recien} onCerrar={() => setRecibo(null)} onAnulado={actualizar} />
      )}
    </div>
  );
}
