import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { listSellers } from '../clientes/clientes';
import { getDiscountPolicy, getSalePrices, listCustomers, listSaleProducts } from '../compartido/sales';
import ProductosPresupuesto from '../presupuestos/ProductosPresupuesto';
import { rotuloTotal } from './estadoPedido';
import RevisionPedido from './RevisionPedido';
import { createOrder, getQuoteSource, listsForCustomer, reviewOrder, sueltoDe } from './pedidos';

const VACIO = {
  clienteId: '', listaId: '', vendedorId: '', marca: 'con_factura', entrega: '', direccion: null,
  plazo: '', anticipo: '', nota: '',
};
const CANTIDAD = /^\d{1,12}(\.\d{1,6})?$/;

/*
 * Pedido nuevo, desde una cotización o desde cero, en una sola pantalla. El servidor revisa cada
 * cambio (precios, faltantes y autorizaciones) antes de dejar confirmar.
 */
export default function EditorPedido({ abierto, cotizacionId, opciones, onCerrar, onCreado }) {
  const { activeCompanyId, user, can } = useAuth();
  const scope = [user?.id, activeCompanyId];
  const enabled = Boolean(activeCompanyId && abierto);
  const [form, setForm] = useState(VACIO);
  const [lines, setLines] = useState([]);
  const [cargada, setCargada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const poner = (clave, valor) => setForm((actual) => ({ ...actual, [clave]: valor }));

  const origen = useQuery({
    queryKey: ['quote-source', ...scope, cotizacionId],
    queryFn: () => getQuoteSource(activeCompanyId, cotizacionId),
    enabled: enabled && Boolean(cotizacionId), retry: false,
  });
  const cotizacion = cotizacionId ? origen.data : null;

  // Los productos de la cotización se cargan una vez: después se pueden ajustar.
  useEffect(() => {
    if (!cotizacion || cargada === cotizacion.id) return;
    setForm({ ...VACIO, clienteId: cotizacion.cliente_id ?? '' });
    setLines(cotizacion.lineas.map((l) => (l.item_id ? {
      key: l.item_id, itemId: l.item_id, quantity: String(Number(l.cantidad)),
      discount: Number(l.descuento_porcentaje) ? String(Number(l.descuento_porcentaje)) : '',
      discountReason: l.descuento_motivo ?? '',
    } : { key: `suelto-${l.linea}`, presupuestoLinea: l.linea, quantity: String(Number(l.cantidad)), suelto: sueltoDe(l) })));
    setCargada(cotizacion.id);
  }, [cotizacion, cargada]);

  const respeta = Boolean(cotizacion) && (cotizacion.vigente_hasta >= hoy()
    || (cotizacion.estado === 'aceptado' && cotizacion.pedidos.length === 0));
  const vencida = Boolean(cotizacion) && !respeta;
  const cotizadas = useMemo(
    () => Object.fromEntries((cotizacion?.lineas ?? []).filter((l) => l.item_id).map((l) => [l.item_id, l])), [cotizacion]);

  const clientes = useQuery({ queryKey: ['sales-customers', ...scope], queryFn: () => listCustomers(activeCompanyId), enabled });
  const productos = useQuery({ queryKey: ['sales-products', ...scope], queryFn: () => listSaleProducts(activeCompanyId), enabled });
  const politica = useQuery({
    queryKey: ['sale-discount-policy', ...scope], queryFn: () => getDiscountPolicy(activeCompanyId),
    enabled, retry: false, staleTime: 60_000,
  });
  const listas = useQuery({
    queryKey: ['customer-price-lists', ...scope, form.clienteId],
    queryFn: () => listsForCustomer(activeCompanyId, form.clienteId),
    enabled: enabled && Boolean(form.clienteId), retry: false,
  });
  const vendedores = useQuery({
    queryKey: ['sellers', ...scope], queryFn: () => listSellers(activeCompanyId),
    enabled: enabled && can('ventas_de_todos', 'ver'), retry: false,
  });

  // Lo cotizado y vigente se respeta tal cual; lo demás sin cargar lleva el precio escrito acá.
  const precioFijo = (l) => respeta && Boolean(l.presupuestoLinea);
  const ids = lines.filter((l) => l.itemId).map((l) => l.itemId);
  const precios = useQuery({
    queryKey: ['order-prices', ...scope, form.clienteId, form.listaId, [...ids].sort().join(',')],
    queryFn: () => getSalePrices(activeCompanyId, form.clienteId, ids, form.listaId || null),
    enabled: enabled && Boolean(form.clienteId) && ids.length > 0 && ids.length <= 200, retry: false,
  });
  const cliente = (clientes.data ?? []).find((c) => c.id === form.clienteId);
  const activos = (productos.data ?? []).filter((p) => p.active);
  const porId = Object.fromEntries((productos.data ?? []).map((p) => [p.id, p]));
  const precioDe = Object.fromEntries((precios.data ?? []).map((p) => [p.item_id, p]));
  const baseOf = (itemId) => (respeta && cotizadas[itemId]
    ? Number(cotizadas[itemId].precio_unitario_lista)
    : precioDe[itemId]?.net_price ?? null);

  const cantidadesOk = lines.every((l) => CANTIDAD.test(l.quantity) && Number(l.quantity) > 0);
  const datos = form.clienteId && lines.length > 0 && lines.length <= 200 && cantidadesOk && (!cotizacionId || cargada)
    ? {
      cliente_id: form.clienteId,
      lineas: lines.map((l) => (l.suelto ? {
        cantidad: l.quantity,
        ...(precioFijo(l) ? { presupuesto_linea: l.presupuestoLinea }
          : { suelto: { ...l.suelto, precio: Number(l.suelto.precio) || 0 } }),
      } : {
        item_id: l.itemId,
        cantidad: l.quantity,
        ...(Number(l.discount) > 0
          ? { descuento_porcentaje: l.discount, descuento_motivo: l.discountReason.trim() } : {}),
      })),
      nota: form.nota.trim(),
      ...(form.listaId ? { lista_id: form.listaId } : {}),
      ...(form.vendedorId ? { vendedor_id: form.vendedorId } : {}),
      ...(cotizacion ? { presupuesto_id: cotizacion.id } : {}),
      ...(vencida ? { actualizar_precios: 'true' } : {}),
      ...(form.plazo !== '' ? { plazo_dias: form.plazo } : {}),
      ...(form.anticipo !== '' ? { anticipo_porcentaje: form.anticipo } : {}),
      ...(form.entrega ? { fecha_entrega: form.entrega } : {}),
      ...(form.direccion !== null ? { direccion_entrega: form.direccion } : {}),
      ...(opciones?.usa_marca ? { marca: form.marca } : {}),
    }
    : null;
  const clave = datos ? JSON.stringify(datos) : '';
  const claveQuieta = useDebouncedValue(clave);
  const revision = useQuery({
    queryKey: ['order-review', ...scope, claveQuieta],
    queryFn: () => reviewOrder(activeCompanyId, JSON.parse(claveQuieta)),
    enabled: enabled && Boolean(claveQuieta), retry: false,
  });
  // Solo vale la revisión de lo que se ve ahora.
  const vigente = clave && clave === claveQuieta && !revision.isFetching ? revision.data : null;
  // Un reintento con los mismos datos usa la misma solicitud: no crea dos pedidos.
  const solicitud = useMemo(() => crypto.randomUUID(), [clave]);

  function cerrar() {
    setError('');
    onCerrar();
  }

  async function confirmar(evento) {
    evento.preventDefault();
    if (!vigente || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const id = await createOrder(activeCompanyId, {
        ...datos, // La revisión devuelve los renglones en el mismo orden en que se enviaron.
        lineas: datos.lineas.map((l, i) => ({ ...l, precio_esperado: vigente.lineas[i].precio_unitario })),
      }, solicitud);
      notifySuccess(vigente.requiere_autorizacion && !vigente.puede_autorizar ? 'Pedido enviado a autorizar' : 'Pedido confirmado',
        vigente.cliente_nombre);
      setForm(VACIO);
      setLines([]);
      setCargada('');
      await onCreado(id);
    } catch (fallo) {
      setError(friendlyError(fallo));
      precios.refetch();
      revision.refetch();
    } finally {
      setOcupado(false);
    }
  }

  const cambiarLinea = (key, cambios) => setLines((actual) => actual.map((l) => (l.key === key ? { ...l, ...cambios } : l)));
  const pedidoVigente = cotizacion?.pedido;
  const boton = vigente?.requiere_autorizacion && !vigente.puede_autorizar ? 'Enviar a autorizar' : 'Confirmar pedido';
  const direcciones = [cliente?.address, ...(cliente?.direcciones ?? []).map((d) => d.direccion)].filter(Boolean);
  const topes = { max_discount_percent: politica.data?.max_discount_percent ?? 0, can_exceed: true };

  return (
    <Dialogo
      ancho
      abierto={abierto}
      ocupado={ocupado}
      titulo={cotizacion ? `Pasar a pedido la cotización Nº ${String(cotizacion.numero).padStart(5, '0')}` : 'Nuevo pedido'}
      onCerrar={cerrar}
      pie={(
        <>
          {vigente && <p className="dx-total">{rotuloTotal(vigente.suma_iva)} <strong>{dinero(vigente.total_a_cobrar)}</strong></p>}
          <Boton disabled={ocupado} onClick={cerrar}>Volver</Boton>
          <Boton type="submit" form="pedido" variante="principal" cargando={ocupado} disabled={!vigente || Boolean(pedidoVigente)}>
            {boton}
          </Boton>
        </>
      )}
    >
      {cotizacionId && origen.isPending ? <Esqueleto /> : (
        <form id="pedido" className="dx-bloque" onSubmit={confirmar}>
          {origen.error && <p role="alert" className="dx-error">{friendlyError(origen.error)}</p>}
          {pedidoVigente && <p role="alert" className="dx-error">Esta cotización ya tiene el pedido Nº {pedidoVigente.numero}.</p>}
          {vencida && (
            <p className="dx-nota" role="note">
              La cotización venció el {fecha(cotizacion.vigente_hasta)}: el pedido sale con los precios de hoy. Para mantener
              el precio anterior, cargá un descuento.
            </p>
          )}
          {cotizacion && !cotizacion.cliente_id && (
            <p className="dx-nota" role="note">La cotización es para un interesado: elegí el cliente (si no está, cargalo en Clientes).</p>
          )}

          <Campo etiqueta="Cliente" como="select" required value={form.clienteId} disabled={Boolean(cotizacion?.cliente_id)}
            error={clientes.error ? friendlyError(clientes.error) : ''}
            onChange={(e) => setForm((actual) => ({ ...actual, clienteId: e.target.value, listaId: '', direccion: null }))}>
            <option value="">Elegí un cliente</option>
            {(clientes.data ?? []).filter((c) => c.active).map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.tax_id ? ` · ${c.tax_id}` : ''}</option>
            ))}
          </Campo>

          {precios.error && <p role="alert" className="dx-error">{friendlyError(precios.error)}</p>}
          <ProductosPresupuesto
            lines={lines} productos={activos} byId={porId} priceById={precioDe} pricesReady={precios.isSuccess && !precios.isFetching}
            baseOf={baseOf} policy={topes} canDiscount={!respeta}
            onAdd={(item) => setLines((actual) => [...actual,
              { key: item.id, itemId: item.id, quantity: '1', discount: '', discountReason: '' }])}
            onChange={cambiarLinea} precioFijo={precioFijo}
            onSuelto={can('ventas_productos_sueltos', 'ver') ? (linea) => setLines((actual) => [...actual, linea]) : undefined}
            onRemove={(key) => setLines((actual) => actual.filter((l) => l.key !== key))}
          />

          <div className="dx-pares">
            <Campo etiqueta="Entrega prometida (opcional)" type="date" min={hoy()} value={form.entrega}
              onChange={(e) => poner('entrega', e.target.value)} />
            <Campo etiqueta="Dirección de entrega" maxLength={300} list="pedido-direcciones"
              value={form.direccion ?? cliente?.address ?? ''} onChange={(e) => poner('direccion', e.target.value)} />
            {opciones?.usa_marca && (
              <Campo etiqueta="Esta venta" como="select" value={form.marca} onChange={(e) => poner('marca', e.target.value)}>
                <option value="con_factura">Por facturar</option>
                <option value="presupuesto">Presupuesto (sin factura)</option>
              </Campo>
            )}
          </div>
          <datalist id="pedido-direcciones">{direcciones.map((d) => <option key={d} value={d} />)}</datalist>

          <details>
            <summary>Lista, condiciones de pago y observaciones</summary>
            <div className="dx-bloque">
              <div className="dx-pares">
                <Campo etiqueta="Lista de precios" como="select" value={form.listaId} onChange={(e) => poner('listaId', e.target.value)}>
                  <option value="">La que corresponde al cliente</option>
                  {(listas.data ?? []).map((l) => (
                    <option key={l.lista_id} value={l.lista_id}>{l.nombre}{l.permitida ? '' : ' (puede pedir autorización)'}</option>
                  ))}
                </Campo>
                {can('ventas_de_todos', 'ver') && (
                  <Campo etiqueta="Vendedor" como="select" value={form.vendedorId} onChange={(e) => poner('vendedorId', e.target.value)}>
                    <option value="">El del cliente, o vos</option>
                    {(vendedores.data ?? []).map((v) => <option key={v.usuario_id} value={v.usuario_id}>{v.nombre}</option>)}
                  </Campo>
                )}
                <Campo etiqueta="Plazo de pago (días)" type="number" min={0} max={730} step={1} value={form.plazo}
                  placeholder={String(cliente?.plazo_dias ?? opciones?.plazo_dias ?? 0)} onChange={(e) => poner('plazo', e.target.value)} />
                <Campo etiqueta="Anticipo (%)" type="number" min={0} max={100} step="0.01" value={form.anticipo}
                  placeholder={String(Number(cliente?.anticipo ?? opciones?.anticipo_porcentaje ?? 0))}
                  onChange={(e) => poner('anticipo', e.target.value)} />
              </div>
              <Campo etiqueta="Observaciones" como="textarea" rows={2} maxLength={1000} value={form.nota}
                onChange={(e) => poner('nota', e.target.value)} />
            </div>
          </details>

          <RevisionPedido revision={vigente} cargando={Boolean(clave) && !vigente && !revision.error}
            error={clave === claveQuieta ? revision.error : null} opciones={opciones}
            cotizadas={vencida ? cotizadas : null} />
          {error && <p role="alert" className="dx-error">{error}</p>}
        </form>
      )}
    </Dialogo>
  );
}
