import { $, esc, mostrar, iniciarPantalla, registrarPasskey } from '../comun.js';
const { usuario, permisos } = await iniciarPantalla();
$('#bajada').innerHTML = `Usuario <strong>${esc(usuario.nombre)}</strong>. Permisos: ${esc(permisos.join(', ') || 'ninguno')}.`;
$('#cambiar').onclick = async () => {
  try { await registrarPasskey('/cuenta/clave/opciones', '/cuenta/clave/verificar'); mostrar('#msg', 'Listo: tu nueva passkey quedó registrada y la anterior se revocó.', 'ok'); }
  catch (err) { mostrar('#msg', err.message); }
};
