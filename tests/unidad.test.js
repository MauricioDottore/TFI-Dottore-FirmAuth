import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Documento, Firmante, Firma } from '../src/dominio/documento.js';
import { ErrorDeEstado } from '../src/dominio/estados.js';
import { DossierBuilder } from '../src/dominio/dossierBuilder.js';
import { PermisoSimple, Grupo, Usuario } from '../src/seguridad/permisos.js';
import { CadenaAuditoria } from '../src/auditoria/cadenaAuditoria.js';
import { Configuracion } from '../src/infra/configuracion.js';
import { hashVinculo, canonico } from '../app/cripto.js';
import { hashEvento, verificarCadena, GENESIS } from '../app/cadenaBd.js';

function docConFirmantes(n) {
  const d = new Documento({ id: 'D1', titulo: 'Contrato', hash: 'h1' });
  for (let i = 1; i <= n; i++) d.agregarFirmante(new Firmante({ id: `F${i}`, documentoId: 'D1', nombre: `P${i}`, email: `p${i}@mail.com`, orden: i }));
  return d;
}

test('UT-01 State: un borrador sin firmantes no se puede enviar', () => {
  const d = new Documento({ id: 'D1', titulo: 'x', hash: 'h' });
  assert.throws(() => d.enviar(), /no tiene firmantes/);
});

test('UT-02 State: con la última firma el documento pasa a Completo', () => {
  const d = docConFirmantes(2); d.enviar();
  d.firmar(new Firma({ firmanteId: 'F1' })); assert.equal(d.estado.nombre, 'EnFirma');
  d.firmar(new Firma({ firmanteId: 'F2' })); assert.equal(d.estado.nombre, 'Completo');
});

test('UT-03 State: un documento completo no admite más firmas', () => {
  const d = docConFirmantes(1); d.enviar(); d.firmar(new Firma({ firmanteId: 'F1' }));
  assert.throws(() => d.firmar(new Firma({ firmanteId: 'F1' })), ErrorDeEstado);
});

test('UT-04 Builder: no se emite dossier de un documento incompleto', () => {
  const d = docConFirmantes(2); d.enviar();
  assert.throws(() => new DossierBuilder(d).conFirmas([{ firmanteId: 'F1' }]).conEventos([]).construir(), /completos/);
});

test('UT-05 Builder: el dossier incluye hash y es inmutable', () => {
  const d = docConFirmantes(1); d.enviar(); d.firmar(new Firma({ firmanteId: 'F1' }));
  const dos = new DossierBuilder(d).conFirmas(d.firmas).conEventos([{ tipo: 'firma' }]).conAutenticador('F1', 'plataforma').construir();
  assert.match(dos.hashDossier, /^[0-9a-f]{64}$/);
  assert.ok(Object.isFrozen(dos));
});

test('UT-06 Composite: un usuario hereda permisos de grupos anidados', () => {
  const firmar = new PermisoSimple('DOC_ENVIAR', 'Enviar a firma');
  const operativo = new Grupo('OPERATIVO', 'Usuarios operativos'); operativo.agregar(firmar);
  const admin = new Grupo('ADMIN', 'Administradores'); admin.agregar(operativo); admin.agregar(new PermisoSimple('SEG_USUARIOS', 'Gestionar usuarios'));
  const u = new Usuario({ nombreUsuario: 'ana', email: 'ana@mail.com' }); u.asignarGrupo(admin);
  assert.equal(u.tienePermiso('DOC_ENVIAR'), true);
  assert.equal(u.tienePermiso('REP_VER'), false);
});

test('UT-07 Composite: un grupo no puede contenerse a sí mismo (ciclo)', () => {
  const a = new Grupo('A', 'a'); const b = new Grupo('B', 'b'); a.agregar(b);
  assert.throws(() => b.agregar(a), /sí mismo/);
});

test('UT-08 Auditoría: alterar un registro rompe la cadena', () => {
  const c = new CadenaAuditoria();
  c.notificar({ tipo: 'envio', fecha: '2026-10-01T10:00:00Z' });
  c.notificar({ tipo: 'firma', fecha: '2026-10-01T11:00:00Z' });
  assert.deepEqual(c.verificarIntegridad(), { integra: true, indiceRoto: null });
  c.registros[0].tipo = 'manipulado';
  assert.equal(c.verificarIntegridad().integra, false);
});

test('UT-09 Singleton: siempre la misma instancia de configuración', () => {
  assert.equal(Configuracion.obtener(), Configuracion.obtener());
  assert.throws(() => new Configuracion(), /obtener/);
});

test('UT-10 Hash de vínculo: cambia si cambia el documento, el título, el firmante, su nombre, su email o el valor único', () => {
  const datos = { hashDocumento: 'a'.repeat(64), documentoId: 3, titulo: 'Contrato', firmanteId: 7, nombre: 'Ana Pérez', email: 'ana@mail.test', nonce: 'n1' };
  const base = hashVinculo(datos);
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(hashVinculo({ ...datos }), base);
  for (const cambio of [{ hashDocumento: 'b'.repeat(64) }, { documentoId: 4 }, { titulo: 'Otro contrato' }, { firmanteId: 8 },
    { nombre: 'Ana Perez' }, { email: 'otra@mail.test' }, { nonce: 'n2' }]) {
    assert.notEqual(hashVinculo({ ...datos, ...cambio }), base, `debe cambiar con ${Object.keys(cambio)[0]}`);
  }
});

test('UT-11 JSON canónico: el resultado no depende del orden de las claves', () => {
  assert.equal(canonico({ b: 1, a: { d: [2, 1], c: null } }), canonico({ a: { c: null, d: [2, 1] }, b: 1 }));
  assert.equal(canonico({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test('UT-12 Auditoría persistente: verificarCadena detecta un evento alterado', () => {
  const e1 = { tipo: 'carga', documentoId: 1, detalle: { actor: 'ana' }, fecha: '2026-10-01T10:00:00.000Z', hashPrevio: GENESIS };
  e1.hash = hashEvento(e1);
  const e2 = { tipo: 'envio', documentoId: 1, detalle: { actor: 'ana' }, fecha: '2026-10-01T10:05:00.000Z', hashPrevio: e1.hash };
  e2.hash = hashEvento(e2);
  assert.deepEqual(verificarCadena([e1, e2]), { integra: true, indiceRoto: null });
  assert.deepEqual(verificarCadena([{ ...e1, detalle: { actor: 'otro' } }, e2]), { integra: false, indiceRoto: 0 });
});
