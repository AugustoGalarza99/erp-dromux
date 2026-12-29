import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RefreshCcw } from 'lucide-react';
import AvisoError from '../../compartido/componentes/AvisoError';
import Boton from '../../compartido/componentes/Boton';
import Campo from '../../compartido/componentes/Campo';
import Contenido from '../../compartido/componentes/Contenido';
import Datos from '../../compartido/componentes/Datos';
import Esqueleto from '../../compartido/componentes/Esqueleto';
import Tabla from '../../compartido/componentes/Tabla';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import Vacio from '../../compartido/componentes/Vacio';
import { useAuth } from '../../compartido/contextos/AuthContext';
import { cantidad, dinero, hoy } from '../../compartido/utilidades/formato';
import { friendlyError } from '../../compartido/utilidades/notifications';
import { getOperationalReport } from '../../compartido/servicios/costing';

const firstDay = () => `${hoy().slice(0, 7)}-01`;

export default function ReportsPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const [from, setFrom] = useState(firstDay);
  const [to, setTo] = useState(hoy);
  const validRange = !!from && !!to && to >= from
    && (new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) <= 366 * 86400000;
  const report = useQuery({
    queryKey: ['operational-report', user?.id, activeCompanyId, from, to],
    queryFn: () => getOperationalReport(activeCompanyId, from, to),
    enabled: Boolean(activeCompanyId && validRange),
  });
  const data = report.data ?? {};
  const figures = [
    { nombre: 'Ventas registradas', valor: data.sales, permission: 'ventas_pedidos' },
    { nombre: 'Importe neto vendido', valor: data.revenue == null ? null : dinero(data.revenue), permission: 'ventas_pedidos' },
    { nombre: 'Órdenes terminadas', valor: data.finished_jobs, permission: 'produccion_resumen' },
    { nombre: 'En cola o en fabricación hoy', valor: data.jobs_in_progress, permission: 'produccion_resumen' },
    { nombre: 'Órdenes de compra creadas', valor: data.purchase_orders, permission: 'compras_resumen' },
  ].filter((entry) => can(entry.permission, 'ver') && entry.valor != null);

  return (
    <Contenido>
      <div className="dx-tarjeta rep-fechas">
        <Campo etiqueta="Desde" type="date" value={from} max={to || undefined}
          onChange={(event) => setFrom(event.target.value)} />
        <Campo etiqueta="Hasta" type="date" value={to} min={from || undefined}
          onChange={(event) => setTo(event.target.value)} />
        <Boton disabled={!validRange} cargando={report.isFetching} onClick={() => report.refetch()}>
          <RefreshCcw size={16} aria-hidden="true" /> Actualizar
        </Boton>
      </div>
      {!validRange && <p className="dx-error" role="alert">Elegí fechas válidas dentro de un año.</p>}
      {report.isPending && validRange && <Esqueleto />}
      {report.error && (
        <AvisoError titulo="No se pudo preparar el informe" texto={friendlyError(report.error)}
          onReintentar={() => report.refetch()} />
      )}
      {report.data && (
        <>
          {figures.length > 0 ? <Datos datos={figures} /> : (
            <div className="dx-tarjeta">
              <Vacio titulo="Tu rol no puede ver estos datos"
                texto="Podés abrir Reportes, pero no consultar ventas, compras ni producción. Pedile al administrador que revise tus permisos." />
            </div>
          )}
          {can('ventas_pedidos', 'ver') && (
            <Tarjeta titulo="Productos más vendidos">
              <Tabla
                clave="name"
                filas={data.top_products ?? []}
                columnas={[
                  { clave: 'name', titulo: 'Producto' },
                  { clave: 'quantity', titulo: 'Cantidad', numero: true, render: (row) => cantidad(row.quantity) },
                ]}
                vacio={<Vacio titulo="No se registraron productos vendidos en este período" />}
              />
            </Tarjeta>
          )}
        </>
      )}
      {role === 'administrador' && can('finanzas', 'ver') && can('ventas_pedidos', 'ver') && (
        <Link className="rep-enlace" to="/finance/costs#ventas">
          Analizar costo y ganancia por venta <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      )}
      <p className="dx-nota">
        Los importes de ventas contemplan devoluciones y anulaciones. Las órdenes en cola o en fabricación
        muestran el estado de hoy, sin importar el período elegido.
      </p>
    </Contenido>
  );
}
