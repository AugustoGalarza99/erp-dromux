import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Truck,
} from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { cantidad, fecha, hoy } from "../../../compartido/utilidades/formato";
import { contar } from "../../../compartido/utilidades/plural";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Datos from "../../../compartido/componentes/Datos";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Insignia from "../../../compartido/componentes/Insignia";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import { useTableroOperativo } from "../../../compartido/pendientes/consultas";
import { listItems } from "../items/items";
import { listDeliveryNotes } from "../remitos/deliveryNotes";
import { listStockMovements } from "../compartido/stock";
import StockShell from "../compartido/StockShell";

const tiposDeMovimiento = {
  ingreso: ["Entrada", ArrowDownToLine],
  egreso: ["Salida", ArrowUpFromLine],
  transferencia_salida: ["Transferencia (sale)", ArrowRightLeft],
  transferencia_entrada: ["Transferencia (entra)", ArrowRightLeft],
};

const hora = (valor) => new Date(valor).toLocaleTimeString("es-AR", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/* Resumen de Stock: qué falta y qué se movió hoy. */
export default function StockOverview() {
  const { activeCompanyId, user, can } = useAuth();
  const alcance = [user?.id, activeCompanyId];
  const veItems = can("items", "ver");
  const veStock = can("stock_saldos", "ver") || can("inventario", "ver");
  // Sin permiso el servidor devuelve vacío: mostrarlo diría «no hubo movimientos» cuando sí los hubo.
  const veMovimientos = can("stock_movimientos", "ver");
  const veRemitos = can("stock_remitos", "ver");
  const activa = Boolean(activeCompanyId);
  const dia = hoy();

  // Solo se usa el total de materiales y productos activos, no las filas.
  const items = useQuery({
    queryKey: ["stock-overview-items", ...alcance, ""],
    queryFn: () => listItems(activeCompanyId, { page: 0, search: "", type: "", status: "active" }),
    enabled: activa && veItems,
    staleTime: 60_000,
  });
  const operativo = useTableroOperativo(veStock && veItems);
  const movimientos = useQuery({
    queryKey: ["stock-movements", ...alcance, "overview-today", dia],
    queryFn: () => listStockMovements(activeCompanyId, {
      page: 0, itemId: "", warehouseId: "", kind: "", from: dia, to: dia,
    }),
    enabled: activa && veMovimientos,
    staleTime: 30_000,
  });
  const remitos = useQuery({
    queryKey: ["delivery-notes", ...alcance],
    queryFn: () => listDeliveryNotes(activeCompanyId),
    enabled: activa && veRemitos,
    staleTime: 30_000,
  });

  const bajoMinimo = operativo.data?.low_stock;
  const ultimosRemitos = (remitos.data ?? []).slice(0, 5);
  const remitosDelMes = remitos.data?.filter((remito) => remito.status !== "anulado"
    && String(remito.created_at).startsWith(dia.slice(0, 7))).length;
  const filas = (movimientos.data?.rows ?? []).slice(0, 6);
  const error = items.error || movimientos.error || remitos.error || operativo.error;

  function reintentar() {
    items.refetch();
    if (veMovimientos) movimientos.refetch();
    if (veRemitos) remitos.refetch();
    operativo.refetch();
  }

  const datos = [
    veItems && { nombre: "Materiales y productos", valor: items.data?.count ?? "…", a: "/inventory/items" },
    veStock && veItems && {
      nombre: "Bajo el mínimo",
      valor: bajoMinimo ?? "…",
      urgente: Number(bajoMinimo) > 0,
      a: "/inventory/stock",
    },
    veRemitos && { nombre: "Remitos del mes", valor: remitosDelMes ?? "…", a: "/inventory/delivery-notes" },
  ].filter(Boolean);

  return (
    <StockShell
      actions={can("stock", "crear") && (
        <Link className="dx-boton principal" to="/inventory/stock?operacion=ingreso">
          <ArrowDownToLine size={17} aria-hidden="true" /> Entrada o salida
        </Link>
      )}
    >
      <div className="dx-resumen">
        {error && (
          <AvisoError titulo="Faltan algunos datos" texto={friendlyError(error)} onReintentar={reintentar} />
        )}

        <Datos datos={datos} />

        {(veMovimientos || veRemitos) && (
          <div className="dx-columnas">
            {veMovimientos && (
              <Tarjeta
                titulo="Movimientos de hoy"
                aria-label="Movimientos de hoy"
                accion={<Link className="stk-enlace" to={`/inventory/movements?from=${dia}&to=${dia}`}>Ver todos</Link>}
              >
                {movimientos.isLoading && <Esqueleto bloques={[true]} />}
                {!movimientos.isLoading && !filas.length && !movimientos.error && (
                  <p className="dx-nota">Todavía no hubo movimientos hoy.</p>
                )}
                <ul>
                  {filas.map((fila) => {
                    const [nombre, Icono] = tiposDeMovimiento[fila.kind] ?? ["Movimiento", ArrowRightLeft];
                    const suma = !String(fila.delta).startsWith("-");
                    return (
                      <li key={fila.id}>
                        <Fila
                          a={`/inventory/movements?item=${fila.item_id}&code=${encodeURIComponent(fila.item_code)}`}
                          icono={<Icono size={18} />}
                          titulo={`${nombre} · ${fila.item_code}`}
                          detalle={`${fila.warehouse_code} · ${hora(fila.created_at)}`}
                          fin={(
                            <span className={`dx-cifra ${suma ? "bien" : "urgente"}`}>
                              {suma ? "+" : "−"}
                              {cantidad(String(fila.delta).replace("-", ""), { unidad: fila.unit_symbol })}
                            </span>
                          )}
                        />
                      </li>
                    );
                  })}
                </ul>
              </Tarjeta>
            )}

            {veRemitos && (
              <Tarjeta titulo="Últimos remitos" aria-label="Últimos remitos">
                {remitos.isLoading && <Esqueleto bloques={[true]} />}
                {!remitos.isLoading && !ultimosRemitos.length && !remitos.error && (
                  <p className="dx-nota">Todavía no emitiste remitos.</p>
                )}
                <ul>
                  {ultimosRemitos.map((remito) => (
                    <li key={remito.id}>
                      <Fila
                        a={`/inventory/delivery-notes?ver=${remito.id}`}
                        icono={<Truck size={18} />}
                        titulo={`Remito Nº ${remito.number} · ${remito.recipient}`}
                        detalle={`${fecha(remito.created_at)} · ${contar(remito.delivery_note_lines?.length ?? 0, "renglón", "renglones")}`}
                        fin={remito.status === "anulado"
                          ? <Insignia estado="urgente">Anulado</Insignia>
                          : <Insignia estado="bien">Entregado</Insignia>}
                      />
                    </li>
                  ))}
                </ul>
              </Tarjeta>
            )}
          </div>
        )}
      </div>
    </StockShell>
  );
}
