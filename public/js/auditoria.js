import { $, api, esc, fecha, chip, mostrar, parametro, iniciarPantalla } from '../comun.js';
await iniciarPantalla('AUD_VER');
const OP = { I: 'Alta', U: 'Modificación', D: 'Baja' };
const docs = await api('GET', '/documentos').catch(() => []);
$('#doc').innerHTML = docs.map((d) => `<option value="${d.id}">${esc(d.titulo)} (${d.id})</option>`).join('');
if (parametro('doc')) $('#doc').value = parametro('doc');
async function traza() {
  if (!$('#doc').value) return;
  try {
    const r = await api('GET', `/auditoria/documentos/${$('#doc').value}`);
    $('#integridad').innerHTML = r.integridad.integra ? `${chip('ok')} Cadena de eventos íntegra (${r.eventos.length} eventos).` : `${chip('falla')} La cadena de eventos fue alterada.`;
    const filas = r.trazabilidad.filter((x) => !(x.operacion === 'I' && (x.valor_nuevo === null || ['id', 'documento_id', 'creado_en'].includes(x.campo))));
    $('#traza').innerHTML = filas.length ? filas.map((x) => `<tr><td class="nowrap">${fecha(x.fecha)}</td><td>${esc(x.usuario)}</td><td>${esc(x.tabla)} ${x.registro}</td><td>${OP[x.operacion]}</td><td>${esc(x.campo)}</td><td class="mono valor">${esc(x.valor_anterior ?? '')}</td><td class="mono valor">${esc(x.valor_nuevo ?? '')}</td></tr>`).join('')
      : '<tr><td colspan="7" class="vacio">Sin cambios registrados.</td></tr>';
  } catch (err) { mostrar('#msg', err.message); }
}
async function sesiones() {
  const q = new URLSearchParams();
  if ($('#desde').value) q.set('desde', $('#desde').value);
  if ($('#hasta').value) q.set('hasta', $('#hasta').value);
  const r = await api('GET', `/auditoria/sesiones?${q}`);
  $('#resumen').innerHTML = r.resumen.map((x) => `<tr><td>${esc(x.usuario)}</td><td class="num">${x.logins_exitosos}</td><td class="num">${x.logins_fallidos}</td>
    <td class="num">${x.logouts}</td><td>${fecha(x.ultimo_acceso)}</td></tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin sesiones en el período.</td></tr>';
  $('#detalle').innerHTML = r.detalle.map((x) => `<tr><td>${fecha(x.fecha)}</td><td>${esc(x.nombre_usuario)}</td><td>${x.tipo === 'login' ? 'Ingreso' : 'Cierre'}</td>
    <td>${x.exito ? chip('ok') : '<span class="chip chip-falla">Rechazado</span>'}</td><td>${esc(x.ip ?? '')}</td></tr>`).join('');
}
$('#formDoc').onsubmit = (e) => { e.preventDefault(); traza(); };
$('#formSes').onsubmit = (e) => { e.preventDefault(); sesiones(); };
traza(); sesiones();
