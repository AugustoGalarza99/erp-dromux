import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import Boton from '../../compartido/componentes/Boton';
import Campo from '../../compartido/componentes/Campo';
import { supabase } from '../../compartido/utilidades/supabase';
import { useAuth } from '../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../compartido/utilidades/notifications';
import MarcoIngreso from './MarcoIngreso';

export default function Login() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');

    try {
      const result = await supabase.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      notifySuccess('Sesión iniciada', 'Ya podés empezar a trabajar.');
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <MarcoIngreso titulo="Iniciá sesión" texto="Stock, producción, compras y ventas de tu empresa en un solo lugar.">
      <form onSubmit={handleSubmit}>
        <Campo etiqueta="Correo electrónico" type="email" autoComplete="email" required value={email}
          onChange={(event) => setEmail(event.target.value)} placeholder="tu@empresa.com" />
        <Campo etiqueta="Contraseña" type="password" autoComplete="current-password" required value={password}
          onChange={(event) => setPassword(event.target.value)} />
        {error && <p role="alert" className="dx-error">{error}</p>}
        <Boton type="submit" variante="principal" cargando={busy}>Ingresar</Boton>
      </form>
      <p className="dx-nota">¿No tenés acceso? Pedíselo al administrador de tu empresa.</p>
    </MarcoIngreso>
  );
}
