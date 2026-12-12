import { $, api, esc, mostrar, iniciarPantalla } from '../comun.js';
await iniciarPantalla('SEG_GRUPOS');
const permisos = await api('GET', '/permisos');
$('#permisos').innerHTML = permisos.map((p) => `<label><input type="checkbox" value="${esc(p.codigo)}"> ${esc(p.descripcion)}</label>`).join('');
let grupos = [], editando = null;
const valores = (sel) => [...document.querySelectorAll(`${sel} input:checked`)].map((i) => i.value);
async function cargar() {
  grupos = await api('GET', '/grupos');
  const desc = Object.fromEntries(permisos.map((p) => [p.codigo, p.descripcion]));
  $('#filas').innerHTML = grupos.map((g) => `<tr><td><strong>${esc(g.descripcion)}</strong><br><span class="ayuda">${esc(g.codigo)}</span></td>
    <td>${esc(g.permisos.map((p) => desc[p] ?? p).join(', ') || '—')}</td><td>${esc(g.hijos.join(', ') || '—')}</td><td class="num">${g.usuarios}</td>
    <td><button class="chico" data-editar="${g.id}">Modificar</button> <button class="chico peligro" data-eliminar="${g.id}">Eliminar</button></td></tr>`).join('');
  $('#hijos').innerHTML = grupos.filter((g) => g.codigo !== editando?.codigo).map((g) => `<label><input type="checkbox" value="${esc(g.codigo)}"${editando?.hijos.includes(g.codigo) ? ' checked' : ''}> ${esc(g.descripcion)}</label>`).join('');
}
function limpiar() { editando = null; $('#form').reset(); $('#codigo').disabled = false; $('#tituloForm').textContent = 'Agregar grupo'; $('#guardar').textContent = 'Agregar grupo'; $('#cancelar').classList.add('oculto'); cargar(); }
$('#filas').onclick = async (e) => {
  const g = grupos.find((x) => String(x.id) === (e.target.dataset.editar ?? e.target.dataset.eliminar));
  if (!g) return;
  if (e.target.dataset.editar) {
    editando = g; $('#codigo').value = g.codigo; $('#codigo').disabled = true; $('#descripcion').value = g.descripcion;
    document.querySelectorAll('#permisos input').forEach((i) => { i.checked = g.permisos.includes(i.value); });
    $('#tituloForm').textContent = `Modificar ${g.descripcion}`; $('#guardar').textContent = 'Guardar cambios'; $('#cancelar').classList.remove('oculto');
    await cargar(); $('#form').scrollIntoView({ behavior: 'smooth' });
  } else if (confirm(`¿Eliminar el grupo ${g.descripcion}?`)) {
    try { await api('DELETE', `/grupos/${g.id}`); mostrar('#msg', 'Grupo eliminado.', 'ok'); await cargar(); } catch (err) { mostrar('#msg', err.message); }
  }
};
$('#cancelar').onclick = limpiar;
$('#form').onsubmit = async (e) => {
  e.preventDefault();
  const cuerpo = { descripcion: $('#descripcion').value.trim(), permisos: valores('#permisos'), hijos: valores('#hijos') };
  try {
    if (editando) await api('PUT', `/grupos/${editando.id}`, cuerpo);
    else await api('POST', '/grupos', { ...cuerpo, codigo: $('#codigo').value.trim() });
    mostrar('#msg', editando ? 'Cambios guardados.' : 'Grupo agregado.', 'ok'); limpiar();
  } catch (err) { mostrar('#msg', err.message); }
};
cargar();
