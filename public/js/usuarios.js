import { $, api, esc, mostrar, iniciarPantalla } from '../comun.js';
const { usuario: yo } = await iniciarPantalla('SEG_USUARIOS');
let usuarios = [], editando = null;
const grupos = await api('GET', '/grupos');
$('#grupos').innerHTML = grupos.map((g) => `<label><input type="checkbox" value="${esc(g.codigo)}"> ${esc(g.descripcion)}</label>`).join('');
const marcados = () => [...document.querySelectorAll('#grupos input:checked')].map((i) => i.value);
async function cargar() {
  usuarios = await api('GET', '/usuarios');
  $('#filas').innerHTML = usuarios.map((u) => `<tr><td>${esc(u.nombre_usuario)}</td><td>${esc(u.email)}</td><td>${esc(u.grupos.join(', ') || '—')}</td>
    <td>${u.activo ? '<span class="chip chip-ok">Activo</span>' : '<span class="chip chip-pendiente">Dado de baja</span>'}</td>
    <td>${u.tiene_passkey ? 'Registrada' : 'Pendiente'}</td>
    <td>${u.activo ? `<button class="chico" data-editar="${u.id}">Modificar</button> <button class="chico" data-resetear="${u.id}">Resetear clave</button>
      ${u.id !== yo.id ? `<button class="chico peligro" data-eliminar="${u.id}">Eliminar</button>` : ''}` : ''}</td></tr>`).join('');
}
function limpiar() {
  editando = null; $('#form').reset(); $('#nombre').disabled = false;
  $('#tituloForm').textContent = 'Agregar usuario'; $('#guardar').textContent = 'Agregar usuario'; $('#cancelar').classList.add('oculto');
}
$('#filas').onclick = async (e) => {
  const { editar, resetear, eliminar } = e.target.dataset;
  const u = usuarios.find((x) => String(x.id) === (editar ?? resetear ?? eliminar));
  try {
    if (editar) {
      editando = u; $('#nombre').value = u.nombre_usuario; $('#nombre').disabled = true; $('#email').value = u.email;
      document.querySelectorAll('#grupos input').forEach((i) => { i.checked = u.grupos.includes(i.value); });
      $('#tituloForm').textContent = `Modificar ${u.nombre_usuario}`; $('#guardar').textContent = 'Guardar cambios'; $('#cancelar').classList.remove('oculto');
      $('#form').scrollIntoView({ behavior: 'smooth' });
    }
    if (resetear && confirm(`¿Resetear la clave de ${u.nombre_usuario}? Su passkey actual deja de funcionar y recibe un enlace para registrar otra.`)) {
      await api('POST', `/usuarios/${u.id}/resetear`); mostrar('#msg', `Clave reseteada. ${u.nombre_usuario} recibió un enlace por email.`, 'ok');
    }
    if (eliminar && confirm(`¿Dar de baja a ${u.nombre_usuario}? No va a poder ingresar, pero su historial se conserva.`)) {
      await api('DELETE', `/usuarios/${u.id}`); mostrar('#msg', `${u.nombre_usuario} quedó dado de baja.`, 'ok');
    }
    await cargar();
  } catch (err) { mostrar('#msg', err.message); }
};
$('#cancelar').onclick = limpiar;
$('#form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    if (editando) { await api('PUT', `/usuarios/${editando.id}`, { email: $('#email').value, grupos: marcados() }); mostrar('#msg', 'Cambios guardados.', 'ok'); }
    else { await api('POST', '/usuarios', { nombreUsuario: $('#nombre').value, email: $('#email').value, grupos: marcados() }); mostrar('#msg', 'Usuario agregado. Recibió un enlace para registrar su passkey.', 'ok'); }
    limpiar(); await cargar();
  } catch (err) { mostrar('#msg', err.message); }
};
cargar();
