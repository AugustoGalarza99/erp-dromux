import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FilePlus, FileMinus, Share2, Trash2 } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { cantidad, dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import DialogoComprobante from '../compartido/DialogoComprobante';
import { CONDICION_IVA, DOCUMENTOS, ESTADOS_COMPROBANTE } from '../compartido/estados';
import { descartarComprobante, enviarAArca, getComprobante, reintentarCuenta } from '../compartido/facturacion';

const columnas = (letra) => [
  { clave: 'descripcion', titulo: 'Detalle', render: (l) => (
    <span>
      {l.descripcion}
      {Number(l.acreditado) > 0 && <span className="dx-sub">Acreditado: {cantidad(l.acreditado, { unidad: l.unidad_simbolo })}</span>}
    </span>
  ) },
  { clave: 'cantidad', titulo: 'Cantidad', numero: true,
    render: (l) => cantidad(l.cantidad, { unidad: l.unidad_simbolo }) },
  { clave: 'precio_unitario', titulo: 'Precio c/u', numero: true, render: (l) => dinero(l.precio_unitario) },
  ...(letra === 'C' ? [] : [{ clave: 'impuesto_porcentaje', titulo: 'IVA', numero: true, render: (l) => `${Number(l.impuesto_porcentaje)} %` }]),
  { clave: 'importe', titulo: letra === 'C' ? 'Importe' : 'Sin IVA', numero: true, render: (l) => dinero(l.importe) },
];

export default function DetalleComprobante({ comprobanteId, onAbrir }) {
  const { activeCompanyId, activeCompany, user, can } = useAuth();
  const client = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  const [nota, setNota] = useState('');
  const [descartando, setDescartando] = useState(false);
  const consultado = useRef(false);

  const detalle = useQuery({
    queryKey: ['comprobante', user?.id, activeCompanyId, comprobanteId],
    queryFn: () => getComprobante(activeCompanyId, comprobanteId),
    retry: false,
  });
  const c = detalle.data;
  const accion = c?.clase === 'factura' ? 'crear' : 'gestionar';
  const puedeEmitir = c && can('facturacion', accion);

  async function hacer(accion) {
    if (ocupado) return;
    setOcupado(true);
    setAviso('');
    try {
      await accion();
    } catch (error) {
      setAviso(friendlyError(error));
    } finally {
      setOcupado(false);
      await client.invalidateQueries();
    }
  }

  const enviar = () => hacer(async () => {
    const respuesta = await enviarAArca(activeCompanyId, comprobanteId);
    if (respuesta.estado === 'autorizado') notifySuccess('ARCA autorizó el comprobante');
    else setAviso(respuesta.mensaje);
  });

  // Lo que quedó esperando se consulta solo al abrirlo.
  useEffect(() => {
    if (c?.estado !== 'enviado' || consultado.current || !puedeEmitir) return;
    consultado.current = true;
    enviar();
  }, [c?.estado, puedeEmitir]);

  if (detalle.isPending) return <Esqueleto />;
  if (detalle.error) {
    return <AvisoError titulo="No se pudo cargar el comprobante" texto={friendlyError(detalle.error)} onReintentar={() => detalle.refetch()} />;
  }

  const estado = ESTADOS_COMPROBANTE[c.estado];
  const autorizado = c.estado === 'autorizado';
  const prueba = c.entorno === 'prueba';

  async function armarPdf() {
    const { armarComprobantePdf, nombreArchivo } = await import('./comprobantePdf');
    const pdf = armarComprobantePdf(c, await logoDocumentos(activeCompanyId));
    return { pdf, nombre: nombreArchivo(c) };
  }

  async function descargar() {
    try {
      const { pdf, nombre } = await armarPdf();
      pdf.save(nombre);
    } catch (error) {
      notifyError(error);
    }
  }

  async function compartir() {
    try {
      const { pdf, nombre } = await armarPdf();
      const archivo = new File([pdf.output('blob')], nombre, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [archivo] })) {
        await navigator.share({ files: [archivo], title: `${c.nombre} ${c.numero_completo}`, text: activeCompany?.name });
      } else {
        pdf.save(nombre);
        notifySuccess('Se descargó el PDF', 'Adjuntalo en el correo o el mensaje para tu cliente.');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') notifyError(error);
    }
  }

  let sigue;
  if (c.estado === 'pendiente') {
    sigue = { titulo: 'Todavía no es una factura', texto: c.respuesta?.mensaje ?? 'Falta mandarla a ARCA.' };
  } else if (c.estado === 'enviado') {
    sigue = { titulo: 'Esperando a ARCA', texto: 'No hagas otro comprobante: consultá este. No se emite dos veces.' };
  } else if (c.estado === 'rechazado') {
    sigue = { titulo: 'ARCA la rechazó', texto: c.respuesta?.mensaje ?? 'Corregí el dato y hacelo de nuevo desde «Por facturar».' };
  } else if (c.estado === 'descartado') {
    sigue = { titulo: 'Descartado', texto: 'Nunca se envió a ARCA.' };
  } else {
    sigue = { titulo: 'Autorizado por ARCA', texto: `CAE ${c.cae}, vence el ${fecha(c.cae_vence)}.` };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>{c.nombre} {c.numero_completo ?? ''}</h2>
          <p>{c.receptor.nombre}</p>
        </div>
        <div className="dx-grupo">
          {prueba && <Insignia estado="atencion">Prueba</Insignia>}
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[[
            autorizado && { nombre: 'Enviar al cliente', icono: <Share2 size={16} />, onClick: compartir },
            autorizado && c.clase !== 'nota_credito' && can('facturacion', 'gestionar')
              && { nombre: 'Nota de crédito', icono: <FileMinus size={16} />, onClick: () => setNota('nota_credito') },
            autorizado && c.clase === 'factura' && can('facturacion', 'gestionar')
              && { nombre: 'Nota de débito', icono: <FilePlus size={16} />, onClick: () => setNota('nota_debito') },
          ], [
            c.estado === 'pendiente' && puedeEmitir
              && { nombre: 'Descartar', icono: <Trash2 size={16} />, destructiva: true, onClick: () => setDescartando(true) },
          ]]} />
        </div>
      </header>

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {autorizado && <Boton variante="principal" onClick={descargar}>Descargar PDF</Boton>}
        {(c.estado === 'pendiente' || c.estado === 'enviado') && puedeEmitir && (
          <Boton variante="principal" cargando={ocupado} onClick={enviar}>
            {c.estado === 'enviado' ? 'Consultar a ARCA' : 'Enviar a ARCA'}
          </Boton>
        )}
      </LoQueSigue>

      {aviso && <p className="fac-atencion" role="alert">{aviso}</p>}
      {c.aviso_cuenta && (
        <div className="fac-error" role="alert">
          La factura está autorizada, pero no se pudo actualizar la cuenta del cliente: {c.aviso_cuenta}
          {can('facturacion', 'gestionar') && (
            <div className="dx-grupo">
              <Boton cargando={ocupado} onClick={() => hacer(async () => {
                const sigueMal = await reintentarCuenta(activeCompanyId, comprobanteId);
                if (sigueMal) setAviso(sigueMal);
              })}>
                Reintentar
              </Boton>
            </div>
          )}
        </div>
      )}

      <div className="vta-datos">
        <Datos datos={[
          { nombre: 'Total', valor: dinero(c.total) },
          ...(c.letra === 'C' ? [] : [{ nombre: 'IVA', valor: dinero(c.total_impuesto) }]),
          { nombre: 'Fecha', valor: fecha(c.fecha) },
        ]} />
      </div>
      <p className="dx-nota">
        {CONDICION_IVA[c.receptor.condicion_iva] ?? c.receptor.condicion_iva}
        {DOCUMENTOS[c.receptor.documento_codigo] ? ` · ${DOCUMENTOS[c.receptor.documento_codigo]} ${c.receptor.documento}` : ''}
        {c.motivo ? ` · ${c.motivo}` : ''}
        {c.autor_nombre ? ` · lo hizo ${c.autor_nombre}` : ''}
      </p>
      <p className="dx-nota">
        {c.pedido_id && can('ventas_pedidos', 'ver') && <Link to={`/sales/pedidos?vista=pedidos&id=${c.pedido_id}`}>Ver el pedido</Link>}
        {c.venta_id && can('ventas_pedidos', 'ver') && <Link to={`/sales/orders?id=${c.venta_id}`}>Ver la venta</Link>}
      </p>
      {c.asociado && (
        <p className="dx-nota">
          Corrige la <Boton variante="texto" onClick={() => onAbrir(c.asociado.id)}>{c.asociado.nombre} {c.asociado.numero}</Boton>
        </p>
      )}

      <section className="dx-bloque">
        <h3>Detalle</h3>
        <Tabla columnas={columnas(c.letra)} filas={c.lineas ?? []} clave="linea" porPagina={25} />
      </section>

      {c.notas.length > 0 && (
        <section className="dx-bloque">
          <h3>Notas sobre este comprobante</h3>
          <ul className="dx-renglones">
            {c.notas.map((n) => (
              <li key={n.id} className="dx-renglon">
                <div>
                  <Boton variante="texto" onClick={() => onAbrir(n.id)}>{n.nombre} {n.numero ?? 'sin número'}</Boton>
                  <span className="dx-sub">{ESTADOS_COMPROBANTE[n.estado].nombre}</span>
                </div>
                <strong className="dx-cifra">{dinero(n.total)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nota && (
        <DialogoComprobante clase={nota} origen={{ comprobante_id: c.id }} porProductos={c.modo === 'cantidades'}
          titulo={`${nota === 'nota_credito' ? 'Nota de crédito' : 'Nota de débito'} de ${c.nombre} ${c.numero_completo}`}
          onCerrar={() => setNota('')} onHecho={(id) => { setNota(''); onAbrir(id); }} />
      )}
      <Dialogo abierto={descartando} titulo="Descartar el comprobante" ocupado={ocupado} onCerrar={() => setDescartando(false)}
        descripcion="Nunca se envió a ARCA. Queda anotado como descartado y la venta vuelve a figurar por facturar."
        pie={(
          <>
            <Boton onClick={() => setDescartando(false)} disabled={ocupado}>Volver</Boton>
            <Boton variante="destructivo" cargando={ocupado} onClick={() => hacer(async () => {
              await descartarComprobante(activeCompanyId, comprobanteId);
              setDescartando(false);
              notifySuccess('Comprobante descartado');
            })}>
              Descartar
            </Boton>
          </>
        )}
      />
    </div>
  );
}
