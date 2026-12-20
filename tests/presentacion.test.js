import { test } from 'node:test';
import assert from 'node:assert/strict';
import { presentarTrazabilidad, etiquetaCampo } from '../src/auditoria/presentacion.js';

const fila = (x) => ({ fecha: '2026-11-03T03:24:00Z', usuario: 'admin', tabla: 'documento', registro: 181, operacion: 'U', campo: 'estado', valor_anterior: null, valor_nuevo: null, ...x });

test('UT-P1 filtra altas sin valor y campos internos', () => {
  const r = presentarTrazabilidad([
    fila({ operacion: 'I', campo: 'id', valor_nuevo: '181' }),
    fila({ operacion: 'I', campo: 'estado', valor_nuevo: null }),
    fila({ operacion: 'I', campo: 'titulo', valor_nuevo: 'X' }),
  ], []);
  assert.equal(r.length, 1);
  assert.equal(r[0].campoNombre, 'Título');
  assert.equal(r[0].operacionNombre, 'Alta');
  assert.equal(r[0].sujeto, 'Documento');
});

test('UT-P2 el firmante se nombra por nombre y orden', () => {
  const r = presentarTrazabilidad([fila({ tabla: 'firmante', registro: 7, campo: 'estado', valor_anterior: 'pendiente', valor_nuevo: 'firmado' })],
    [{ id: 7, nombre: 'Juan Pérez', email: 'juan@mail.test', orden: 1 }]);
  assert.equal(r[0].sujeto, 'Firmante: Juan Pérez (orden 1)');
  assert.equal(r[0].operacionNombre, 'Modificación');
});

test('UT-P3 firmante borrado usa el JSON o el id', () => {
  assert.equal(presentarTrazabilidad([fila({ tabla: 'firmante', registro: 9 })], [])[0].sujeto, 'Firmante #9');
  const r = presentarTrazabilidad([
    fila({ tabla: 'firmante', registro: 5, operacion: 'D', campo: 'nombre', valor_anterior: 'Pía' }),
    fila({ tabla: 'firmante', registro: 5, operacion: 'D', campo: 'orden', valor_anterior: '2' }),
  ], []);
  assert.equal(r[0].sujeto, 'Firmante: Pía (orden 2)');
  assert.equal(r[0].operacionNombre, 'Baja');
});

test('UT-P4 marca como automático el cambio hecho por otro firmante', () => {
  const firmantes = [{ id: 1, nombre: 'Juan', email: 'juan@mail.test', orden: 1 }, { id: 2, nombre: 'Carla', email: 'carla@mail.test', orden: 2 }];
  const r = presentarTrazabilidad([
    fila({ tabla: 'firmante', registro: 2, usuario: 'firmante:juan@mail.test', campo: 'desafio', valor_nuevo: 'abc' }),
    fila({ tabla: 'firmante', registro: 1, usuario: 'firmante:juan@mail.test', campo: 'estado', valor_nuevo: 'firmado' }),
    fila({ tabla: 'firmante', registro: 2, usuario: 'admin', campo: 'nonce', valor_nuevo: 'n' }),
  ], firmantes);
  assert.deepEqual(r.map((x) => x.automatico), [true, false, false]);
});

test('UT-P6 sin email conocido del firmante no se marca como automático', () => {
  const r = presentarTrazabilidad([fila({ tabla: 'firmante', registro: 3, usuario: 'firmante:pia@mail.test', campo: 'estado', valor_nuevo: 'firmado' })], []);
  assert.equal(r[0].automatico, false);
});

test('UT-P5 campo desconocido conserva la clave', () => {
  assert.equal(etiquetaCampo('xyz'), 'xyz');
  assert.equal(etiquetaCampo('token_copia_hash'), 'Token de copia (hash)');
});
