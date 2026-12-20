// Convierte las filas crudas de fn_trazabilidad_documento en filas legibles para la pantalla y el Excel.

export const ETIQUETAS_CAMPO = {
  titulo: 'Título', tipo: 'Tipo', estado: 'Estado', hash_sha256: 'Huella SHA-256', ubicacion_archivo: 'Ubicación del archivo',
  orden_secuencial: 'Orden secuencial', creado_por: 'Creado por (id)', organizacion_id: 'Organización (id)',
  enviado_en: 'Enviado', completado_en: 'Completado', motivo_rechazo: 'Motivo de rechazo',
  nombre: 'Nombre', email: 'Email', orden: 'Orden de firma', vence_en: 'Vence', desafio: 'Desafío', nonce: 'Nonce',
  invitado_en: 'Invitado', token_invitacion_hash: 'Token de invitación (hash)', token_copia_hash: 'Token de copia (hash)',
};
export const etiquetaCampo = (campo) => ETIQUETAS_CAMPO[campo] ?? campo;

const OPERACIONES = { I: 'Alta', U: 'Modificación', D: 'Baja' };
const INTERNOS = ['id', 'documento_id', 'creado_en'];

export function presentarTrazabilidad(filas, firmantes) {
  const porId = new Map(firmantes.map((f) => [String(f.id), f]));
  // Nombre/orden de firmantes que ya no están en la tabla: se toman de los valores auditados.
  const delJson = new Map();
  for (const x of filas) {
    if (x.tabla !== 'firmante' || !['nombre', 'orden', 'email'].includes(x.campo)) continue;
    const valor = x.valor_nuevo ?? x.valor_anterior;
    if (valor === null || valor === undefined) continue;
    const k = String(x.registro);
    delJson.set(k, { ...delJson.get(k), [x.campo]: valor });
  }
  const datosFirmante = (registro) => porId.get(String(registro)) ?? delJson.get(String(registro));
  const sujeto = (x) => {
    if (x.tabla !== 'firmante') return 'Documento';
    const f = datosFirmante(x.registro);
    return f?.nombre ? `Firmante: ${f.nombre}${f.orden !== null && f.orden !== undefined ? ` (orden ${f.orden})` : ''}` : `Firmante #${x.registro}`;
  };
  return filas
    .filter((x) => !(x.operacion === 'I' && (x.valor_nuevo === null || INTERNOS.includes(x.campo))))
    .map((x) => {
      const email = datosFirmante(x.registro)?.email;
      // Solo se marca si se conoce el email del firmante: sin él no se puede saber quién actuó.
      const automatico = x.tabla === 'firmante' && Boolean(email) && String(x.usuario ?? '').startsWith('firmante:') && x.usuario !== `firmante:${email}`;
      return { ...x, sujeto: sujeto(x), campoNombre: etiquetaCampo(x.campo), operacionNombre: OPERACIONES[x.operacion] ?? x.operacion, automatico };
    });
}
