import { $, api, mostrar, parametro, registrarPasskey, esc } from '../comun.js';
const t = parametro('t');
const TEXTOS = { alta: 'Es tu primer acceso.', reseteo: 'Un administrador reseteó tu clave.', recuperacion: 'Pediste recuperar el acceso.' };
try {
  const e = await api('GET', `/enlaces/${encodeURIComponent(t)}`);
  $('#bajada').innerHTML = `${TEXTOS[e.tipo]} Usuario: <strong>${esc(e.usuario)}</strong>. Si tenías otra passkey, va a dejar de funcionar.`;
  $('#registrar').classList.remove('oculto');
} catch (err) { $('#bajada').textContent = ''; mostrar('#msg', err.message); }
$('#registrar').onclick = async () => {
  try {
    await registrarPasskey(`/enlaces/${encodeURIComponent(t)}/opciones`, `/enlaces/${encodeURIComponent(t)}/verificar`);
    $('#registrar').classList.add('oculto');
    $('#msg').innerHTML = '';
    mostrar('#msg', 'Listo: tu passkey quedó registrada.', 'ok');
    $('#msg').insertAdjacentHTML('beforeend', ' <a href="/">Ingresar ahora</a>');
  } catch (err) { mostrar('#msg', err.message); }
};
