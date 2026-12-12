// Funciones compartidas por las pantallas de FirmAuth.
const SWA = window.SimpleWebAuthnBrowser;

export const $ = (s, raiz = document) => raiz.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fecha = (d) => (d ? new Date(d).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export const parametro = (n) => new URLSearchParams(location.search).get(n);

const ETIQUETAS = { Borrador: 'Borrador', EnFirma: 'En firma', Completo: 'Completo', Rechazado: 'Rechazado', Bloqueado: 'Bloqueado',
  pendiente: 'Pendiente', firmado: 'Firmado', rechazado: 'Rechazó', vencido: 'Vencido', ok: 'Correcto', falla: 'Alterado' };
export const chip = (e) => `<span class="chip chip-${esc(e)}">${esc(ETIQUETAS[e] ?? e)}</span>`;

export async function api(metodo, ruta, cuerpo) {
  const r = await fetch(`/api${ruta}`, { method: metodo, credentials: 'same-origin',
    headers: cuerpo ? { 'content-type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const tipo = r.headers.get('content-type') ?? '';
  const datos = tipo.includes('json') ? await r.json() : await r.blob();
  if (!r.ok) throw Object.assign(new Error(datos?.error ?? `Error ${r.status}`), { estado: r.status });
  return datos;
}

export function mostrar(contenedor, texto, tipo = 'error') {
  const el = typeof contenedor === 'string' ? $(contenedor) : contenedor;
  el.className = `mensaje ${tipo}`;
  el.textContent = texto;
  el.classList.remove('oculto');
}
export const ocultar = (s) => $(s).classList.add('oculto');

export function soportaPasskeys() { return SWA?.browserSupportsWebAuthn?.() ?? false; }
const motivoPasskey = (e) => (e?.name === 'NotAllowedError' ? 'Se canceló la operación o venció el tiempo. Probá de nuevo.' : e.message);

export async function registrarPasskey(rutaOpciones, rutaVerificar) {
  const opciones = await api('POST', rutaOpciones);
  let respuesta;
  try { respuesta = await SWA.startRegistration({ optionsJSON: opciones }); } catch (e) { throw new Error(motivoPasskey(e), { cause: e }); }
  return api('POST', rutaVerificar, { response: respuesta });
}
export async function usarPasskey(rutaOpciones, cuerpoOpciones, rutaVerificar, extra = {}) {
  const opciones = await api('POST', rutaOpciones, cuerpoOpciones);
  let respuesta;
  try { respuesta = await SWA.startAuthentication({ optionsJSON: opciones }); } catch (e) { throw new Error(motivoPasskey(e), { cause: e }); }
  return api('POST', rutaVerificar, { response: respuesta, ...extra });
}

export function base64DeArchivo(archivo) {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onload = () => ok(String(lector.result).split(',')[1]);
    lector.onerror = () => mal(new Error('No se pudo leer el archivo'));
    lector.readAsDataURL(archivo);
  });
}
export async function huellaDeArchivo(archivo) {
  const h = await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const autenticador = (t) => ({ singleDevice: 'Solo en un dispositivo', multiDevice: 'Sincronizada' }[t] ?? t ?? '—');
export const huellaCorta = (h) => `${h.slice(0, 8)}…${h.slice(-8)}`;
export const selloHTML = (hash, titulo = 'Huella SHA-256') =>
  `<div class="sello" role="img" aria-label="${esc(titulo)}: ${esc(hash)}"><div><strong>${esc(titulo)}</strong><span class="mono">${esc(hash.slice(0, 16))}<br>${esc(hash.slice(16, 32))}<br>${esc(hash.slice(32, 48))}<br>${esc(hash.slice(48))}</span></div></div>`;

const MENU = [
  ['panel.html', 'Documentos', 'DOC_CARGAR'], ['reportes.html', 'Reportes', 'REP_VER'], ['auditoria.html', 'Auditoría', 'AUD_VER'],
  ['usuarios.html', 'Usuarios', 'SEG_USUARIOS'], ['grupos.html', 'Grupos', 'SEG_GRUPOS'],
];

// Verifica la sesión, arma el menú según los permisos y devuelve { usuario, permisos }.
export async function iniciarPantalla(permiso) {
  let sesion;
  try { sesion = await api('GET', '/sesion'); } catch { location.href = '/'; return new Promise(() => {}); }
  const actual = location.pathname.split('/').pop();
  const items = MENU.filter(([, , p]) => sesion.permisos.includes(p))
    .map(([href, texto]) => `<a class="item" href="${href}"${href === actual ? ' aria-current="page"' : ''}>${texto}</a>`).join('');
  document.body.insertAdjacentHTML('afterbegin', `<header class="barra"><nav aria-label="Principal">
    <a class="marca" href="panel.html">FirmAuth</a>${items}
    <span class="usuario"><a class="item" href="cuenta.html"${actual === 'cuenta.html' ? ' aria-current="page"' : ''}>${esc(sesion.usuario.nombre)}</a>
    <button class="chico" id="salir" type="button">Cerrar sesión</button></span></nav></header>`);
  $('#salir').onclick = async () => { await api('POST', '/sesion/cerrar'); location.href = '/'; };
  if (permiso && !sesion.permisos.includes(permiso)) {
    $('main').innerHTML = '<h1>Sin acceso</h1><p class="bajada">Tu usuario no tiene permiso para esta pantalla. Pedíselo a un administrador.</p>';
    return new Promise(() => {});
  }
  return sesion;
}
