import { $, api, esc, iniciarPantalla } from '../comun.js';
await iniciarPantalla('REP_VER');
const COLORES = ['#4B2E83', '#2E6B4F', '#C99A3B', '#9B2C2C', '#4A5563', '#1B7A8C'];
const num = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 });
const svg = (tag, attrs, txt = '') => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}>${txt}</${tag}>`;

const r1 = await api('GET', '/reportes/tiempos');
const meses = [...new Set(r1.map((x) => x.mes))], tipos = [...new Set(r1.map((x) => x.tipo))];
const W = 760, H = 300, m = { l: 48, r: 70, t: 16, b: 34 };
const maxY = Math.max(60, ...r1.map((x) => x.horas_promedio)) * 1.1;
const x = (i) => m.l + (meses.length <= 1 ? (W - m.l - m.r) / 2 : (i * (W - m.l - m.r)) / (meses.length - 1));
const y = (v) => H - m.b - (v / maxY) * (H - m.t - m.b);
let g = '';
for (let v = 0; v <= maxY; v += 20) g += svg('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: '#E4E6E1' }) + svg('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, v);
g += svg('line', { x1: m.l, x2: W - m.r, y1: y(48), y2: y(48), stroke: '#1B2430', 'stroke-dasharray': '4 4' }) + svg('text', { x: W - m.r + 6, y: y(48) + 4 }, 'meta 48 h');
meses.forEach((mes, i) => { g += svg('text', { x: x(i), y: H - 10, 'text-anchor': 'middle' }, mes); });
tipos.forEach((t, k) => {
  const pts = meses.map((mes, i) => [i, r1.find((z) => z.mes === mes && z.tipo === t)]).filter(([, z]) => z);
  g += svg('polyline', { points: pts.map(([i, z]) => `${x(i)},${y(z.horas_promedio)}`).join(' '), fill: 'none', stroke: COLORES[k % 6], 'stroke-width': 2.5 });
  pts.forEach(([i, z]) => { g += svg('circle', { cx: x(i), cy: y(z.horas_promedio), r: 4, fill: '#fff', stroke: COLORES[k % 6], 'stroke-width': 2 }, `<title>${esc(t)} ${z.mes}: ${num(z.horas_promedio)} h</title>`); });
});
$('#g1').innerHTML = r1.length ? g : svg('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle' }, 'Todavía no hay documentos completos.');
$('#ley1').innerHTML = tipos.map((t, k) => `<span class="c-${k % 6}">${esc(t)}</span>`).join('');
$('#t1').innerHTML = r1.map((z) => `<tr><td>${z.mes}</td><td>${esc(z.tipo)}</td><td class="num">${z.documentos}</td><td class="num">${num(z.horas_promedio)}</td></tr>`).join('');

const r2 = await api('GET', '/reportes/resultados');
const H2 = 260, b = { l: 110, r: 80, t: 14, b: 20 }, maxX = Math.max(1, ...r2.map((z) => z.total));
const fila = (H2 - b.t - b.b) / Math.max(1, r2.length);
let h = '';
r2.forEach((z, i) => {
  let acum = 0;
  const yy = b.t + i * fila + fila * 0.2, alto = fila * 0.6;
  h += svg('text', { x: b.l - 10, y: yy + alto / 2 + 4, 'text-anchor': 'end' }, esc(z.usuario));
  [['completados', '#2E6B4F'], ['en_firma', '#4B2E83'], ['rechazados', '#C99A3B'], ['bloqueados', '#9B2C2C']].forEach(([k, c]) => {
    const ancho = (z[k] / maxX) * (760 - b.l - b.r);
    if (ancho > 0) h += svg('rect', { x: b.l + acum, y: yy, width: ancho, height: alto, fill: c }, `<title>${k}: ${z[k]}</title>`);
    acum += ancho;
  });
  h += svg('text', { x: b.l + acum + 8, y: yy + alto / 2 + 4 }, `${num(z.tasa_exito)}%`);
});
$('#g2').innerHTML = r2.length ? h : svg('text', { x: 380, y: 130, 'text-anchor': 'middle' }, 'Todavía no hay documentos enviados.');
$('#t2').innerHTML = r2.map((z) => `<tr><td>${esc(z.usuario)}</td><td class="num">${z.total}</td><td class="num">${z.completados}</td><td class="num">${z.rechazados}</td><td class="num">${z.bloqueados}</td><td class="num">${num(z.tasa_exito)}%</td></tr>`).join('');
