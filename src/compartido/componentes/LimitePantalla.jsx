import { Component } from 'react';

const faltaArchivo = (error) => /dynamically imported module|Importing a module script failed|module script/i
  .test(String(error?.message ?? ''));

/*
 * Si una pantalla falla, el menú sigue disponible. Pasa sobre todo cuando se publicó una
 * versión nueva o se cortó la conexión mientras se descargaba. `clave` (la dirección) limpia
 * el aviso al cambiar de pantalla.
 */
export default class LimitePantalla extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(anterior) {
    if (this.state.error && anterior.clave !== this.props.clave) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="restricted-screen" role="alert">
        <h1>{faltaArchivo(error) ? 'No pudimos descargar esta pantalla' : 'No pudimos mostrar esta pantalla'}</h1>
        <p>
          {faltaArchivo(error)
            ? 'Puede haber una versión nueva del sistema o un corte de conexión. Recargá para continuar.'
            : 'Recargá la página. Si vuelve a pasar, avisale a quien administra el sistema.'}
        </p>
        <button type="button" className="button primary" onClick={() => window.location.reload()}>
          Recargar
        </button>
      </div>
    );
  }
}
