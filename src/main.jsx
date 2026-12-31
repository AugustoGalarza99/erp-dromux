import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { queryClient } from './compartido/utilidades/queryClient';
import { configured } from './compartido/utilidades/supabase';
import { AuthProvider } from './compartido/contextos/AuthContext';
// Estilos: la capa "base" primero; lo que está fuera de la capa le gana.
import './compartido/estilos/fuentes.css';
import './compartido/estilos/capas.css';
import './compartido/estilos/variables.css';
import './compartido/estilos/base.css';
import './compartido/estilos/movimiento.css';
import './compartido/componentes/piezas.css';
import './compartido/componentes/marco.css';
import './modulos/stock/stockPantallas.css';
import './modulos/compras/comprasPantallas.css';
import './modulos/ventas/ventasPantallas.css';
import './modulos/facturacion/facturacion.css';
import './modulos/finanzas/finanzasPantallas.css';
import './modulos/produccion/ordenes-fabricacion/ordenes.css';
import './modulos/produccion/formulas/formulas.css';
import './modulos/produccion/reposicion/faltantes.css';
import './modulos/produccion/planificacion/planificar.css';
import './modulos/produccion/envasado/envasadoPantalla.css';
import './modulos/ajustes/ajustesPantallas.css';
import './modulos/reportes/reportesPantallas.css';
import './modulos/acceso/ingreso.css';
import './modulos/ayuda/ayudaPantallas.css';
import App from './aplicacion/App';
import VersionMonitor from './compartido/componentes/VersionMonitor';

function MissingConfiguration() {
  return (
    <div className="setup">
      <span className="brand-mark">D</span>
      <h1>Configuración pendiente</h1>
      <p>
        Pedile al administrador que termine de configurar el acceso al sistema.
      </p>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {configured ? (
          <AuthProvider>
            <App />
          </AuthProvider>
        ) : (
          <MissingConfiguration />
        )}
        <VersionMonitor />
      </BrowserRouter>
      <Toaster
        position="top-right"
        richColors
        closeButton
        expand
        toastOptions={{ duration: 4000, className: 'erp-toast' }}
      />
    </QueryClientProvider>
  </React.StrictMode>,
);
