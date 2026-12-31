import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { PackagePlus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Restringida from '../../../compartido/componentes/Restringida';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import DialogoComprobante from '../../facturacion/compartido/DialogoComprobante';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { listProductionBalances, listProductionWarehouses } from '../../produccion/compartido/production';
import { getSalesOptions } from '../clientes/clientes';
import { aCentavos, pesos } from '../cobranzas/calculoCobranza';
import { listPaymentSuppliers } from '../cobranzas/cobranzas';
import { cuentasPara, medioCompleto, medioParaGuardar, pideCuenta } from '../cobranzas/MedioPago';
import ProductoSinCargar from '../compartido/ProductoSinCargar';
import { refrescarVentas } from '../compartido/refrescarVentas';
import { getDiscountPolicy, getSalePrices, listCustomers, listSaleProducts } from '../compartido/sales';
import { discountOf, finalPrice, lineTotal, taxTotal, toCents } from '../registrar-venta/calculoVenta';
import BuscadorProducto from './BuscadorProducto';
import { CANTIDAD, depositoDe, porCodigo, repartirCobro } from './calculoMostrador';
import { venderEnMostrador } from './mostrador';
import PanelCobro, { medioAutomatico } from './PanelCobro';
import RenglonMostrador from './RenglonMostrador';
import VentaHecha from './VentaHecha';

const TOPE = 200;
const DE_A = 25;
const VACIO = { clienteId: '', nombre: '', documentoTipo: 'dni', documento: '' };

/* Al cambiar de empresa empieza de cero. */
export default function MostradorPage() {
  const { activeCompanyId, can } = useAuth();
  if (!can('ventas_pedidos', 'crear')) return <Restringida />;
  return <Mostrador key={activeCompanyId} />;
}

/*
 * Vender y cobrar en una sola pantalla: productos a la izquierda, cobro a la derecha. Los precios, el stock y
 * el total los vuelve a controlar el servidor, que registra la venta y el cobro juntos o no registra nada.
 */
function Mostrador() {
  const { activeCompanyId, activeCompany, user, can, planIncluye } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const scope = [user?.id, activeCompanyId];
  const enabled = Boolean(activeCompanyId);
  const conStock = planIncluye('stock');
  const puedeCobrar = can('ventas_cobranzas', 'crear') && can('ventas_cobranzas', 'ver');
  // Quien maneja Caja y bancos elige la cuenta; quien solo cobra, no: administración la asigna después.
  const eligeCuenta = planIncluye('finanzas') && can('finanzas', 'crear') && can('finanzas', 'ver');
  const puedeSuelto = can('ventas_productos_sueltos', 'ver');

  const [lineas, setLineas] = useState([]);
  const [visibles, setVisibles] = useState(DE_A);
  const [form, setForm] = useState({ ...VACIO, marca: 'con_factura' });
  const [medios, setMedios] = useState(() => (puedeCobrar ? [medioAutomatico()] : []));
  const [preferido, setPreferido] = useState('');
  const [ultimaCuenta, setUltimaCuenta] = useState({});
  const [suelto, setSuelto] = useState(null);
  const [vaciando, setVaciando] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [hecha, setHecha] = useState(null);
  const [facturando, setFacturando] = useState(null);
  // Se cortó la conexión al cobrar: no se sabe si quedó hecha, y solo se puede reintentar lo mismo.
  const [duda, setDuda] = useState(null);
  const buscador = useRef(null);
  const enviando = useRef(false);
  const solicitud = useRef({ texto: '', id: '' });
  const irAlBuscador = () => buscador.current?.focus();

  const productos = useQuery({ queryKey: ['sales-products', ...scope], queryFn: () => listSaleProducts(activeCompanyId), enabled });
  const clientes = useQuery({ queryKey: ['sales-customers', ...scope], queryFn: () => listCustomers(activeCompanyId), enabled });
  const depositosQuery = useQuery({
    queryKey: ['sale-warehouses', ...scope], queryFn: () => listProductionWarehouses(activeCompanyId), enabled: enabled && conStock,
  });
  const cuentasQuery = useQuery({
    queryKey: ['treasury-balances', ...scope], queryFn: () => getTreasuryBalances(activeCompanyId), enabled: enabled && puedeCobrar && eligeCuenta,
  });
  const proveedores = useQuery({
    queryKey: ['proveedores-cobro', ...scope], queryFn: () => listPaymentSuppliers(activeCompanyId),
    enabled: enabled && medios.some((m) => m.medio === 'pago_a_tercero') && can('compras_proveedores', 'ver'),
  });
  const opciones = useQuery({ queryKey: ['sales-options', ...scope], queryFn: () => getSalesOptions(activeCompanyId), enabled });
  const politicaQuery = useQuery({
    queryKey: ['sale-discount-policy', ...scope], queryFn: () => getDiscountPolicy(activeCompanyId), enabled, retry: false, staleTime: 60_000,
  });
  const politica = politicaQuery.data ?? { max_discount_percent: 0, can_exceed: false };
  const ids = lineas.map((l) => l.itemId).filter(Boolean).sort();
  const precios = useQuery({
    queryKey: ['sale-prices', ...scope, form.clienteId, ids.join(',')],
    queryFn: () => getSalePrices(activeCompanyId, form.clienteId || null, ids),
    enabled: enabled && ids.length > 0, retry: false, placeholderData: (previos) => previos,
  });
  const saldosQuery = useQuery({
    queryKey: ['sale-balances', activeCompanyId, ids.join(',')],
    queryFn: () => listProductionBalances(activeCompanyId, ids),
    enabled: enabled && conStock && ids.length > 0, placeholderData: (previos) => previos,
  });

  const activos = (productos.data ?? []).filter((p) => p.active);
  const porId = new Map(activos.map((p) => [p.id, p]));
  const precioDe = new Map((precios.data ?? []).map((p) => [p.item_id, p]));
  const saldos = saldosQuery.data ?? [];
  const depositos = depositosQuery.data ?? [];
  const cuentas = (cuentasQuery.data ?? []).filter((c) => c.active);
  const usaMarca = Boolean(opciones.data?.usa_marca);
  // Con Facturación manda la marca: el Presupuesto va sin IVA.
  const sumaIva = usaMarca
    ? form.marca === 'con_factura' && opciones.data.iva_con_factura !== false
    : Boolean(opciones.data?.iva_sin_marca);

  const buscandoDatos = ids.length > 0 && (precios.isFetching || (conStock && saldosQuery.isFetching));
  const cuentasDe = lineas.map((linea) => {
    const cantidadOk = CANTIDAD.test(linea.quantity) && Number(linea.quantity) > 0;
    const cant = cantidadOk ? linea.quantity : 0;
    if (linea.suelto) {
      const unitario = Number(linea.suelto.precio);
      return { unitario, total: lineTotal(cant, unitario), alicuota: linea.suelto.impuesto_porcentaje, error: cantidadOk ? '' : 'Revisá la cantidad.' };
    }
    const item = porId.get(linea.itemId);
    const precio = precioDe.get(linea.itemId);
    const unitario = finalPrice(precio?.net_price ?? null, linea);
    const deposito = conStock ? depositoDe(linea, item, saldos, depositos, preferido) : '';
    const hay = item?.track_lots
      ? (linea.lotDeposito === deposito ? linea.lotAvailable : null)
      : Number(saldos.find((s) => s.item_id === linea.itemId && s.warehouse_id === deposito)?.quantity ?? 0);
    const descuento = discountOf(linea);
    let error = '';
    if (!cantidadOk) error = 'Revisá la cantidad.';
    else if (!precio && precios.isFetching) error = '';
    else if (unitario == null) error = 'No tiene precio de venta.';
    else if (descuento >= 100 || (descuento > Number(politica.max_discount_percent) && !politica.can_exceed)) {
      error = `El descuento máximo es ${politica.max_discount_percent} %.`;
    } else if (descuento > Number(politica.max_discount_percent) && linea.discountReason.trim().length < 3) error = 'Escribí el motivo del descuento.';
    else if (conStock && !deposito) error = 'No hay depósitos activos.';
    else if (conStock && !saldosQuery.isFetching && hay != null) {
      if (item?.track_lots && !linea.lotCode) error = 'No hay lotes con stock en ese depósito.';
      else if (!item?.infinite_stock && hay < Number(linea.quantity)) error = item?.track_lots ? 'Ese lote no alcanza. Elegí otro o vendé el resto en otra venta.' : 'No alcanza el stock.';
    }
    return { unitario, total: lineTotal(cant, unitario), alicuota: precio?.tax_percent, deposito, hay, error, falta: unitario == null || (item?.track_lots && conStock && hay == null) };
  });

  const neto = cuentasDe.reduce((suma, c) => suma + Number(toCents(c.total)), 0) / 100;
  const iva = sumaIva ? taxTotal(cuentasDe.map((c) => ({ importe: c.total, alicuota: c.alicuota }))) : 0;
  const total = aCentavos(neto) + aCentavos(iva);
  // Cada medio propone la última cuenta usada o la única que hay.
  const conCuenta = (puedeCobrar ? medios : []).map((m) => {
    if (m.cuentaId || !pideCuenta(m, eligeCuenta)) return m;
    const posibles = cuentasPara(m, cuentas);
    const propuesta = posibles.find((c) => c.account_id === ultimaCuenta[m.medio]) ?? (posibles.length === 1 ? posibles[0] : null);
    return propuesta ? { ...m, cuentaId: propuesta.account_id } : m;
  });
  const cobro = repartirCobro(conCuenta, total);
  const conError = cuentasDe.filter((c) => c.error).length;
  const sinFicha = !form.clienteId;

  let aviso = '';
  if (duda) aviso = 'Se cortó la conexión y no sabemos si la venta quedó hecha. Tocá «Reintentar»: si ya estaba, no se repite.';
  else if (!lineas.length) aviso = 'Agregá un producto para empezar.';
  else if (conError) aviso = `Hay ${contar(conError, 'producto', 'productos')} para revisar.`;
  else if (sinFicha && !puedeCobrar) aviso = 'Tu rol no cobra: elegí un cliente y la venta queda por cobrar.';
  else if (form.nombre.trim().length === 1) aviso = 'El nombre va de 2 letras en adelante.';
  else if (cobro.exceso > 0) aviso = `Sobran ${dinero(pesos(cobro.exceso))}. Solo se da vuelto de lo pagado en efectivo.`;
  else if (sinFicha && cobro.falta > 0) aviso = `Faltan ${dinero(pesos(cobro.falta))}. Sin ficha se cobra todo en el momento.`;
  else if (!cobro.netos.every((m) => medioCompleto(m, eligeCuenta)) || conCuenta.some((m) => !m.auto && !m.importe)) aviso = 'Completá los datos del pago.';
  const listo = !ocupado && (Boolean(duda) || (!aviso && total > 0 && !buscandoDatos && !opciones.isPending && !opciones.error
    && !cuentasDe.some((c) => c.falta)));

  const cambiar = (key, cambios) => setLineas((actuales) => actuales.map((l) => (l.key === key ? { ...l, ...cambios } : l)));
  const poner = (clave, valor) => {
    setForm((actual) => ({ ...actual, [clave]: valor }));
    // Sin ficha siempre se cobra en el momento.
    if (clave === 'clienteId' && !valor && puedeCobrar && !medios.length) setMedios([medioAutomatico()]);
  };

  function agregar(producto) {
    const ya = lineas.find((l) => l.itemId === producto.id);
    if (!ya && lineas.length >= TOPE) {
      notifyError(new Error(`Una venta admite hasta ${TOPE} renglones.`));
      return;
    }
    const cantidadNueva = ya ? String(Math.round(((Number(ya.quantity) || 0) + 1) * 1e6) / 1e6) : '1';
    // Lo último que se agregó o sumó queda arriba, a la vista.
    setLineas((actuales) => (ya
      ? [{ ...ya, quantity: cantidadNueva }, ...actuales.filter((l) => l.key !== ya.key)]
      : [{ key: crypto.randomUUID(), itemId: producto.id, quantity: '1', warehouseId: '', lotCode: '', lotDeposito: '', lotAvailable: 0, discount: '', discountReason: '' }, ...actuales]));
    setAnuncio(`${producto.name}: ${cantidadNueva}`);
  }

  function limpiar() {
    setLineas([]);
    setVisibles(DE_A);
    setForm((actual) => ({ ...VACIO, marca: actual.marca }));
    setMedios(puedeCobrar ? [medioAutomatico()] : []);
    setSuelto(null);
    setDuda(null);
    solicitud.current = { texto: '', id: '' };
  }

  function preparar() {
    const datos = {
      ...(sinFicha
        ? { contacto: { nombre: form.nombre.trim(), ...(form.documento.trim() ? { documento_tipo: form.documentoTipo, documento: form.documento.trim() } : {}) } }
        : { cliente_id: form.clienteId }),
      ...(usaMarca ? { marca: form.marca } : {}),
      lineas: lineas.map((l, i) => (l.suelto ? { quantity: l.quantity, suelto: l.suelto } : {
        item_id: l.itemId,
        warehouse_id: cuentasDe[i].deposito || null,
        quantity: l.quantity,
        lot_code: porId.get(l.itemId)?.track_lots && conStock ? l.lotCode : null,
        expected_unit_price: cuentasDe[i].unitario,
        ...(discountOf(l) > 0 ? { discount_percent: discountOf(l), discount_reason: l.discountReason.trim() || null } : {}),
      })),
      total_esperado: pesos(total),
      medios: cobro.netos.map((m) => medioParaGuardar(m, eligeCuenta)),
    };
    const cliente = clientes.data?.find((c) => c.id === form.clienteId);
    return {
      datos,
      usadas: Object.fromEntries(cobro.netos.filter((m) => m.cuentaId).map((m) => [m.medio, m.cuentaId])),
      ticket: {
        empresa: activeCompany?.name,
        cliente: cliente?.name ?? (form.nombre.trim() || 'Consumidor final'),
        documento: cliente?.tax_id ?? form.documento.trim(),
        lineas: lineas.map((l, i) => ({
          nombre: l.suelto?.descripcion ?? porId.get(l.itemId)?.name, unidad: l.suelto?.unidad ?? porId.get(l.itemId)?.units?.symbol,
          cantidad: l.quantity, precio: cuentasDe[i].unitario, total: cuentasDe[i].total,
        })),
        iva,
        medios: cobro.vistos.filter((m) => Number(m.importe) > 0).map((m) => ({ medio: m.medio, importe: m.importe })),
        vuelto: pesos(cobro.vuelto), falta: pesos(cobro.falta),
      },
    };
  }

  async function cobrar() {
    // El doble clic llega antes de que la pantalla se entere de que está ocupada.
    if (!listo || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    const venta = duda ?? preparar();
    const texto = JSON.stringify(venta.datos);
    if (solicitud.current.texto !== texto) solicitud.current = { texto, id: crypto.randomUUID() };
    try {
      const r = await venderEnMostrador(activeCompanyId, venta.datos, solicitud.current.id);
      setUltimaCuenta((actual) => ({ ...actual, ...venta.usadas }));
      setHecha({
        id: r.venta_id, numero: r.numero, total: r.total, reciboNumero: r.recibo_numero, vuelto: venta.ticket.vuelto, falta: venta.ticket.falta,
        facturable: usaMarca && venta.datos.marca === 'con_factura', origen: { venta_id: r.venta_id },
        ticket: { ...venta.ticket, numero: r.numero, total: r.total, fecha: new Date().toISOString() },
      });
      limpiar();
      refrescarVentas(client);
    } catch (error) {
      // Con código, contestó la base: no quedó nada. Sin código, se perdió la respuesta y puede haber quedado hecha.
      if (error?.code) {
        setDuda(null);
        notifyError(error);
        precios.refetch();
        if (conStock) client.invalidateQueries({ queryKey: ['sale-balances', activeCompanyId] });
        client.invalidateQueries({ queryKey: ['sale-lots', activeCompanyId] });
      } else setDuda(venta);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  // F2 vuelve al buscador y F8 va al importe, desde cualquier parte de la pantalla.
  useEffect(() => {
    const atajo = (evento) => {
      if (document.querySelector('dialog[open]')) return;
      if (evento.key === 'F2') { evento.preventDefault(); irAlBuscador(); }
      if (evento.key === 'F8') { evento.preventDefault(); document.querySelector('#mostrador-cobro .vta-grupo input')?.focus(); }
    };
    window.addEventListener('keydown', atajo);
    return () => window.removeEventListener('keydown', atajo);
  }, []);

  // Con algo cargado, cerrar o recargar la página pide confirmación.
  const hayAlgo = lineas.length > 0;
  useEffect(() => {
    if (!hayAlgo) return undefined;
    const avisar = (evento) => evento.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [hayAlgo]);

  const fallo = productos.error ?? opciones.error ?? depositosQuery.error ?? cuentasQuery.error;
  const bloqueado = ocupado || Boolean(duda);

  return (
    <Contenido>
      {fallo && (
        <AvisoError titulo="No se pudo preparar la venta" texto={friendlyError(fallo)}
          onReintentar={() => [productos, opciones, depositosQuery, cuentasQuery].forEach((q) => q.error && q.refetch())} />
      )}
      {productos.isPending ? <Esqueleto /> : (
        <div className="vta-mostrador">
          <section className="dx-tarjeta" aria-label="Productos de la venta">
            <fieldset className="vta-sin-marco dx-bloque" disabled={bloqueado}>
              <BuscadorProducto ref={buscador} productos={activos} disabled={bloqueado} onElegir={agregar}
                onSinCargar={puedeSuelto ? (texto) => setSuelto({ nombre: porCodigo(activos, texto) ? '' : texto }) : undefined} />
              {suelto ? (
                <ProductoSinCargar key={suelto.nombre} nombre={suelto.nombre} onCerrar={() => { setSuelto(null); irAlBuscador(); }}
                  onAgregar={(nuevo) => {
                    if (lineas.length >= TOPE) { notifyError(new Error(`Una venta admite hasta ${TOPE} renglones.`)); return; }
                    setLineas((actuales) => [{ key: crypto.randomUUID(), ...nuevo }, ...actuales]);
                    setAnuncio(`${nuevo.suelto.descripcion}: ${nuevo.quantity}`);
                    setSuelto(null);
                    irAlBuscador();
                  }} />
              ) : (
                <div className="dx-grupo">
                  {puedeSuelto && (
                    <Boton onClick={() => setSuelto({ nombre: '' })}><PackagePlus size={16} aria-hidden="true" /> Producto sin cargar</Boton>
                  )}
                  {hayAlgo && (
                    <Boton variante="texto" onBlur={() => setVaciando(false)} onClick={() => {
                      // El primer clic pregunta y el segundo vacía.
                      if (!vaciando) { setVaciando(true); return; }
                      setVaciando(false);
                      limpiar();
                      irAlBuscador();
                    }}>
                      {vaciando ? '¿Seguro? Vaciar todo' : 'Vaciar la venta'}
                    </Boton>
                  )}
                  <span className="dx-nota vta-teclas">F2 buscar · F8 cobrar</span>
                </div>
              )}
              <p className="dx-solo-lector" role="status">{anuncio}</p>
              {precios.error && <p role="alert" className="dx-error">{friendlyError(precios.error)}</p>}
              {!hayAlgo && <Vacio titulo="Todavía no hay productos" texto="Leé el código de barras o escribí el nombre y tocá Enter." />}
              {hayAlgo && (
                <>
                  <h2 className="vta-subtitulo">{contar(lineas.length, 'producto', 'productos')}</h2>
                  <ul className="dx-renglones holgados">
                    {lineas.map((l, i) => ({ l, c: cuentasDe[i], i }))
                      // Lo que hay que revisar se ve siempre, aunque la lista sea larga.
                      .filter(({ c, i }) => i < visibles || c.error || c.falta)
                      .map(({ l, c }) => (
                        <RenglonMostrador key={l.key} linea={l} item={porId.get(l.itemId)} cuenta={c} deposito={c.deposito ?? ''}
                          depositos={depositos} conStock={conStock} politica={politica} companyId={activeCompanyId} onListo={irAlBuscador}
                          onCambiar={(cambios, recordar) => { cambiar(l.key, cambios); if (recordar) setPreferido(cambios.warehouseId); }}
                          onQuitar={() => { setLineas((actuales) => actuales.filter((x) => x.key !== l.key)); irAlBuscador(); }} />
                      ))}
                  </ul>
                  {lineas.length > visibles && (
                    <Boton onClick={() => setVisibles(visibles + 50)}>Mostrar más ({lineas.length - visibles})</Boton>
                  )}
                </>
              )}
            </fieldset>
          </section>
          <PanelCobro
            form={form} poner={poner} clientes={(clientes.data ?? []).filter((c) => c.active)} usaMarca={usaMarca} sumaIva={sumaIva}
            neto={neto} iva={iva} total={total} cobro={cobro} medios={conCuenta} onMedios={setMedios} puedeCobrar={puedeCobrar}
            cuentas={cuentas} proveedores={proveedores.data ?? []} eligeCuenta={eligeCuenta} aviso={aviso} listo={listo}
            ocupado={ocupado} enDuda={Boolean(duda)} onCobrar={cobrar}
          />
          {hayAlgo && (
            <div className="vta-barra">
              <span>Total <strong>{dinero(pesos(total))}</strong></span>
              <Boton variante="principal" onClick={() => document.getElementById('mostrador-cobro')?.scrollIntoView({ block: 'start' })}>
                Ir a cobrar
              </Boton>
            </div>
          )}
        </div>
      )}
      {hecha && !facturando && (
        <VentaHecha venta={hecha} puedeFacturar={hecha.facturable && can('facturacion', 'crear')} onFacturar={() => setFacturando(hecha)}
          onCerrar={() => { setHecha(null); setTimeout(irAlBuscador); }} />
      )}
      {facturando && (
        <DialogoComprobante clase="factura" origen={facturando.origen} titulo={`Facturar la venta Nº ${facturando.numero}`}
          onCerrar={() => { setFacturando(null); setHecha(null); setTimeout(irAlBuscador); }}
          onHecho={(id) => navigate(`/facturacion/comprobantes?id=${id}`)} />
      )}
    </Contenido>
  );
}
