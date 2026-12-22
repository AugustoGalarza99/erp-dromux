import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { contar } from "../../../compartido/utilidades/plural";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import { listProductionItems, listProductionWarehouses } from "../compartido/production";
import { packagingTypes } from "../compartido/productionDocuments";
import { asignarEnvaseVacio, crearPresentaciones, envasar, presentacionesDe } from "./envasado";

const cantidad = (valor) => formatQuantity(Number(valor ?? 0).toFixed(6));
const redondear = (valor) => Number(Number(valor).toFixed(6));

/* Alta de presentaciones: una por cada envase elegido, con su envase vacío opcional. */
function NuevasPresentaciones({ empresa, granelId, unidad, existentes, onCreadas }) {
  const { user, can } = useAuth();
  const [elegidos, setElegidos] = useState({});
  const [ocupado, setOcupado] = useState(false);
  const tipos = useQuery({
    queryKey: ["packaging-types", user?.id, empresa, 0, "", "activos"],
    queryFn: () => packagingTypes(empresa, 0, "", { soloActivos: true }),
  });
  const items = useQuery({
    queryKey: ["production-items", user?.id, empresa],
    queryFn: () => listProductionItems(empresa),
  });
  const vacios = (items.data ?? []).filter((item) => ["insumo", "materia_prima"].includes(item.item_type));
  const libres = (tipos.data?.rows ?? []).filter(
    (tipo) => tipo.unit?.symbol === unidad && !existentes.some((p) => p.tipo_envase_id === tipo.id),
  );
  const marcados = libres.filter((tipo) => elegidos[tipo.id] !== undefined);

  if (!can("items", "crear") || !can("produccion_envasado", "editar")) {
    return <p className="envasado-ayuda">Pedí a un administrador que cree las presentaciones de este producto.</p>;
  }

  async function crear() {
    setOcupado(true);
    try {
      for (const tipo of marcados) {
        if (elegidos[tipo.id] !== (tipo.item_envase_id ?? "")) {
          await asignarEnvaseVacio(empresa, tipo.id, elegidos[tipo.id] || null);
        }
      }
      const creadas = await crearPresentaciones(empresa, granelId, marcados.map((tipo) => tipo.id));
      notifySuccess("Presentaciones creadas", contar(creadas, "producto nuevo", "productos nuevos"));
      setElegidos({});
      await onCreadas();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  // La fórmula de cada presentación usa el granel como componente: tiene que ser semielaborado.
  if (items.data?.find((item) => item.id === granelId)?.item_type === "producto_terminado") {
    return (
      <p className="envasado-ayuda">
        Para envasar, este producto tiene que ser «Semielaborado». Cambialo en su ficha (Stock › Materiales y productos).
      </p>
    );
  }

  if (tipos.isPending) return <p className="envasado-ayuda">Cargando envases…</p>;
  if (!libres.length) {
    return (
      <p className="envasado-ayuda">
        No quedan envases en {unidad} para sumar. Se definen en Producción › Envasado › Presentaciones.
      </p>
    );
  }

  return (
    <div className="envasado-nuevas">
      {libres.map((tipo) => (
        <div key={tipo.id} className="envasado-fila">
          <label className="envasado-check">
            <input
              type="checkbox"
              checked={elegidos[tipo.id] !== undefined}
              onChange={(event) => {
                const siguiente = { ...elegidos };
                if (event.target.checked) siguiente[tipo.id] = tipo.item_envase_id ?? "";
                else delete siguiente[tipo.id];
                setElegidos(siguiente);
              }}
            />
            <span>
              <strong>{tipo.name}</strong>
              <small>{cantidad(tipo.capacity)} {tipo.unit?.symbol} por envase</small>
            </span>
          </label>
          {elegidos[tipo.id] !== undefined && (
            <label>
              Envase vacío que se descuenta (opcional)
              <select value={elegidos[tipo.id]} onChange={(event) => setElegidos({ ...elegidos, [tipo.id]: event.target.value })}>
                <option value="">Ninguno</option>
                {vacios.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      ))}
      <button type="button" className="dx-boton principal" disabled={ocupado || !marcados.length} onClick={crear}>
        {ocupado ? "Creando…" : `Crear ${contar(marcados.length, "presentación", "presentaciones")}`}
      </button>
    </div>
  );
}

/*
 * Reparte un producto a granel en sus presentaciones. Sirve desde una orden terminada (`orden`)
 * o desde el stock suelto, y se puede hacer en varias veces.
 */
export default function EnvasarDialog({ granelId, orden = null, onClose, onListo }) {
  const { activeCompanyId: empresa, user, can } = useAuth();
  const cliente = useQueryClient();
  const [unidades, setUnidades] = useState({});
  const [merma, setMerma] = useState("0");
  const [origen, setOrigen] = useState(orden?.warehouse_id ?? "");
  const [destino, setDestino] = useState(orden?.warehouse_id ?? "");
  const [lote, setLote] = useState(orden?.output_lot ?? "");
  const [nota, setNota] = useState(orden ? `Envasado de la orden ${orden.number}` : "Envasado");
  const [paso, setPaso] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const solicitud = useRef(null);
  const precargado = useRef(false);

  const datos = useQuery({
    queryKey: ["presentaciones", user?.id, empresa, granelId],
    queryFn: () => presentacionesDe(empresa, granelId),
  });
  const depositos = useQuery({
    queryKey: ["production-warehouses", user?.id, empresa],
    queryFn: () => listProductionWarehouses(empresa),
  });
  const granel = datos.data?.granel;
  const presentaciones = datos.data?.presentaciones ?? [];
  const unidad = granel?.unidad ?? "";

  // Lo previsto en la orden se propone como punto de partida.
  useEffect(() => {
    if (!orden || precargado.current || !presentaciones.length) return;
    precargado.current = true;
    const previstos = orden.work_options?.packaging ?? [];
    setUnidades(Object.fromEntries(presentaciones.map((p) => {
      const previsto = previstos.find((entry) => entry.id === p.tipo_envase_id);
      return [p.id, String(previsto?.actual_count ?? previsto?.count ?? "")];
    })));
  }, [presentaciones.length]);

  useEffect(() => {
    if (!origen && depositos.data?.length) {
      setOrigen(depositos.data[0].id);
      setDestino(depositos.data[0].id);
    }
  }, [depositos.data]);

  const lineas = presentaciones
    .filter((p) => Number(unidades[p.id]) > 0)
    .map((p) => ({ presentacion_id: p.id, unidades: unidades[p.id], p }));
  const invalidas = Object.values(unidades).some((valor) => valor !== "" && !/^\d{1,9}$/.test(valor));
  const mermaValida = /^\d+(\.\d{1,6})?$/.test(merma);
  const envasado = redondear(lineas.reduce((suma, l) => suma + Number(l.unidades) * Number(l.p.contenido), 0));
  const disponible = Number(granel?.saldos?.[origen] ?? 0);
  const queda = redondear(disponible - envasado - (mermaValida ? Number(merma) : 0));
  const unidadesListas = lineas.length > 0 && !invalidas
    && redondear(disponible - envasado) >= 0;
  const listo = unidadesListas && mermaValida && queda >= 0 && origen && destino
    && nota.trim().length >= 3 && (!granel?.usa_lotes || lote.trim());
  const nombreDeposito = (id) => depositos.data?.find((d) => d.id === id)?.name ?? "Depósito";

  async function confirmar() {
    if (ocupado || !listo) return;
    setOcupado(true);
    setMensaje("");
    try {
      const envio = {
        granel: granelId,
        orden: orden?.id ?? null,
        origen,
        destino,
        lote: lote.trim() || null,
        lineas: lineas.map(({ presentacion_id, unidades: n }) => ({ presentacion_id, unidades: n })),
        merma,
        nota: nota.trim(),
      };
      const huella = JSON.stringify(envio);
      if (solicitud.current?.huella !== huella) solicitud.current = { huella, id: crypto.randomUUID() };
      await envasar(empresa, envio, solicitud.current.id);
      notifySuccess("Envasado registrado", `${cantidad(envasado)} ${unidad} repartidos en ${contar(lineas.length, "presentación", "presentaciones")}`);
      await cliente.invalidateQueries();
      await onListo?.();
      onClose();
    } catch (error) {
      setMensaje(notifyError(error));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      ancho
      titulo={`Envasar ${granel?.nombre ?? ""}`}
      pasos={["Unidades", "Merma y destino", "Revisar"]}
      paso={paso}
      ocupado={ocupado}
      onCerrar={onClose}
    >
      {datos.isPending && <p className="envasado-ayuda">Cargando…</p>}
      {datos.error && <p role="alert" className="orden-error">{friendlyError(datos.error)}</p>}

      {granel && paso === 0 && (
        <form className="envasado-form" onSubmit={(event) => { event.preventDefault(); if (unidadesListas) setPaso(1); }}>
          <div className="envasado-resumen" role="status">
            <span>A granel<strong>{cantidad(disponible)} {unidad}</strong></span>
            <span>A envasar<strong>{cantidad(envasado)} {unidad}</strong></span>
            <span className={queda < 0 ? "is-falta" : ""}>{queda < 0 ? "Falta" : "Queda"}<strong>{cantidad(Math.abs(queda))} {unidad}</strong></span>
          </div>

          {presentaciones.map((p) => (
            <div key={p.id} className="envasado-fila">
              <span>
                <strong>{p.envase}</strong>
                <small>{cantidad(p.contenido)} {unidad} · hay {cantidad(p.unidades)} un</small>
              </span>
              <label>
                Unidades
                <input inputMode="numeric" aria-label={`Unidades de ${p.envase}`} value={unidades[p.id] ?? ""}
                  onChange={(event) => setUnidades({ ...unidades, [p.id]: event.target.value.trim() })} />
              </label>
              <span className="envasado-equivale">
                {cantidad(Number(unidades[p.id] || 0) * Number(p.contenido) || 0)} {unidad}
              </span>
            </div>
          ))}
          {invalidas && <p role="alert" className="orden-error">Usá unidades enteras.</p>}

          <details open={!presentaciones.length}>
            <summary>{presentaciones.length ? "Agregar otra presentación" : "Crear las presentaciones de este producto"}</summary>
            <NuevasPresentaciones empresa={empresa} granelId={granelId} unidad={unidad}
              existentes={presentaciones} onCreadas={datos.refetch} />
          </details>

          <div className="dx-dialogo-pie">
            <Boton onClick={onClose}>Volver</Boton>
            <Boton type="submit" variante="principal" disabled={!unidadesListas}>Seguir</Boton>
          </div>
        </form>
      )}

      {granel && paso === 1 && (
        <form className="envasado-form" onSubmit={(event) => { event.preventDefault(); if (listo) setPaso(2); }}>
          <div className="envasado-resumen" role="status">
            <span>A granel<strong>{cantidad(disponible)} {unidad}</strong></span>
            <span>A envasar<strong>{cantidad(envasado)} {unidad}</strong></span>
            <span className={queda < 0 ? "is-falta" : ""}>{queda < 0 ? "Falta" : "Queda"}<strong>{cantidad(Math.abs(queda))} {unidad}</strong></span>
          </div>

              <div className="envasado-campos">
                <label>
                  Sale de
                  <select value={origen} onChange={(event) => setOrigen(event.target.value)}>
                    {(depositos.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
                <label>
                  Las unidades entran en
                  <select value={destino} onChange={(event) => setDestino(event.target.value)}>
                    {(depositos.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
                <label>
                  Merma o pérdida ({unidad})
                  <input inputMode="decimal" value={merma} onChange={(event) => setMerma(event.target.value.replace(",", "."))} />
                </label>
                {granel.usa_lotes && (
                  <label>
                    Lote del producto a granel
                    <input maxLength={80} value={lote} onChange={(event) => setLote(event.target.value)} />
                  </label>
                )}
              </div>
              <label>
                Nota
                <input maxLength={300} value={nota} onChange={(event) => setNota(event.target.value)} />
              </label>
          <p className="envasado-ayuda">Al confirmar se mueve el stock. El envasado se puede anular mientras no se hayan usado las unidades.</p>
          <div className="dx-dialogo-pie">
            <Boton onClick={() => setPaso(0)}>Atrás</Boton>
            <Boton type="submit" variante="principal" disabled={!listo || !can("produccion_envasado", "crear")}>Revisar</Boton>
          </div>
        </form>
      )}

      {granel && paso === 2 && (
        <div className="envasado-form">
          <ul className="envasado-efectos">
            <li>Sale de {nombreDeposito(origen)}: <strong>{cantidad(envasado + Number(merma))} {unidad}</strong> a granel
              {Number(merma) > 0 && ` (incluye ${cantidad(merma)} ${unidad} de merma)`} y los envases vacíos asignados.</li>
            {lineas.map((l) => (
              <li key={l.presentacion_id}>Entra en {nombreDeposito(destino)}: <strong>{l.unidades} × {l.p.envase}</strong></li>
            ))}
          </ul>
          {mensaje && <p role="alert" className="orden-error">{mensaje}</p>}
          <div className="dx-dialogo-pie">
            <Boton disabled={ocupado} onClick={() => { setMensaje(""); setPaso(1); }}>Volver a editar</Boton>
            <Boton variante="principal" cargando={ocupado} onClick={confirmar}>Confirmar y mover stock</Boton>
          </div>
        </div>
      )}
    </Dialogo>
  );
}
