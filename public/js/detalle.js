import { $, api, esc, fecha, chip, mostrar, parametro, iniciarPantalla, selloHTML, autenticador } from '../comun.js';
const { permisos } = await iniciarPantalla('DOC_CARGAR');
const id = parametro('id');
const EVENTOS = { carga: 'Carga del documento', envio: 'Envío a firma', firma: 'Firma', completo: 'Documento completo', rechazo: 'Rechazo',
  incidente: 'Incidente de seguridad', reenvio: 'Reenvío de invitación', emision: 'Emisión de certificado' };
async function cargar() {
  const { documento: d, firmantes, eventos, integridad, certificados } = await api('GET', `/documentos/${id}`);
  document.title = `${d.titulo} · FirmAuth`;
  const botones = [`<a class="boton" href="/api/documentos/${d.id}/archivo" target="_blank" rel="noopener">Ver PDF</a>`];
  if (d.estado === 'Borrador' && permisos.includes('DOC_ENVIAR')) botones.unshift('<button class="principal" id="enviar">Enviar a firma</button>');
  if (d.estado === 'Completo' && permisos.includes('EVI_EMITIR')) botones.unshift('<button class="principal" id="emitir">Emitir certificado de evidencia</button>');
  if (permisos.includes('AUD_VER')) botones.push(`<a class="boton" href="auditoria.html?doc=${d.id}">Ver trazabilidad</a>`);
  $('#cabecera').innerHTML = `<div class="ficha">${selloHTML(d.hash)}
    <div class="flex-ancho"><div class="encabezado"><h1>${esc(d.titulo)}</h1>${chip(d.estado)}</div>
    <dl><dt>Tipo</dt><dd>${esc(d.tipo)}</dd><dt>Orden de firma</dt><dd>${d.ordenSecuencial ? 'Uno después de otro' : 'Todos a la vez'}</dd>
    <dt>Cargado</dt><dd>${fecha(d.creadoEn)}</dd><dt>Enviado</dt><dd>${fecha(d.enviadoEn)}</dd><dt>Completado</dt><dd>${fecha(d.completadoEn)}</dd>
    ${d.motivoRechazo ? `<dt>Motivo del rechazo</dt><dd>${esc(d.motivoRechazo)}</dd>` : ''}</dl>
    <div class="acciones">${botones.join('')}</div></div></div>
    ${d.estado === 'Bloqueado' ? '<div class="mensaje error">El archivo cambió después del envío. Por seguridad el documento quedó bloqueado y no admite firmas.</div>' : ''}`;
  const reenviar = permisos.includes('DOC_ENVIAR') && d.estado === 'EnFirma';
  $('#firmantes').innerHTML = firmantes.map((f) => `<tr><td>${f.orden}</td><td>${esc(f.nombre)}<br><span class="ayuda">${esc(f.email)}</span></td>
    <td>${chip(f.estado)}</td><td>${fecha(f.vence_en)}</td><td>${fecha(f.firmado_en)}</td><td>${esc(autenticador(f.tipo_dispositivo))}</td>
    <td>${reenviar && (f.estado === 'vencido' || (f.estado === 'pendiente' && f.invitado_en)) ? `<button class="chico" data-reenviar="${f.id}">Reenviar invitación</button>` : ''}</td></tr>`).join('');
  $('#integridad').innerHTML = integridad.integra ? `${chip('ok')} Historial íntegro: cada evento contiene el hash del anterior.` : `${chip('falla')} El historial fue alterado en el evento ${integridad.indiceRoto + 1}.`;
  $('#eventos').innerHTML = eventos.length ? eventos.map((e) => `<tr><td>${fecha(e.fecha)}</td><td>${esc(EVENTOS[e.tipo] ?? e.tipo)}${e.detalle?.motivo ? `: ${esc(e.detalle.motivo)}` : ''}</td>
    <td>${esc(e.detalle?.actor ?? '')}</td><td class="mono">${esc(e.hash.slice(0, 12))}…</td></tr>`).join('') : '<tr><td colspan="4" class="vacio">Sin eventos.</td></tr>';
  $('#bloqueCert').classList.toggle('oculto', !certificados.length);
  $('#certificados').innerHTML = certificados.map((c) => `<tr><td>${fecha(c.emitido_en)}</td><td class="mono">${esc(c.hash_dossier)}</td>
    <td><a href="/api/certificados/${c.id}.pdf">PDF</a> · <a href="/api/certificados/${c.id}.json">Archivo verificable</a></td></tr>`).join('');
  $('#enviar')?.addEventListener('click', () => accion(`/documentos/${d.id}/enviar`, 'Enviado: el primer firmante ya recibió la invitación.'));
  $('#emitir')?.addEventListener('click', () => accion(`/documentos/${d.id}/certificado`, 'Certificado emitido. Descargalo desde la lista.'));
}
async function accion(ruta, ok, cuerpo) {
  try { await api('POST', ruta, cuerpo); await cargar(); mostrar('#msg', ok, 'ok'); }
  catch (err) { mostrar('#msg', err.message); }
}
$('#firmantes').onclick = (e) => { const fid = e.target.dataset.reenviar; if (fid) accion(`/documentos/${id}/firmantes/${fid}/reenviar`, 'Invitación reenviada.', { diasVencimiento: 7 }); };
cargar().catch((err) => mostrar('#msg', err.message));
