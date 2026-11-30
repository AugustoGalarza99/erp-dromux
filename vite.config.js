import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Los PDF se cargan con import() dinámico: sin esto Vite descubre jspdf al primer clic,
  // reoptimiza las dependencias en caliente y el navegador recibe 504 "Outdated Optimize Dep".
  optimizeDeps: {
    include: ['jspdf', 'jspdf-autotable'],
  },
  build: {
    rollupOptions: {
      output: {
        // Las librerías cambian poco: en archivos propios, el navegador las conserva entre versiones.
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          datos: ['@supabase/supabase-js', '@tanstack/react-query'],
        },
      },
    },
  },
});
