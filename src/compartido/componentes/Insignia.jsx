/* estado: undefined (neutro), "bien", "atencion" o "urgente". Siempre con palabra. */
export default function Insignia({ estado = '', children }) {
  return <span className={`dx-insignia ${estado}`}>{children}</span>;
}
