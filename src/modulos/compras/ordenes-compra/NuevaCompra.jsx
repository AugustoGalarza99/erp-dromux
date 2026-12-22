import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { LINE_LIMITS } from '../../../compartido/utilidades/limits';
import { contar } from '../../../compartido/utilidades/plural';
import ElegirProveedor from './ElegirProveedor';
import PurchaseLinesEditor from './PurchaseLinesEditor';

/* Alta de una orden: 1) proveedor y materiales; 2) revisar y crear. */
export default function NuevaCompra({ compra }) {
  const blocked = compra.busy || compra.choosingSupplier;

  return (
    <Dialogo
      ancho
      abierto={compra.open}
      titulo="Nueva orden de compra"
      pasos={['Proveedor y materiales', 'Revisar']}
      paso={compra.review ? 1 : 0}
      ocupado={blocked}
      onCerrar={compra.cerrar}
      pie={(
        <>
          <p className="cmp-total">Total estimado <strong>{dinero(compra.total)}</strong></p>
          {compra.review ? (
            <>
              <Boton disabled={compra.busy} onClick={compra.back}>Volver</Boton>
              <Boton variante="principal" cargando={compra.busy} onClick={compra.submit}>Crear orden</Boton>
            </>
          ) : (
            <>
              <Boton disabled={blocked} onClick={compra.cerrar}>Cerrar y conservar borrador</Boton>
              <Boton variante="principal" type="submit" form="nueva-compra" disabled={blocked || !compra.lines.length}>
                Revisar
              </Boton>
            </>
          )}
        </>
      )}
    >
      {compra.requestInfo && (
        <div className="cmp-aviso" role="status">
          <p>
            <strong>Viene del pedido interno Nº {compra.requestInfo.number}</strong> ({compra.requestInfo.requester}).
            Al crear la orden, el pedido se marca como ordenado.
            {compra.requestInfo.skipped.length > 0 && (
              <> No se incluyeron por no estar en el catálogo: {compra.requestInfo.skipped.join(', ')}.</>
            )}
          </p>
          {!compra.review && <Boton variante="texto" onClick={compra.discardRequest}>Descartar y empezar de cero</Boton>}
        </div>
      )}

      {/* El formulario sigue montado al revisar para no perder lo que se estaba cargando. */}
      <form id="nueva-compra" onSubmit={compra.goToReview} hidden={compra.review} className="cmp-oculta">
        <ElegirProveedor compra={compra} />
        <PurchaseLinesEditor
          companyId={compra.companyId}
          userId={compra.userId}
          supplierId={compra.supplierId}
          lines={compra.lines}
          limit={LINE_LIMITS.purchaseOrder}
          disabled={blocked}
          onChange={compra.setLines}
        />
        <label>
          Nota interna (opcional)
          <textarea maxLength={500} rows={2} value={compra.note} placeholder="Ej.: entrega en depósito central antes del viernes"
            onChange={(event) => compra.setNote(event.target.value)} />
        </label>
      </form>

      {compra.review && (
        <section className="cmp-bloque">
          <p>
            <strong>{compra.selectedSupplier?.name ?? 'Proveedor'}</strong> · {contar(compra.lines.length, 'material', 'materiales')}.
            Crear la orden no suma stock: la mercadería se ingresa al recibirla. La orden no se puede editar después.
          </p>
          <ul className="cmp-filas cmp-desplazable">
            {compra.lines.map((line) => (
              <li key={line.id} className="cmp-par">
                <span>{line.item?.name ?? 'Material'} · {cantidad(line.quantity, { unidad: line.item?.unit_symbol })}</span>
                <span>{dinero(Number(line.quantity) * Number(line.unit_price))}</span>
              </li>
            ))}
          </ul>
          {compra.note && <p className="dx-nota">Nota: {compra.note}</p>}
          {compra.error && <p className="cmp-error" role="alert">{compra.error}</p>}
        </section>
      )}
    </Dialogo>
  );
}
