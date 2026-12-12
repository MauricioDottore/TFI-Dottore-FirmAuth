// Prueba de caja negra sobre validarCargaDocumento: partición equivalente (CN-PE) y valores límite (CN-VL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarCargaDocumento } from '../src/servicios/validaciones.js';

const MB = 1024 * 1024;
const base = { tipoMime: 'application/pdf', tamanioBytes: 2 * MB, emails: ['a@mail.com'], diasVencimiento: 7 };
const v = (cambios) => validarCargaDocumento({ ...base, ...cambios }).valido;

test('CN-PE01 clase válida: PDF de 2 MB, 1 firmante, 7 días', () => assert.equal(v({}), true));
test('CN-PE02 tipo no PDF (imagen)', () => assert.equal(v({ tipoMime: 'image/png' }), false));
test('CN-PE03 email con formato inválido', () => assert.equal(v({ emails: ['a@mail.com', 'sin-arroba'] }), false));
test('CN-PE04 vencimiento no entero', () => assert.equal(v({ diasVencimiento: 2.5 }), false));
test('CN-PE05 lista de firmantes vacía', () => assert.equal(v({ emails: [] }), false));

test('CN-VL01 tamaño 0 bytes (debajo del mínimo)', () => assert.equal(v({ tamanioBytes: 0 }), false));
test('CN-VL02 tamaño 1 byte (mínimo)', () => assert.equal(v({ tamanioBytes: 1 }), true));
test('CN-VL03 tamaño exacto 20 MB (máximo)', () => assert.equal(v({ tamanioBytes: 20 * MB }), true));
test('CN-VL04 tamaño 20 MB + 1 byte (sobre el máximo)', () => assert.equal(v({ tamanioBytes: 20 * MB + 1 }), false));
test('CN-VL05 10 firmantes (máximo)', () => assert.equal(v({ emails: Array.from({ length: 10 }, (_, i) => `p${i}@mail.com`) }), true));
test('CN-VL06 11 firmantes (sobre el máximo)', () => assert.equal(v({ emails: Array.from({ length: 11 }, (_, i) => `p${i}@mail.com`) }), false));
test('CN-VL07 vencimiento 0 días (debajo del mínimo)', () => assert.equal(v({ diasVencimiento: 0 }), false));
test('CN-VL08 vencimiento 1 día (mínimo)', () => assert.equal(v({ diasVencimiento: 1 }), true));
test('CN-VL09 vencimiento 30 días (máximo)', () => assert.equal(v({ diasVencimiento: 30 }), true));
test('CN-VL10 vencimiento 31 días (sobre el máximo)', () => assert.equal(v({ diasVencimiento: 31 }), false));
