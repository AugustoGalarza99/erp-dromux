import { Lock } from 'lucide-react';

/* Candado con explicación: sin permiso del rol, o módulo que la empresa no tiene. */
export default function Restringida({ fueraDelPlan }) {
  return (
    <div className="restricted-screen" role="status">
      <span className="restricted-icon"><Lock size={26} aria-hidden="true" /></span>
      <span className="restricted-chip">
        <Lock size={13} aria-hidden="true" /> {fueraDelPlan ? 'No incluido en tu plan' : 'Acceso restringido'}
      </span>
      <h2>{fueraDelPlan ? 'Este módulo no está incluido en tu plan' : 'No tenés acceso a esta sección'}</h2>
      <p>
        {fueraDelPlan
          ? 'Tu empresa no tiene activado este módulo. Si lo necesitás, consultá con tu proveedor del sistema.'
          : 'Tu rol no incluye esta pantalla. Si la necesitás para tu trabajo, pedile al administrador de tu empresa que te la habilite.'}
      </p>
    </div>
  );
}
