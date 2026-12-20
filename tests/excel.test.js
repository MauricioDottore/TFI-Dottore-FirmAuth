import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { libroExcel, enviarExcel, valorCelda } from '../app/excel.js';
import { fecha } from '../app/validacion.js';

test('UT-X4 los valores auditados se exportan legibles', () => {
  assert.equal(valorCelda('true'), 'Sí');
  assert.equal(valorCelda('false'), 'No');
  assert.equal(valorCelda('181'), 181);
  assert.equal(valorCelda('-2.5'), -2.5);
  assert.equal(valorCelda('1ad328a9'), '1ad328a9');
  assert.equal(valorCelda('0123'), '0123', 'un número con cero adelante es un código, no un número');
  assert.equal(valorCelda('12345678901234567890'), '12345678901234567890', 'no se pierden dígitos');
  assert.ok(valorCelda('2026-11-03T03:24:00+00:00') instanceof Date);
  assert.equal(valorCelda(null), '');
});

test('UT-X5 una fecha sin hora se toma en hora local (inicio o fin del día)', () => {
  const d = fecha('2026-12-01', 'x');
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()], [2026, 11, 1, 0, 0]);
  const h = fecha('2026-12-01', 'x', { finDelDia: true });
  assert.deepEqual([h.getDate(), h.getHours(), h.getMinutes()], [1, 23, 59]);
});

test('UT-X1 arma un libro con una hoja por bloque', async () => {
  const buf = await libroExcel([
    { nombre: 'A', columnas: [{ titulo: 'Fecha', clave: 'f' }, { titulo: 'N', clave: 'n' }], filas: [{ f: new Date('2026-12-01T10:00:00Z'), n: 3 }] },
    { nombre: 'B', columnas: [{ titulo: 'X', clave: 'x' }], filas: [] },
  ]);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buf);
  assert.deepEqual(libro.worksheets.map((h) => h.name), ['A', 'B']);
  const a = libro.getWorksheet('A');
  assert.equal(a.getCell('A1').value, 'Fecha');
  assert.equal(a.getCell('A1').font.bold, true);
  assert.equal(a.getCell('B2').value, 3);
  assert.ok(a.getCell('A2').value instanceof Date);
});

test('UT-X3 las fechas en Excel muestran la hora local, no UTC', async () => {
  const original = new Date(2026, 11, 1, 10, 30);   // 10:30 hora local del servidor
  const buf = await libroExcel([{ nombre: 'A', columnas: [{ titulo: 'Fecha', clave: 'f' }], filas: [{ f: original }] }]);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buf);
  const leida = libro.getWorksheet('A').getCell('A2').value;   // Excel no tiene zona: exceljs la devuelve como UTC
  assert.equal(leida.getUTCHours(), 10);
  assert.equal(leida.getUTCMinutes(), 30);
  assert.equal(leida.getUTCDate(), 1);
});

test('UT-X2 nombre de archivo saneado', async () => {
  const cabeceras = {};
  let cuerpo;
  const res = { setHeader: (k, v) => { cabeceras[k.toLowerCase()] = v; }, send: (b) => { cuerpo = b; } };
  await enviarExcel(res, 'a/b c', [{ nombre: 'A', columnas: [{ titulo: 'X', clave: 'x' }], filas: [] }]);
  assert.match(cabeceras['content-disposition'], /filename="a_b_c\.xlsx"/);
  assert.equal(cabeceras['content-type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.ok(Buffer.isBuffer(cuerpo) && cuerpo.length > 0);
});
