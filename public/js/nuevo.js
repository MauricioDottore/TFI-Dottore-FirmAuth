import { $, api, esc, mostrar, iniciarPantalla, base64DeArchivo, huellaDeArchivo } from '../comun.js';
await iniciarPantalla('DOC_CARGAR');
const { tipos, excluidos } = await api('GET', '/documentos/tipos');
$('#tipo').innerHTML = tipos.map((t) => `<option>${esc(t)}</option>`).join('');
$('#excluidos').textContent = `No se pueden firmar por este medio: ${excluidos.join(', ').toLowerCase()}. Esos actos exigen escritura pública o firma digital.`;
const fila = () => `<tr><td class="orden"></td><td><input type="text" class="nombre" required aria-label="Nombre"></td>
  <td><input type="email" class="email" required aria-label="Email"></td><td><button type="button" class="chico quitar">Quitar</button></td></tr>`;
const renumerar = () => document.querySelectorAll('#firmantes tr').forEach((tr, i) => { tr.querySelector('.orden').textContent = i + 1; });
const agregar = () => {
  if (document.querySelectorAll('#firmantes tr').length >= 10) return mostrar('#msg', 'Se permiten hasta 10 firmantes.');
  $('#firmantes').insertAdjacentHTML('beforeend', fila()); renumerar();
};
agregar();
$('#agregar').onclick = agregar;
$('#firmantes').onclick = (e) => { if (e.target.matches('.quitar') && document.querySelectorAll('#firmantes tr').length > 1) { e.target.closest('tr').remove(); renumerar(); } };
$('#archivo').onchange = async () => {
  const f = $('#archivo').files[0];
  if (!f) return;
  if (f.size > 20 * 1024 * 1024) return mostrar('#msg', 'El archivo supera los 20 MB.');
  const tam = f.size < 1048576 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1).replace('.', ',')} MB`;
  $('#huella').innerHTML = `${tam}. Huella SHA-256: <span class="mono">${await huellaDeArchivo(f)}</span>`;
};
let enviar = true;
document.querySelectorAll('button[type=submit]').forEach((b) => { b.onclick = () => { enviar = b.dataset.enviar === '1'; }; });
$('#form').onsubmit = async (e) => {
  e.preventDefault();
  const botones = document.querySelectorAll('button[type=submit]');
  botones.forEach((b) => { b.disabled = true; });
  try {
    const f = $('#archivo').files[0];
    const cuerpo = {
      titulo: $('#titulo').value.trim(), tipo: $('#tipo').value, ordenSecuencial: document.querySelector('input[name=orden]:checked').value === '1',
      diasVencimiento: Number($('#dias').value), tipoMime: f.type || 'application/pdf', archivo: await base64DeArchivo(f),
      firmantes: [...document.querySelectorAll('#firmantes tr')].map((tr) => ({ nombre: tr.querySelector('.nombre').value, email: tr.querySelector('.email').value })),
    };
    const { id } = await api('POST', '/documentos', cuerpo);
    if (enviar) await api('POST', `/documentos/${id}/enviar`);
    location.href = `detalle.html?id=${id}`;
  } catch (err) { mostrar('#msg', err.message); botones.forEach((b) => { b.disabled = false; }); }
};
