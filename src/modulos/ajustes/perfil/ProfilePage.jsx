import { useEffect, useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Contenido from '../../../compartido/componentes/Contenido';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { supabase } from '../../../compartido/utilidades/supabase';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';

export default function ProfilePage() {
  const { user, activeCompany } = useAuth();
  const [name, setName] = useState(user?.user_metadata?.full_name ?? '');
  const [phone, setPhone] = useState(user?.user_metadata?.phone ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setName(user?.user_metadata?.full_name ?? '');
    setPhone(user?.user_metadata?.phone ?? '');
  }, [user?.id]);

  async function saveProfile(event) {
    event.preventDefault();
    if (busy) return;
    setBusy('profile');
    setError('');
    try {
      const result = await supabase.auth.updateUser({
        data: {
          full_name: name.trim(),
          phone: phone.trim(),
        },
      });
      if (result.error) throw result.error;
      notifySuccess('Perfil actualizado', 'Tus datos personales se guardaron correctamente.');
    } catch (cause) {
      setError(friendlyError(cause));
      notifyError(cause);
    } finally {
      setBusy('');
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    if (busy) return;
    if (nextPassword.length < 12 || nextPassword !== confirmation
      || nextPassword === currentPassword) {
      setError('La nueva contraseña debe tener al menos 12 caracteres, ser distinta de la actual y coincidir con la confirmación.');
      return;
    }
    setBusy('password');
    setError('');
    try {
      const verified = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verified.error) throw new Error('La contraseña actual no es correcta.');
      const result = await supabase.auth.updateUser({ password: nextPassword });
      if (result.error) throw result.error;
      setCurrentPassword('');
      setNextPassword('');
      setConfirmation('');
      notifySuccess('Contraseña actualizada', 'Usá tu nueva contraseña la próxima vez que ingreses.');
    } catch (cause) {
      setError(friendlyError(cause));
      notifyError(cause);
    } finally {
      setBusy('');
    }
  }

  return (
    <Contenido>
      <div className="dx-columnas">
        <Tarjeta titulo="Datos personales">
          <form className="dx-bloque" onSubmit={saveProfile}>
            <Campo etiqueta="Nombre completo" required maxLength={100} value={name} autoComplete="name"
              onChange={(event) => setName(event.target.value)} />
            <Campo etiqueta="Teléfono (opcional)" type="tel" maxLength={40} value={phone} autoComplete="tel"
              onChange={(event) => setPhone(event.target.value)} />
            <Campo etiqueta="Correo de acceso" type="email" value={user?.email ?? ''} readOnly
              ayuda="Lo cambia el administrador del sistema." />
            <p className="dx-nota">Empresa actual: {activeCompany?.name}</p>
            <Boton type="submit" variante="principal" cargando={busy === 'profile'}
              disabled={Boolean(busy) || !name.trim()}>
              Guardar datos
            </Boton>
          </form>
        </Tarjeta>
        <Tarjeta titulo="Contraseña">
          <form className="dx-bloque" onSubmit={changePassword}>
            <Campo etiqueta="Contraseña actual" type="password" required value={currentPassword}
              autoComplete="current-password" onChange={(event) => setCurrentPassword(event.target.value)} />
            <Campo etiqueta="Contraseña nueva" type="password" required minLength={12} value={nextPassword}
              autoComplete="new-password" ayuda="Al menos 12 caracteres."
              onChange={(event) => setNextPassword(event.target.value)} />
            <Campo etiqueta="Repetí la contraseña nueva" type="password" required minLength={12}
              value={confirmation} autoComplete="new-password"
              onChange={(event) => setConfirmation(event.target.value)} />
            <Boton type="submit" variante="principal" cargando={busy === 'password'} disabled={Boolean(busy)}>
              Cambiar contraseña
            </Boton>
          </form>
        </Tarjeta>
      </div>
      {error && <p role="alert" className="dx-error">{error}</p>}
    </Contenido>
  );
}
