// Indicadores del tablero de reportes, calculados a partir de filas ya filtradas por organización.
import { ErrorHttp } from '../../app/errores.js';

export const PERIODOS = { 30: 30, 90: 90, 365: 365 };
export const META_HORAS = 48;
const HORA = 3.6e6;
const DIA = 864e5;

export function periodoDesde(periodo, ahora = new Date()) {
  const clave = periodo ?? '90';
  if (!Object.hasOwn(PERIODOS, clave)) throw new ErrorHttp(400, 'El período debe ser 30, 90 o 365 días');
  return new Date(ahora.getTime() - PERIODOS[clave] * DIA);
}

const redondear = (n) => Math.round(n * 10) / 10;
const porcentaje = (parte, total) => (total ? redondear((100 * parte) / total) : null);
const tasa = (c) => porcentaje(c.completados, c.completados + c.rechazados + c.bloqueados);
function mediana(valores) {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b), m = Math.floor(v.length / 2);
  return redondear(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
}
const horasEntre = (a, b) => (new Date(b) - new Date(a)) / HORA;

// Lunes de la semana de una fecha, en hora local del servidor, como 'YYYY-MM-DD'.
function lunes(fecha) {
  const d = new Date(fecha);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
// Las firmas se piden desde el lunes de la semana de `desde`, para que la primera barra no quede incompleta.
export const inicioSemanas = (desde) => lunes(desde);
const clave = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const ESTADOS = { Completo: 'completados', EnFirma: 'enFirma', Rechazado: 'rechazados', Bloqueado: 'bloqueados' };
const contadores = () => ({ total: 0, completados: 0, enFirma: 0, rechazados: 0, bloqueados: 0 });

export function armarTablero({ documentos, firmas, desde, ahora = new Date() }) {
  const enviados = documentos.filter((d) => d.enviado_en && new Date(d.enviado_en) >= desde);
  const completados = documentos.filter((d) => d.estado === 'Completo' && d.completado_en && d.enviado_en && new Date(d.completado_en) >= desde);
  const horasCompletados = completados.map((d) => horasEntre(d.enviado_en, d.completado_en));
  const enFirma = documentos.filter((d) => d.estado === 'EnFirma');
  const limiteVence = ahora.getTime() + META_HORAS * HORA;

  const total = contadores();
  const usuarios = new Map();
  for (const d of enviados) {
    const k = ESTADOS[d.estado];
    if (!usuarios.has(d.usuario)) usuarios.set(d.usuario, { usuario: d.usuario, ...contadores() });
    for (const c of [total, usuarios.get(d.usuario)]) { c.total++; if (k) c[k]++; }
  }

  const semanas = new Map();
  for (let s = lunes(desde); s <= ahora; s.setDate(s.getDate() + 7)) semanas.set(clave(s), 0);
  for (const f of firmas) {
    const k = clave(lunes(f.firmado_en));
    if (semanas.has(k)) semanas.set(k, semanas.get(k) + 1);
  }

  const tipos = new Map();
  completados.forEach((d, i) => tipos.set(d.tipo, [...(tipos.get(d.tipo) ?? []), horasCompletados[i]]));

  return {
    kpis: {
      enviados: enviados.length,
      firmas: firmas.filter((f) => new Date(f.firmado_en) >= desde).length,
      tasaExito: tasa(total),
      medianaHoras: mediana(horasCompletados),
      dentro48: porcentaje(horasCompletados.filter((h) => h <= META_HORAS).length, horasCompletados.length),
      enFirma: enFirma.length,
      porVencer: enFirma.filter((d) => d.proximo_vencimiento && new Date(d.proximo_vencimiento) >= ahora && new Date(d.proximo_vencimiento) <= limiteVence).length,
    },
    firmasPorSemana: [...semanas].map(([semana, n]) => ({ semana, firmas: n })),
    embudo: { enviados: total.total, completados: total.completados, enFirma: total.enFirma, rechazados: total.rechazados, bloqueados: total.bloqueados },
    tiempoPorTipo: [...tipos].map(([tipo, h]) => ({
      tipo, documentos: h.length, medianaHoras: mediana(h), promedioHoras: redondear(h.reduce((a, b) => a + b, 0) / h.length),
      dentro48: porcentaje(h.filter((x) => x <= META_HORAS).length, h.length),
    })).sort((a, b) => b.medianaHoras - a.medianaHoras),
    porUsuario: [...usuarios.values()].map((u) => ({ ...u, tasaExito: tasa(u) })).sort((a, b) => b.total - a.total),
    demorados: enFirma
      .filter((d) => d.enviado_en && horasEntre(d.enviado_en, ahora) > META_HORAS)
      .map((d) => ({ id: d.id, titulo: d.titulo, tipo: d.tipo, usuario: d.usuario, enviado_en: d.enviado_en,
        horas: redondear(horasEntre(d.enviado_en, ahora)), pendientes: d.pendientes, proximo_vencimiento: d.proximo_vencimiento }))
      .sort((a, b) => b.horas - a.horas).slice(0, 20),
  };
}
