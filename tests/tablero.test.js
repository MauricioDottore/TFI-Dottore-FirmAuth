import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarTablero, periodoDesde, inicioSemanas } from '../src/servicios/tablero.js';

const ahora = new Date('2026-12-19T12:00:00-03:00');
const H = 3.6e6;
const haceH = (h) => new Date(ahora.getTime() - h * H);
const desde = new Date('2026-12-01T00:00:00-03:00');
const doc = (x) => ({ id: 1, titulo: 'D', tipo: 'Locación', estado: 'Completo', usuario: 'ana', enviado_en: haceH(200), completado_en: haceH(100), pendientes: 0, proximo_vencimiento: null, ...x });

test('UT-T1 sin datos no hay NaN', () => {
  const t = armarTablero({ documentos: [], firmas: [], desde, ahora });
  assert.equal(t.kpis.tasaExito, null);
  assert.equal(t.kpis.medianaHoras, null);
  assert.equal(t.kpis.dentro48, null);
  assert.equal(t.kpis.enviados, 0);
  assert.ok(t.firmasPorSemana.length > 0);
  assert.ok(t.firmasPorSemana.every((s) => s.firmas === 0));
  assert.deepEqual(t.porUsuario, []);
});

test('UT-T2 la tasa de éxito ignora los que están en firma', () => {
  const documentos = [doc({}), doc({}), doc({ estado: 'Rechazado', completado_en: null }),
    ...Array.from({ length: 5 }, () => doc({ estado: 'EnFirma', completado_en: null }))];
  const t = armarTablero({ documentos, firmas: [], desde, ahora });
  assert.equal(t.kpis.tasaExito, 66.7);
  assert.equal(t.kpis.enviados, 8);
  assert.equal(t.porUsuario[0].tasaExito, 66.7);
  assert.equal(t.porUsuario[0].enFirma, 5);
  assert.deepEqual(t.embudo, { enviados: 8, completados: 2, enFirma: 5, rechazados: 1, bloqueados: 0 });
});

test('UT-T3 mediana y dentro de 48 h', () => {
  const documentos = [10, 30, 100].map((h) => doc({ enviado_en: haceH(150), completado_en: haceH(150 - h) }));
  const t = armarTablero({ documentos, firmas: [], desde, ahora });
  assert.equal(t.kpis.medianaHoras, 30);
  assert.equal(t.kpis.dentro48, 66.7);
  assert.equal(t.tiempoPorTipo[0].tipo, 'Locación');
  assert.equal(t.tiempoPorTipo[0].documentos, 3);
  assert.equal(t.tiempoPorTipo[0].promedioHoras, 46.7);
});

test('UT-T4 firmas por semana agrupa por lunes y rellena con ceros', () => {
  const firmas = [{ firmado_en: new Date('2026-12-15T10:00:00-03:00') }, { firmado_en: new Date('2026-12-17T10:00:00-03:00') }];
  const t = armarTablero({ documentos: [], firmas, desde, ahora });
  const semana = (s) => t.firmasPorSemana.find((x) => x.semana === s);
  assert.equal(semana('2026-12-14').firmas, 2);
  assert.equal(semana('2026-12-07').firmas, 0);
  assert.equal(t.kpis.firmas, 2);
});

test('UT-T7 la primera semana no queda incompleta: se cuenta desde su lunes, pero el KPI solo desde la fecha del período', () => {
  const lunesAnterior = new Date('2026-11-30T10:00:00-03:00');   // desde = martes 2026-12-01
  const t = armarTablero({ documentos: [], firmas: [{ firmado_en: lunesAnterior }], desde, ahora });
  assert.equal(t.firmasPorSemana[0].semana, '2026-11-30');
  assert.equal(t.firmasPorSemana[0].firmas, 1);
  assert.equal(t.kpis.firmas, 0);
  assert.equal(inicioSemanas(desde).getDate(), 30);
});

test('UT-T5 demorados y por vencer', () => {
  const documentos = [
    doc({ id: 5, estado: 'EnFirma', enviado_en: haceH(72), completado_en: null, pendientes: 1, proximo_vencimiento: new Date(ahora.getTime() + 24 * H) }),
    doc({ id: 6, estado: 'EnFirma', enviado_en: haceH(10), completado_en: null, pendientes: 2, proximo_vencimiento: new Date(ahora.getTime() + 100 * H) }),
  ];
  const t = armarTablero({ documentos, firmas: [], desde, ahora });
  assert.deepEqual(t.demorados.map((d) => d.id), [5]);
  assert.equal(t.demorados[0].horas, 72);
  assert.equal(t.kpis.enFirma, 2);
  assert.equal(t.kpis.porVencer, 1);
});

test('UT-T6 período inválido', () => {
  assert.throws(() => periodoDesde('7', ahora), (e) => e.estado === 400);
  assert.equal(periodoDesde(undefined, ahora).getTime(), ahora.getTime() - 90 * 864e5);
  assert.equal(periodoDesde('30', ahora).getTime(), ahora.getTime() - 30 * 864e5);
});
