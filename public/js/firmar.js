import { $, api, esc, mostrar, parametro, registrarPasskey, usarPasskey, soportaPasskeys, selloHTML } from '../comun.js';
const t = encodeURIComponent(parametro('t') ?? '');
async function cargar() {
  const { documento: d, firmante: f, tienePasskey } = await api('GET', `/firma/${t}`);
  $('#contenido').classList.remove('oculto');
  $('#invita').textContent = `${d.organizacion} te invita a firmar`;
  $('#titulo').textContent = d.titulo;
  $('#sello').innerHTML = selloHTML(d.hash);
  $('#datos').innerHTML = `<dt>Firmante</dt><dd>${esc(f.nombre)}</dd><dt>Orden</dt><dd>${f.orden} de ${f.total}</dd>`;
  $('#visor').src = `/api/firma/${t}/archivo`; for (const id of ['#abrir', '#abrirMovil']) Object.assign($(id), { href: `/api/firma/${t}/archivo`, target: '_blank', rel: 'noopener' });
  const puedeFirmar = f.estado === 'pendiente' && d.estado === 'EnFirma' && !f.vencido;
  $('#acciones').classList.toggle('oculto', !puedeFirmar);
  $('#acciones').dataset.passkey = tienePasskey ? '1' : '0';
  if (d.estado === 'Completo') mostrar('#msg', 'Todas las partes firmaron. Podés descargar tu copia del documento.', 'ok');
  else if (f.estado === 'firmado') mostrar('#msg', 'Ya firmaste. Falta que firmen las demás partes.', 'ok');
  else if (f.estado === 'rechazado' || d.estado === 'Rechazado') mostrar('#msg', 'El documento fue rechazado y no admite más firmas.', 'info');
  else if (d.estado === 'Bloqueado') mostrar('#msg', 'El documento fue modificado después de enviarse y quedó bloqueado por seguridad.');
  else if (f.vencido || f.estado === 'vencido') mostrar('#msg', 'La invitación venció. Pedile a quien te la envió que la reenvíe.', 'info');
  else if (!soportaPasskeys()) mostrar('#msg', 'Este navegador no admite passkeys. Abrí el enlace en el celular o en una versión actual de Chrome, Safari, Edge o Firefox.');
}
$('#firmar').onclick = async () => {
  $('#firmar').disabled = true;
  try {
    if ($('#acciones').dataset.passkey !== '1') {
      mostrar('#msg', 'Primero vamos a crear tu passkey para este documento.', 'info');
      await registrarPasskey(`/firma/${t}/passkey/opciones`, `/firma/${t}/passkey/verificar`);
    }
    mostrar('#msg', 'Ahora confirmá la firma con tu huella, rostro o PIN.', 'info');
    await usarPasskey(`/firma/${t}/opciones`, undefined, `/firma/${t}/firmar`);
    await cargar();
    mostrar('#msg', 'Listo: el documento quedó firmado.', 'ok');
  } catch (err) { mostrar('#msg', err.message); await cargar().catch(() => {}); }
  $('#firmar').disabled = false;
};
$('#mostrarRechazo').onclick = () => $('#rechazo').classList.toggle('oculto');
$('#rechazo').onsubmit = async (e) => {
  e.preventDefault();
  try { await api('POST', `/firma/${t}/rechazar`, { motivo: $('#motivo').value.trim() }); await cargar(); }
  catch (err) { mostrar('#msg', err.message); }
};
cargar().catch((err) => mostrar('#msg', err.message));
