import { $, api, esc, mostrar, base64DeArchivo } from '../comun.js';
$('#form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const certificado = JSON.parse(await $('#cert').files[0].text());
    const r = await api('POST', '/verificar', { documento: await base64DeArchivo($('#doc').files[0]), certificado });
    $('#msg').classList.add('oculto');
    $('#resultado').classList.remove('oculto');
    $('#resultado').innerHTML = `<h2 class="mt0">${r.integro ? 'Documento íntegro y firmas válidas' : 'La verificación falló'}</h2>
      ${r.documento ? `<p>${esc(r.documento.titulo)}: ${r.documento.firmas} firmas.</p>` : ''}
      <table class="tabla"><tbody>${r.chequeos.map((c) => `<tr><td>${c.ok ? '<span class="chip chip-ok">Correcto</span>' : '<span class="chip chip-falla">Falla</span>'}</td>
      <td>${esc(c.nombre)}${c.detalle ? `<br><span class="ayuda">${esc(c.detalle)}</span>` : ''}</td></tr>`).join('')}</tbody></table>`;
  } catch (err) { mostrar('#msg', err instanceof SyntaxError ? 'El archivo verificable no es un JSON válido.' : err.message); }
};
