import { $, api, mostrar, usarPasskey, soportaPasskeys } from '../comun.js';
if (!soportaPasskeys()) mostrar('#msg', 'Este navegador no admite passkeys. Usá una versión actual de Chrome, Safari, Edge o Firefox.');
api('GET', '/sesion').then(() => { location.href = 'panel.html'; }).catch(() => {});
$('#ingreso').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await usarPasskey('/sesion/opciones', { usuario: $('#usuario').value.trim() }, '/sesion');
    location.href = 'panel.html';
  } catch (err) { mostrar('#msg', err.message); }
};
$('#recuperar').onsubmit = async (e) => {
  e.preventDefault();
  try { const r = await api('POST', '/recuperar', { email: $('#email').value.trim() }); mostrar('#msg', r.mensaje, 'ok'); }
  catch (err) { mostrar('#msg', err.message); }
};
