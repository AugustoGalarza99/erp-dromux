import { useState } from "react";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { cantidad } from "../../../compartido/utilidades/formato";
import { returnProductionMaterial } from "../compartido/production";

const validQuantity = (value) =>
  /^\d+(?:\.\d{1,6})?$/.test(String(value)) && Number(value) > 0 && Number(value) < 1000000000000;

/* Devolución de una entrega: cargar y revisar. Vuelve al mismo depósito y lote. */
export default function DevolverMaterial({ orden, entrega, material, pendiente, companyId, pedir, onCerrar, onListo }) {
  const [valor, setValor] = useState("");
  const [nota, setNota] = useState("No utilizado en la fabricación");
  const [revisando, setRevisando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const supera = validQuantity(valor) && Number(valor) > pendiente;
  const listo = validQuantity(valor) && !supera && nota.trim().length >= 3;

  async function confirmar() {
    if (ocupado || !listo) return;
    setOcupado(true);
    try {
      const payload = { id: entrega.id, quantity: valor, note: nota };
      await returnProductionMaterial(
        companyId,
        orden.id,
        entrega.id,
        valor,
        nota,
        pedir(`return:${entrega.id}`, JSON.stringify(payload)),
      );
      pedir(`return:${entrega.id}`);
      await onListo();
      notifySuccess("Material devuelto", "Volvió al depósito y lote originales.");
      onCerrar();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      titulo="Devolver material"
      descripcion="El material vuelve al mismo depósito y lote del que salió."
      ocupado={ocupado}
      onCerrar={onCerrar}
    >
      {!revisando ? (
        <form onSubmit={(event) => { event.preventDefault(); if (listo) setRevisando(true); }}>
          <p><strong>{material}</strong> · se pueden devolver hasta {cantidad(pendiente.toFixed(6))}</p>
          <label>
            Cantidad a devolver
            <input required type="number" min="0.000001" step="0.000001" value={valor}
              onChange={(event) => setValor(event.target.value)} />
          </label>
          {supera && <p role="alert" className="orden-error">La devolución supera lo entregado.</p>}
          <label>
            Motivo
            <input required minLength={3} maxLength={300} value={nota} onChange={(event) => setNota(event.target.value)} />
          </label>
          <div className="dx-dialogo-pie">
            <Boton onClick={onCerrar}>Volver</Boton>
            <Boton type="submit" variante="principal" disabled={!listo}>Revisar</Boton>
          </div>
        </form>
      ) : (
        <>
          <p>
            Volverán <strong>{cantidad(valor)}</strong> de <strong>{material}</strong> al depósito y lote de
            origen.
          </p>
          <div className="dx-dialogo-pie">
            <Boton disabled={ocupado} onClick={() => setRevisando(false)}>Volver a editar</Boton>
            <Boton variante="principal" cargando={ocupado} onClick={confirmar}>Confirmar y sumar stock</Boton>
          </div>
        </>
      )}
    </Dialogo>
  );
}
