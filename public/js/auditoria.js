import { $, api, esc, fecha, chip, mostrar, ocultar, parametro, iniciarPantalla } from '../comun.js';
await iniciarPantalla('AUD_VER');

const ES_FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
// Muestra un valor auditado en forma legible: fechas en hora local, booleanos como Sí/No.
function legible(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v === true || v === 'true') return 'Sí';
  if (v === false || v === 'false') return 'No';
  if (typeof v === 'string' && ES_FECHA_ISO.test(v) && !Number.isNaN(Date.parse(v))) return fecha(v);
  return String(v);
}
// Fecha y hora en dos partes que no se cortan por la mitad ("3/11/26," / "12:24 a. m.").
const fechaCelda = (d) => (d ? fecha(d).split(', ').map((p) => `<span class="nowrap">${esc(p)}</span>`).join(' ') : '—');
function celdaCambio(x) {
  const antes = legible(x.valor_anterior), despues = legible(x.valor_nuevo);
  const completo = x.operacion === 'U' ? `${antes || '(vacío)'} → ${despues || '(vacío)'}` : (despues || antes);
  const linea = x.operacion === 'U'
    ? `<span class="anterior">${esc(antes || '(vacío)')}</span><span class="flecha">→</span>${esc(despues || '(vacío)')}`
    : esc(despues || antes);
  return `<td class="cambio" data-etiqueta="Cambio"><strong>${esc(x.campoNombre)}</strong><span class="recorte mono" title="${esc(completo)}">${linea}</span></td>`;
}

const docs = await api('GET', '/documentos').catch(() => []);
$('#doc').innerHTML = docs.map((d) => `<option value="${d.id}">${esc(d.titulo)} (${d.id})</option>`).join('');
if (parametro('doc')) $('#doc').value = parametro('doc');

function actualizarEnlaces() {
  $('#excelDoc').href = $('#doc').value ? `/api/auditoria/documentos/${$('#doc').value}/excel` : '#';
  const q = new URLSearchParams();
  if ($('#desde').value) q.set('desde', $('#desde').value);
  if ($('#hasta').value) q.set('hasta', $('#hasta').value);
  $('#excelSes').href = `/api/auditoria/sesiones/excel?${q}`;
  return q;
}

async function traza() {
  actualizarEnlaces();
  if (!$('#doc').value) return;
  try {
    const r = await api('GET', `/auditoria/documentos/${$('#doc').value}`);
    $('#integridad').innerHTML = r.integridad.integra ? `${chip('ok')} Cadena de eventos íntegra (${r.eventos.length} eventos).` : `${chip('falla')} La cadena de eventos fue alterada.`;
    $('#traza').innerHTML = r.trazabilidad.length ? r.trazabilidad.map((x) => `<tr>
      <td data-etiqueta="Fecha">${fechaCelda(x.fecha)}</td>
      <td class="envuelve" data-etiqueta="Quién">${esc(x.usuario)}${x.automatico ? '<br><span class="etiqueta-auto" title="Cambio que hizo el sistema como consecuencia de la acción de este usuario">automático</span>' : ''}</td>
      <td class="envuelve" data-etiqueta="Sobre qué">${esc(x.sujeto)}</td>
      ${celdaCambio(x)}
      <td data-etiqueta="Tipo">${esc(x.operacionNombre)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="vacio">Sin cambios registrados.</td></tr>';
  } catch (err) { mostrar('#msg', err.message); }
}

async function sesiones() {
  const q = actualizarEnlaces();
  try {
    const r = await api('GET', `/auditoria/sesiones?${q}`);
    $('#resumen').innerHTML = r.resumen.map((x) => `<tr><td data-etiqueta="Usuario"><span class="recorte" title="${esc(x.usuario)}">${esc(x.usuario)}</span></td>
      <td class="num" data-etiqueta="Ingresos">${Number(x.logins_exitosos)}</td><td class="num" data-etiqueta="Ingresos fallidos">${Number(x.logins_fallidos)}</td>
      <td class="num" data-etiqueta="Cierres">${Number(x.logouts)}</td><td data-etiqueta="Último ingreso">${fechaCelda(x.ultimo_acceso)}</td></tr>`).join('')
      || '<tr><td colspan="5" class="vacio">Sin sesiones en el período.</td></tr>';
    $('#detalle').innerHTML = r.detalle.map((x) => `<tr><td data-etiqueta="Fecha">${fechaCelda(x.fecha)}</td>
      <td data-etiqueta="Usuario"><span class="recorte" title="${esc(x.nombre_usuario)}">${esc(x.nombre_usuario)}</span></td><td data-etiqueta="Evento">${x.tipo === 'login' ? 'Ingreso' : 'Cierre'}</td>
      <td data-etiqueta="Resultado">${x.exito ? chip('ok') : '<span class="chip chip-falla">Rechazado</span>'}</td><td data-etiqueta="IP"><span class="recorte">${esc(x.ip ?? '')}</span></td></tr>`).join('')
      || '<tr><td colspan="5" class="vacio">Sin eventos en el período.</td></tr>';
    $('#truncado').classList.toggle('oculto', !r.truncado);
  } catch (err) { mostrar('#msg', err.message); }
}

// Descarga el Excel con fetch: si el servidor responde un error, se muestra en pantalla en vez de bajar un archivo roto.
async function descargar(e) {
  e.preventDefault();
  const enlace = e.currentTarget;
  if (enlace.getAttribute('href') === '#') return;
  try {
    const r = await fetch(enlace.href, { credentials: 'same-origin' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Error ${r.status}`);
    const nombre = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'auditoria.xlsx';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) { mostrar('#msg', err.message); }
}
$('#excelDoc').onclick = descargar;
$('#excelSes').onclick = descargar;

$('#formDoc').onsubmit = (e) => { e.preventDefault(); ocultar('#msg'); traza(); };
$('#formSes').onsubmit = (e) => { e.preventDefault(); ocultar('#msg'); sesiones(); };
$('#doc').onchange = actualizarEnlaces;
$('#desde').onchange = actualizarEnlaces;
$('#hasta').onchange = actualizarEnlaces;
traza(); sesiones();
