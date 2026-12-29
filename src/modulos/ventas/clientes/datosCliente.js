/* Reglas de la ficha que comparten la pantalla y la importación. El servidor las vuelve a controlar. */

export const CONDICIONES_IVA = {
  responsable_inscripto: 'Responsable inscripto',
  monotributista: 'Monotributista',
  exento: 'Exento',
  consumidor_final: 'Consumidor final',
  no_alcanzado: 'No alcanzado',
};

export const TIPOS_DOCUMENTO = { cuit: 'CUIT', cuil: 'CUIL', dni: 'DNI', otro: 'Otro' };

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/* Mensaje si el documento está mal; vacío si está bien. */
export function errorDocumento(tipo, numero) {
  const texto = String(numero ?? '').trim();
  if (!tipo || tipo === 'otro') return texto.length > 30 ? 'El documento es demasiado largo' : '';
  if (!/^[0-9 .-]*$/.test(texto)) return 'El documento solo puede tener números';
  const digitos = texto.replace(/\D/g, '');
  if (tipo === 'dni') return /^\d{7,8}$/.test(digitos) ? '' : 'El DNI tiene que tener 7 u 8 números';
  const nombre = TIPOS_DOCUMENTO[tipo];
  if (digitos.length !== 11) return `El ${nombre} tiene que tener 11 números`;
  const suma = PESOS.reduce((total, peso, indice) => total + peso * Number(digitos[indice]), 0);
  return (11 - (suma % 11)) % 11 === Number(digitos[10])
    ? ''
    : `El ${nombre} no es válido: revisá si falta o sobra un número`;
}

/* Para comparar textos sin mayúsculas, tildes ni espacios de más. */
export const comparable = (texto) => String(texto ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

/* Un documento escrito con o sin guiones es el mismo. */
export const claveDocumento = (numero) => {
  const texto = String(numero ?? '').trim();
  return /^[0-9 .-]+$/.test(texto) ? texto.replace(/\D/g, '') : comparable(texto);
};
