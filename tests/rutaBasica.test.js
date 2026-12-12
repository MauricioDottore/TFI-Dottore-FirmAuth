// Prueba de caja blanca: ruta básica sobre ServicioFirma.firmar. V(G) = 7, siete caminos (C1 a C7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServicioFirma } from '../src/servicios/servicioFirma.js';
import { Documento, Firmante } from '../src/dominio/documento.js';

const AHORA = Date.parse('2026-10-20T12:00:00Z');

function escenario({ firmantes = 2, firmados = 0, vencido = false, alterado = false, firmaValida = true } = {}) {
  const doc = new Documento({ id: 'D1', titulo: 'Contrato', hash: 'HASH-OK' });
  for (let i = 1; i <= firmantes; i++)
    doc.agregarFirmante(new Firmante({ id: `F${i}`, documentoId: 'D1', orden: i, email: `f${i}@mail.com`,
      venceEn: vencido ? AHORA - 1 : AHORA + 86_400_000, desafio: `desafio-${i}` }));
  doc.enviar();
  for (let i = 1; i <= firmados; i++) doc.firmantes[i - 1].estado = 'firmado';
  const eventos = []; const invitados = []; const vencidos = [];
  const servicio = new ServicioFirma({
    repo: {
      buscarFirmante: async (id) => doc.firmantes.find((f) => f.id === id) ?? null,
      buscarDocumento: async () => doc,
      marcarVencido: async (f) => { f.estado = 'vencido'; vencidos.push(f.id); },
    },
    almacen: { leer: async () => (alterado ? 'contenido cambiado' : 'contenido') },
    hash: (c) => (c === 'contenido' ? 'HASH-OK' : 'HASH-DISTINTO'),
    verificador: { verificar: async () => firmaValida },
    eventos: { publicar: (e) => eventos.push(e.tipo) },
    notificador: { invitar: async (f) => invitados.push(f.id) },
    reloj: () => AHORA,
  });
  return { servicio, doc, eventos, invitados, vencidos };
}

const resp = { credencial: { id: 'cred-1' } };

test('C1 ruta 1-2-4-14: firmante inexistente', async () => {
  const { servicio } = escenario();
  assert.deepEqual(await servicio.firmar('F99', resp), { ok: false, error: 'no disponible' });
});
test('C2 ruta 1-2-3-4-14: firmante que ya firmó', async () => {
  const { servicio } = escenario({ firmados: 1 });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: false, error: 'no disponible' });
});
test('C3 ruta 1-2-3-5-6-14: invitación vencida', async () => {
  const { servicio, vencidos } = escenario({ vencido: true });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: false, error: 'vencido' });
  assert.deepEqual(vencidos, ['F1']);
});
test('C4 ruta 1-2-3-5-7-8-14: documento alterado', async () => {
  const { servicio, doc, eventos } = escenario({ alterado: true });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: false, error: 'documento alterado' });
  assert.equal(doc.estado.nombre, 'Bloqueado');
  assert.ok(eventos.includes('incidente'));
});
test('C5 ruta 1-2-3-5-7-9-10-14: firma inválida', async () => {
  const { servicio, doc } = escenario({ firmaValida: false });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: false, error: 'firma inválida' });
  assert.equal(doc.firmas.length, 0);
});
test('C6 ruta 1-2-3-5-7-9-11-12-14: firma válida, quedan firmantes', async () => {
  const { servicio, doc, invitados } = escenario({ firmantes: 3 });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: true });
  assert.equal(doc.estado.nombre, 'EnFirma');
  assert.deepEqual(invitados, ['F2']);
});
test('C7 ruta 1-2-3-5-7-9-11-13-14: firma válida del último firmante', async () => {
  const { servicio, doc, eventos } = escenario({ firmantes: 1 });
  assert.deepEqual(await servicio.firmar('F1', resp), { ok: true });
  assert.equal(doc.estado.nombre, 'Completo');
  assert.ok(eventos.includes('completo'));
});
