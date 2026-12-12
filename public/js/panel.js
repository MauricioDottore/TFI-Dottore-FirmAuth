import { $, api, esc, fecha, chip, iniciarPantalla } from '../comun.js';
await iniciarPantalla('DOC_CARGAR');
const ESTADOS = [['', 'Todos'], ['EnFirma', 'En firma'], ['Completo', 'Completos'], ['Borrador', 'Borradores'], ['Rechazado', 'Rechazados'], ['Bloqueado', 'Bloqueados']];
$('#filtros').innerHTML = ESTADOS.map(([v, t], i) => `<label><input type="radio" name="estado" value="${v}"${i === 0 ? ' checked' : ''}> ${t}</label>`).join('');
async function cargar() {
  const estado = document.querySelector('input[name=estado]:checked').value;
  const docs = await api('GET', `/documentos${estado ? `?estado=${estado}` : ''}`);
  $('#filas').innerHTML = docs.length ? docs.map((d) => `<tr>
    <td><a href="detalle.html?id=${d.id}">${esc(d.titulo)}</a></td><td>${esc(d.tipo)}</td><td>${chip(d.estado)}</td>
    <td class="num">${d.firmados} de ${d.firmantes}</td><td>${fecha(d.enviado_en)}</td><td>${esc(d.creado_por)}</td></tr>`).join('')
    : '<tr><td colspan="6" class="vacio">No hay documentos. Cargá uno con «Nuevo documento».</td></tr>';
}
$('#filtros').onchange = cargar;
cargar();
