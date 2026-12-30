// Conexión con ARCA, en modo de prueba. La clave está en los secretos de Supabase, nunca en el código ni en la aplicación.
import { atender } from './atender.js';

Deno.serve((pedido: Request) => atender(pedido, (nombre: string) => Deno.env.get(nombre)));
