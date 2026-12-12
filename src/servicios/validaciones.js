// Reglas de carga de un documento (RF-01, RF-02, RF-03, RNF-13). Usadas en la prueba de caja negra.
export const LIMITES = { TAMANIO_MAX_BYTES: 20 * 1024 * 1024, FIRMANTES_MIN: 1, FIRMANTES_MAX: 10, VENC_MIN_DIAS: 1, VENC_MAX_DIAS: 30 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validarCargaDocumento({ tipoMime, tamanioBytes, emails, diasVencimiento }) {
  const errores = [];
  if (tipoMime !== 'application/pdf') errores.push('El archivo debe ser PDF');
  if (!(tamanioBytes > 0)) errores.push('El archivo está vacío');
  else if (tamanioBytes > LIMITES.TAMANIO_MAX_BYTES) errores.push('El archivo supera 20 MB');
  if (!Array.isArray(emails) || emails.length < LIMITES.FIRMANTES_MIN) errores.push('Debe haber al menos un firmante');
  else if (emails.length > LIMITES.FIRMANTES_MAX) errores.push('Máximo 10 firmantes');
  else if (emails.some((e) => !EMAIL.test(e))) errores.push('Hay un email inválido');
  if (!Number.isInteger(diasVencimiento) || diasVencimiento < LIMITES.VENC_MIN_DIAS || diasVencimiento > LIMITES.VENC_MAX_DIAS)
    errores.push('El vencimiento debe estar entre 1 y 30 días');
  return { valido: errores.length === 0, errores };
}
