import { $, api, esc, fecha, mostrar, ocultar, parametro, iniciarPantalla } from '../comun.js';
await iniciarPantalla('REP_VER');

const C = { violeta: '#4B2E83', verde: '#1F6B4A', dorado: '#C99A3B', rojo: '#A12B2B', gris: '#565A70', linea: '#E4E6E1', tinta: '#1B2430' };
const META = 48;
const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 }));
const svg = (tag, attrs, txt = '') => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>${txt}</${tag}>`;
const vacio = (w, h) => svg('text', { x: w / 2, y: h / 2, 'text-anchor': 'middle' }, 'Sin datos en el período');
// Tope "redondo" para el eje: 1, 2, 5, 10, 20, 50…
function tope(max) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= max);
}

// ---------- KPIs ----------
function tarjeta(titulo, valor, unidad = '', nota = '', alerta = false) {
  return `<div class="kpi"><h3>${esc(titulo)}</h3><span class="kpi-valor">${valor}${valor !== '—' && unidad ? `<small>${unidad}</small>` : ''}</span>${nota ? `<span class="kpi-nota${alerta ? ' alerta' : ''}">${nota}</span>` : ''}</div>`;
}
function kpis(k) {
  $('#kpis').innerHTML = [
    tarjeta('Documentos enviados', num(k.enviados)),
    tarjeta('Firmas realizadas', num(k.firmas)),
    tarjeta('Tasa de éxito', num(k.tasaExito), '%', 'Sobre circuitos terminados'),
    tarjeta('Tiempo mediano hasta completar', num(k.medianaHoras), ' h', 'Desde el envío hasta la última firma'),
    tarjeta('Completados en 48 h o menos', num(k.dentro48), '%', 'Meta del proyecto: 48 h'),
    tarjeta('En firma ahora', num(k.enFirma), '', k.porVencer ? `${k.porVencer} vence${k.porVencer === 1 ? '' : 'n'} en las próximas 48 h` : 'Ninguno vence en 48 h', k.porVencer > 0),
  ].join('');
}

// Ancho real del gráfico en pantalla (entre 300 y 760): así el texto conserva su tamaño también en celular.
const anchoDe = (el) => Math.round(Math.min(760, Math.max(300, el.getBoundingClientRect().width || 760)));

// ---------- Firmas por semana (barras verticales) ----------
function semanas(datos) {
  const W = anchoDe($('#gSemanas')), H = 240, m = { l: 40, r: 16, t: 18, b: 30 };
  $('#gSemanas').setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!datos.length || datos.every((d) => !d.firmas)) { $('#gSemanas').innerHTML = vacio(W, H); return; }
  const maxY = tope(Math.max(...datos.map((d) => d.firmas)));
  const ancho = (W - m.l - m.r) / datos.length;
  const y = (v) => H - m.b - (v / maxY) * (H - m.t - m.b);
  let g = '';
  // Divisiones enteras: 1→1, 2→2, 5→5, 10→5, 20→4, 50→5, 100→5, 200→4…
  const pasos = maxY <= 5 ? maxY : String(maxY)[0] === '2' ? 4 : 5;
  for (let i = 0; i <= pasos; i++) {
    const v = (maxY * i) / pasos;
    g += svg('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: C.linea }) + svg('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, num(v));
  }
  const cada = Math.ceil(datos.length / Math.max(3, Math.floor(W / 76)));   // una fecha cada ~76 px
  datos.forEach((d, i) => {
    const x = m.l + i * ancho + ancho * 0.15, w = ancho * 0.7;
    const [, mes, dia] = d.semana.split('-');
    if (d.firmas) g += svg('rect', { x, y: y(d.firmas), width: w, height: H - m.b - y(d.firmas), fill: C.violeta, rx: 2 }, `<title>Semana del ${dia}/${mes}: ${d.firmas} firmas</title>`);
    if (d.firmas && ancho >= 20) g += svg('text', { x: x + w / 2, y: y(d.firmas) - 4, 'text-anchor': 'middle' }, d.firmas);
    if (i % cada === 0) g += svg('text', { x: x + w / 2, y: H - 10, 'text-anchor': 'middle' }, `${dia}/${mes}`);
  });
  $('#gSemanas').innerHTML = g;
}

// ---------- Resultado de los enviados (barras horizontales) ----------
function embudo(e) {
  const W = 370, H = 230, l = 92, r = 78;
  if (!e.enviados) { $('#gEmbudo').innerHTML = vacio(W, H); return; }
  const filas = [['Enviados', e.enviados, C.gris], ['Completados', e.completados, C.verde], ['En firma', e.enFirma, C.violeta], ['Rechazados', e.rechazados, C.dorado], ['Bloqueados', e.bloqueados, C.rojo]];
  const alto = (H - 20) / filas.length;
  $('#gEmbudo').innerHTML = filas.map(([t, v, c], i) => {
    const y = 10 + i * alto, w = (v / e.enviados) * (W - l - r);
    const pct = i ? ` (${num((100 * v) / e.enviados)}%)` : '';
    return svg('text', { x: l - 8, y: y + alto / 2 + 4, 'text-anchor': 'end' }, t)
      + (w > 0 ? svg('rect', { x: l, y: y + alto * 0.2, width: w, height: alto * 0.6, fill: c, rx: 2 }, `<title>${t}: ${v}${pct}</title>`) : '')
      + svg('text', { x: l + w + 6, y: y + alto / 2 + 4 }, `${v}${pct}`);
  }).join('');
}

// ---------- Tiempo hasta completar por tipo (mediana, con meta) ----------
function tipos(datos) {
  const W = 370, H = 230, l = 92, r = 64, t = 10, b = 22;
  if (!datos.length) { $('#gTipos').innerHTML = vacio(W, H); return; }
  const maxX = tope(Math.max(META * 1.2, ...datos.map((d) => d.medianaHoras)));
  const x = (v) => l + (v / maxX) * (W - l - r);
  const alto = (H - t - b) / datos.length;
  // Si la barra es larga, la etiqueta va adentro (en blanco) para no salirse del gráfico.
  const etiquetaBarra = (fin, yy, texto) => (fin - l > (W - l - r) * 0.6
    ? svg('text', { x: fin - 6, y: yy, 'text-anchor': 'end', class: 'adentro' }, texto)
    // Fondo blanco (ancho aproximado a 12 px de fuente) para que la línea de la meta no cruce el texto.
    : svg('rect', { x: fin + 3, y: yy - 13, width: texto.length * 6.4 + 6, height: 17, fill: '#fff' }) + svg('text', { x: fin + 6, y: yy }, texto));
  let g = svg('line', { x1: x(META), x2: x(META), y1: t, y2: H - b, stroke: C.tinta, 'stroke-dasharray': '4 4' });
  g += datos.map((d, i) => {
    const y = t + i * alto, fuera = d.medianaHoras > META;
    return svg('text', { x: l - 8, y: y + alto / 2 + 4, 'text-anchor': 'end' }, esc(d.tipo))
      + svg('rect', { x: l, y: y + alto * 0.2, width: Math.max(1, x(d.medianaHoras) - l), height: alto * 0.6, fill: fuera ? C.rojo : C.verde, rx: 2 },
        `<title>${esc(d.tipo)}: mediana ${num(d.medianaHoras)} h, promedio ${num(d.promedioHoras)} h, ${d.documentos} documentos, ${num(d.dentro48)}% en 48 h o menos</title>`)
      + etiquetaBarra(x(d.medianaHoras), y + alto / 2 + 4, `${num(d.medianaHoras)} h · n=${d.documentos}`);
  }).join('');
  g += svg('text',{ x: x(META), y: H - 6, 'text-anchor': 'middle' }, 'meta 48 h');
  $('#gTipos').innerHTML = g;
}

// ---------- Resultado por usuario (barras apiladas) ----------
function usuarios(datos) {
  const W = anchoDe($('#gUsuarios')), angosto = W < 500;
  const l = angosto ? 84 : 120, r = angosto ? 52 : 90, fila = 38, H = Math.max(120, 20 + datos.length * fila);
  $('#gUsuarios').setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!datos.length) {
    $('#gUsuarios').innerHTML = vacio(W, H);
    $('#tUsuarios').innerHTML = '<tr><td colspan="7" class="vacio">Sin documentos enviados en el período.</td></tr>';
    return;
  }
  const maxX = Math.max(...datos.map((d) => d.total));
  const partes = [['completados', C.verde, 'Completados'], ['enFirma', C.violeta, 'En firma'], ['rechazados', C.dorado, 'Rechazados'], ['bloqueados', C.rojo, 'Bloqueados']];
  $('#gUsuarios').innerHTML = datos.map((d, i) => {
    const y = 10 + i * fila, alto = fila * 0.6;
    let acum = 0, g = svg('text', { x: l - 10, y: y + alto / 2 + 4, 'text-anchor': 'end' }, esc(d.usuario));
    for (const [k, c, t] of partes) {
      const w = (d[k] / maxX) * (W - l - r);
      if (w > 0) g += svg('rect', { x: l + acum, y, width: w, height: alto, fill: c }, `<title>${esc(d.usuario)} · ${t}: ${d[k]}</title>`);
      acum += w;
    }
    return g + svg('text', { x: l + acum + 8, y: y + alto / 2 + 4 }, d.tasaExito === null ? '—' : `${num(d.tasaExito)}%`);
  }).join('');
  $('#tUsuarios').innerHTML = datos.map((d) => `<tr><td data-etiqueta="Usuario"><span class="recorte" title="${esc(d.usuario)}">${esc(d.usuario)}</span></td>
    <td class="num" data-etiqueta="Enviados">${d.total}</td><td class="num" data-etiqueta="Completados">${d.completados}</td>
    <td class="num" data-etiqueta="En firma">${d.enFirma}</td><td class="num" data-etiqueta="Rechazados">${d.rechazados}</td><td class="num" data-etiqueta="Bloqueados">${d.bloqueados}</td>
    <td class="num" data-etiqueta="Tasa de éxito">${d.tasaExito === null ? '—' : `${num(d.tasaExito)}%`}</td></tr>`).join('');
}
// Fecha y hora en dos partes que no se cortan por la mitad.
const fechaCelda = (d) => (d ? fecha(d).split(', ').map((p) => `<span class="nowrap">${esc(p)}</span>`).join(' ') : '—');
// Hasta 3 días se muestra en horas; desde ahí, en días.
const demora = (h) => (h < 72 ? `${num(h)} h` : `${num(Math.floor(h / 24))} días`);
function demorados(datos) {
  $('#tDemorados').innerHTML = datos.length ? datos.map((d) => `<tr>
    <td data-etiqueta="Documento"><a class="recorte" href="detalle.html?id=${d.id}" title="${esc(d.titulo)}">${esc(d.titulo)}</a></td>
    <td data-etiqueta="Tipo"><span class="recorte">${esc(d.tipo)}</span></td><td data-etiqueta="Usuario"><span class="recorte">${esc(d.usuario)}</span></td>
    <td data-etiqueta="Enviado">${fechaCelda(d.enviado_en)}</td><td class="num" data-etiqueta="En firma hace" title="${num(d.horas)} horas">${demora(d.horas)}</td>
    <td class="num" data-etiqueta="Pendientes">${d.pendientes}</td><td data-etiqueta="Próximo vencimiento">${fechaCelda(d.proximo_vencimiento)}</td></tr>`).join('')
    : '<tr><td colspan="7" class="vacio">No hay documentos demorados.</td></tr>';
}

// ---------- Carga y período ----------
let ultimo = null;
// Al cambiar el ancho de la ventana se vuelven a dibujar los gráficos anchos con los datos ya cargados.
let pendienteRedibujo = 0;
window.addEventListener('resize', () => {
  cancelAnimationFrame(pendienteRedibujo);
  pendienteRedibujo = requestAnimationFrame(() => { if (ultimo) { semanas(ultimo.firmasPorSemana); usuarios(ultimo.porUsuario); } });
});
async function cargar(periodo) {
  document.querySelectorAll('.periodos button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.periodo === periodo)));
  history.replaceState(null, '', `?periodo=${periodo}`);
  $('#excel').href = `/api/reportes/tablero/excel?periodo=${periodo}`;
  ocultar('#msg');
  try {
    const t = await api('GET', `/reportes/tablero?periodo=${periodo}`);
    ultimo = t;
    $('#rango').textContent = `Desde el ${new Date(t.desde).toLocaleDateString('es-AR')} hasta hoy.`;
    kpis(t.kpis); semanas(t.firmasPorSemana); embudo(t.embudo); tipos(t.tiempoPorTipo); usuarios(t.porUsuario); demorados(t.demorados);
  } catch (err) { mostrar('#msg', err.message); }
}
document.querySelectorAll('.periodos button').forEach((b) => { b.onclick = () => cargar(b.dataset.periodo); });

$('#excel').onclick = async (e) => {
  e.preventDefault();
  try {
    const r = await fetch($('#excel').href, { credentials: 'same-origin' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Error ${r.status}`);
    const nombre = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'reportes.xlsx';
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) { mostrar('#msg', err.message); }
};

cargar(['30', '90', '365'].includes(parametro('periodo')) ? parametro('periodo') : '90');
