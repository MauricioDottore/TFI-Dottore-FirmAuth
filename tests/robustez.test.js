// Pruebas de regresión de los defectos hallados en la auditoría del código: cada una reproduce un caso real.
// Requiere DATABASE_URL_TEST (una base descartable). Si no está definida, se omite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AutenticadorSoftware } from './autenticadorSoftware.js';
import { reiniciarBase } from './ayudas.js';

const URL_BD = process.env.DATABASE_URL_TEST;
const PUERTO = 4198;
const ORIGEN = `http://localhost:${PUERTO}`;
const opciones = { skip: !URL_BD && 'Definí DATABASE_URL_TEST para correr la prueba de regresión' };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
let servidor, almacenDir, db;

class Cliente {
  constructor() { this.cookie = ''; }
  async pedir(metodo, ruta, cuerpo, crudo) {
    const r = await fetch(ORIGEN + ruta, { method: metodo, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: crudo ?? (cuerpo ? JSON.stringify(cuerpo) : undefined) });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') ?? '';
    return { status: r.status, cabeceras: r.headers, datos: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  }
  get = (ruta) => this.pedir('GET', ruta);
  post = (ruta, cuerpo = {}) => this.pedir('POST', ruta, cuerpo);
  put = (ruta, cuerpo = {}) => this.pedir('PUT', ruta, cuerpo);
}
const tokenDe = (enlace) => new URL(enlace).searchParams.get('t');
const admin = new Cliente();
const ultimoMail = async (para) => (await admin.get('/api/dev/buzon')).datos.find((m) => m.para === para);
async function firmarComo(t, auth) {
  const c = new Cliente();
  const info = await c.get(`/api/firma/${t}`);
  if (!info.datos.tienePasskey) {
    const o = await c.post(`/api/firma/${t}/passkey/opciones`);
    await c.post(`/api/firma/${t}/passkey/verificar`, { response: auth.crear(o.datos) });
  }
  const o = await c.post(`/api/firma/${t}/opciones`);
  if (o.status !== 200) return o;
  return c.post(`/api/firma/${t}/firmar`, { response: auth.obtener(o.datos) });
}
async function crearYEnviar(titulo, emails, secuencial) {
  const r = await admin.post('/api/documentos', { titulo, tipo: 'Locación', ordenSecuencial: secuencial, diasVencimiento: 7,
    firmantes: emails.map((e, i) => ({ nombre: `Firmante ${i + 1}`, email: e })), archivo: PDF.toString('base64'), tipoMime: 'application/pdf' });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal((await admin.post(`/api/documentos/${r.datos.id}/enviar`)).status, 200);
  return r.datos.id;
}

before(async () => {
  if (!URL_BD) return;
  almacenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'firmauth-rob-'));
  Object.assign(process.env, { DATABASE_URL: URL_BD, ALMACEN_DIR: almacenDir, EMISOR_CLAVE_DIR: path.join(almacenDir, '..', `${path.basename(almacenDir)}-claves`), ORIGEN, RP_ID: 'localhost', NODE_ENV: 'test' });
  db = await import('../app/db.js');
  await reiniciarBase(db);
  const { inicializar } = await import('../scripts/inicializar.js');
  const { enlace } = await inicializar();
  const { crearApp } = await import('../app/servidor.js');
  await new Promise((ok) => { servidor = crearApp().listen(PUERTO, ok); });
  const auth = new AutenticadorSoftware(ORIGEN, 'localhost'); admin.auth = auth;
  const t = tokenDe(enlace);
  const o = await admin.post(`/api/enlaces/${t}/opciones`);
  await admin.post(`/api/enlaces/${t}/verificar`, { response: auth.crear(o.datos) });
  const so = await admin.post('/api/sesion/opciones', { usuario: 'admin' });
  assert.equal((await admin.post('/api/sesion', { response: auth.obtener(so.datos) })).status, 200);
});
after(async () => {
  if (!URL_BD) return;
  await new Promise((ok) => servidor.close(ok));
  await db.cerrarPool();
  fs.rmSync(almacenDir, { recursive: true, force: true });
  fs.rmSync(process.env.EMISOR_CLAVE_DIR, { recursive: true, force: true });
});

test('RG-01 un nombre de usuario demasiado largo no tira el servidor', opciones, async () => {
  const c = new Cliente();
  await c.post('/api/sesion/opciones', { usuario: 'a'.repeat(200) });
  assert.equal((await c.post('/api/sesion', { response: { id: 'x', response: {} } })).status, 401);
  assert.equal((await new Cliente().get('/api/sesion')).status, 401, 'el servidor sigue respondiendo');
});

test('RG-02 los datos mal formados se rechazan con 400 o 404, nunca con una caída', opciones, async () => {
  assert.equal((await admin.get('/api/documentos/abc')).status, 404);
  assert.equal((await admin.get('/api/documentos/99999999999')).status, 404);
  assert.equal((await admin.put('/api/usuarios/abc', { email: 'x@y.test' })).status, 404);
  assert.equal((await admin.get('/api/auditoria/sesiones?desde=no-es-una-fecha')).status, 400);
  assert.equal((await admin.get('/api/auditoria/sesiones?desde=2026-12-10&hasta=2026-12-01')).status, 400);
  assert.equal((await admin.get('/api/auditoria/sesiones/excel?desde=no-es-una-fecha')).status, 400);
  assert.equal((await admin.get('/api/reportes/tablero?periodo=7')).status, 400);
  assert.equal((await admin.get('/api/documentos?estado=Inventado')).status, 400);
  assert.equal((await admin.post('/api/usuarios', { nombreUsuario: 'zeta', email: 'z@z.test', grupos: 'OPERATIVO' })).status, 400, 'grupos debe ser una lista');
  assert.equal((await admin.post('/api/usuarios', { nombreUsuario: 'zeta', email: 'z@z.test', grupos: [1, 2] })).status, 400);
  assert.equal((await admin.post('/api/grupos', { codigo: 'ABC', descripcion: 'x'.repeat(500) })).status, 400);
  assert.equal((await admin.post('/api/documentos', { titulo: 'Doc', tipo: 'Locación', diasVencimiento: 7, firmantes: [null, 5], archivo: PDF.toString('base64'), tipoMime: 'application/pdf' })).status, 400);
  assert.equal((await admin.pedir('POST', '/api/documentos', null, '{esto no es json')).status, 400);
  assert.equal((await new Cliente().get('/api/firma/corto')).status, 404);
  assert.equal((await new Cliente().post('/api/verificar', { documento: PDF.toString('base64'), certificado: [1, 2] })).status, 400);
  assert.equal((await new Cliente().get('/api/sesion')).status, 401, 'el servidor sigue respondiendo');
});

test('RG-03 el cuerpo de un pedido común tiene un límite chico; solo la carga de archivos admite archivos grandes', opciones, async () => {
  const grande = JSON.stringify({ usuario: 'x'.repeat(200 * 1024) });
  assert.equal((await new Cliente().pedir('POST', '/api/sesion/opciones', null, grande)).status, 413);
  assert.equal((await admin.post('/api/documentos', { titulo: 'Doc con archivo', tipo: 'Locación', diasVencimiento: 7,
    firmantes: [{ nombre: 'Ana', email: 'ana.grande@mail.test' }], archivo: PDF.toString('base64'), tipoMime: 'application/pdf' })).status, 201);
});

test('RG-04 dos firmas simultáneas del mismo documento se registran las dos y el documento se completa', opciones, async () => {
  for (let i = 0; i < 6; i++) {
    const a = `sim${i}a@mail.test`, b = `sim${i}b@mail.test`;
    const id = await crearYEnviar(`Contrato simultáneo ${i}`, [a, b], false);
    const ta = tokenDe((await ultimoMail(a)).enlace), tb = tokenDe((await ultimoMail(b)).enlace);
    const [ra, rb] = await Promise.all([firmarComo(ta, new AutenticadorSoftware(ORIGEN, 'localhost')), firmarComo(tb, new AutenticadorSoftware(ORIGEN, 'localhost'))]);
    assert.deepEqual([ra.status, rb.status], [200, 200]);
    const d = (await admin.get(`/api/documentos/${id}`)).datos;
    assert.deepEqual(d.firmantes.map((f) => f.estado), ['firmado', 'firmado'], `documento ${i}: se perdió una firma`);
    assert.equal(d.documento.estado, 'Completo');
    assert.equal(d.integridad.integra, true, 'la cadena de auditoría sigue íntegra');
  }
});

test('RG-05 la base impide bifurcar la cadena de auditoría de un documento', opciones, async () => {
  const id = await crearYEnviar('Contrato para la cadena', ['cadena@mail.test'], true);
  const ultimo = (await db.consulta('SELECT TOP (1) * FROM evento_cadena WHERE documento_id = $1 ORDER BY id DESC', [id]))[0];
  await assert.rejects(db.consulta(`INSERT INTO evento_cadena(documento_id, tipo, detalle, hash_previo, hash, fecha) VALUES ($1, 'falso', '{}', $2, $3, SYSDATETIMEOFFSET())`,
    [id, ultimo.hash_previo, 'f'.repeat(64)]), /evento_cadena_previo_uq|duplicate/);
});

test('RG-06 las migraciones se aplican una sola vez y detectan que una fue modificada', opciones, async () => {
  const { migrar } = await import('../scripts/migrar.js');
  assert.deepEqual(await migrar(), [], 'la base ya estaba actualizada');
  const aplicadas = await db.consulta('SELECT version FROM schema_migracion ORDER BY version');
  assert.ok(aplicadas.length >= 6);
  await db.consulta("UPDATE schema_migracion SET checksum = REPLICATE('0', 64) WHERE version = 6");
  await assert.rejects(migrar(), /fue modificada/);
  const { listarMigraciones } = await import('../scripts/migrar.js');
  await db.consulta('UPDATE schema_migracion SET checksum = $1 WHERE version = 6', [listarMigraciones().find((m) => m.version === 6).checksum]);
});

test('RG-07 los chequeos de salud responden y los errores internos no filtran detalles', opciones, async () => {
  const c = new Cliente();
  assert.equal((await c.get('/salud')).datos.estado, 'ok');
  assert.equal((await c.get('/listo')).datos.estado, 'listo');
  const r = await c.get('/api/ruta-que-no-existe');
  assert.equal(r.status, 404);
  assert.ok(r.cabeceras.get('x-request-id'));
});

// ---------- Integridad de la evidencia (certificado versión 2) ----------
async function certificadoNuevo(titulo, emails) {
  const id = await crearYEnviar(titulo, emails, false);
  for (const e of emails) assert.equal((await firmarComo(tokenDe((await ultimoMail(e)).enlace), new AutenticadorSoftware(ORIGEN, 'localhost'))).status, 200);
  const em = await admin.post(`/api/documentos/${id}/certificado`);
  assert.equal(em.status, 201, JSON.stringify(em.datos));
  return (await admin.get(`/api/certificados/${em.datos.id}.json`)).datos;
}
const verificarPublico = async (cert) => (await new Cliente().post('/api/verificar', { documento: PDF.toString('base64'), certificado: cert })).datos;

test('RG-08 un certificado falsificado y firmado con una clave propia no pasa la verificación', opciones, async () => {
  const { canonico, sha256hex, huellaClave } = await import('../app/cripto.js');
  const { createSign, generateKeyPairSync } = await import('node:crypto');
  const cert = await certificadoNuevo('Contrato a falsificar', ['f1@mail.test', 'f2@mail.test']);
  const original = await verificarPublico(cert);
  assert.equal(original.integro, true, JSON.stringify(original.chequeos));
  assert.equal(original.emisorConfirmado, true);
  const falso = structuredClone(cert);
  falso.dossier.firmas.forEach((f, i) => { f.firmante.nombre = `Persona Inventada ${i}`; f.firmante.email = `inventada${i}@falso.test`; f.firmadoEn = '2020-01-01T10:00:00.000Z'; });
  falso.dossier.titulo = 'Contrato que nunca se firmó';
  const { hashDossier: _, ...contenido } = falso.dossier;
  falso.dossier.hashDossier = sha256hex(canonico(contenido));
  const par = generateKeyPairSync('rsa', { modulusLength: 2048 });
  falso.emisor.clavePublica = par.publicKey.export({ type: 'spki', format: 'pem' });
  falso.emisor.huella = huellaClave(falso.emisor.clavePublica);
  falso.firmaEmisor = createSign('RSA-SHA256').update(canonico({ formato: falso.formato, hashDossier: falso.dossier.hashDossier, documentoId: falso.dossier.documentoId,
    emitidoEn: falso.emitidoEn, huellaEmisor: falso.emisor.huella })).sign(par.privateKey, 'base64url');
  const r = await verificarPublico(falso);
  assert.equal(r.integro, false);
  assert.equal(r.chequeos.find((c) => c.nombre.startsWith('El emisor es una clave reconocida')).ok, false, 'el emisor no es reconocido');
  assert.ok(r.chequeos.filter((c) => c.nombre.startsWith('Firma de ')).every((c) => !c.ok), 'las firmas no corresponden a las identidades inventadas');
});

test('RG-09 aun con la clave real del emisor, no se puede cambiar quién firmó: la identidad está en lo que firma la passkey', opciones, async () => {
  const { canonico, sha256hex, firmarEmisor } = await import('../app/cripto.js');
  const cert = await certificadoNuevo('Contrato con identidad', ['i1@mail.test']);
  const falso = structuredClone(cert);
  falso.dossier.firmas[0].firmante.email = 'otra.persona@mail.test';
  const { hashDossier: _, ...contenido } = falso.dossier;
  falso.dossier.hashDossier = sha256hex(canonico(contenido));
  falso.firmaEmisor = firmarEmisor(canonico({ formato: falso.formato, hashDossier: falso.dossier.hashDossier, documentoId: falso.dossier.documentoId,
    emitidoEn: falso.emitidoEn, huellaEmisor: falso.emisor.huella }));
  const r = await verificarPublico(falso);
  assert.equal(r.chequeos.find((c) => c.nombre === 'La firma del emisor es válida').ok, true);
  assert.equal(r.chequeos.find((c) => c.nombre === 'El emisor es una clave reconocida de FirmAuth').ok, true);
  const firma = r.chequeos.find((c) => c.nombre.startsWith('Firma de '));
  assert.equal(firma.ok, false);
  assert.match(firma.detalle, /no coinciden con lo que firmó la passkey/);
  assert.equal(r.integro, false);
});

test('RG-10 el verificador independiente exige la huella del emisor y funciona sin servidor ni base de datos', opciones, async () => {
  const { spawnSync } = await import('node:child_process');
  const cert = await certificadoNuevo('Contrato para el verificador', ['v1@mail.test']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verif-'));
  fs.writeFileSync(path.join(dir, 'cert.json'), JSON.stringify(cert)); fs.writeFileSync(path.join(dir, 'doc.pdf'), PDF);
  const correr = (...extra) => spawnSync('node', ['scripts/verificar.js', path.join(dir, 'cert.json'), path.join(dir, 'doc.pdf'), ...extra], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  const bien = correr('--huella', cert.emisor.huella);
  assert.equal(bien.status, 0, bien.stdout); assert.match(bien.stdout, /emisor reconocido/);
  const sin = correr();
  assert.equal(sin.status, 1); assert.match(sin.stdout, /NO se confirmó quién emitió/);
  const mal = correr('--huella', 'a'.repeat(64));
  assert.equal(mal.status, 1); assert.match(mal.stdout, /FALLÓ/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('RG-11 la clave privada del emisor está fuera del almacenamiento de documentos y la huella se publica', opciones, async () => {
  const cert = await certificadoNuevo('Contrato para la huella', ['h1@mail.test']);
  const pub = (await new Cliente().get('/.well-known/firmauth-emisor.json')).datos;
  assert.equal(pub.huella, cert.emisor.huella);
  assert.ok(pub.huellasReconocidas.includes(pub.huella));
  assert.equal(fs.existsSync(path.join(almacenDir, 'claves')), false, 'no hay claves dentro del almacenamiento (ni de sus resguardos)');
  assert.equal(fs.existsSync(path.join(process.env.EMISOR_CLAVE_DIR, 'emisor_privada.pem')), true);
  assert.ok(JSON.stringify(pub).indexOf('PRIVATE') === -1, 'nunca se publica la clave privada');
});

test('RG-12 una passkey sin verificación de usuario (sin huella, rostro ni PIN) no se puede registrar ni usar para firmar', opciones, async () => {
  const email = 'sinuv@mail.test';
  const id = await crearYEnviar('Contrato sin verificación de usuario', [email], true);
  const t = tokenDe((await ultimoMail(email)).enlace);
  const c = new Cliente();
  const o = await c.post(`/api/firma/${t}/passkey/opciones`);
  const registro = await c.post(`/api/firma/${t}/passkey/verificar`, { response: new AutenticadorSoftware(ORIGEN, 'localhost', { verificacionUsuario: false }).crear(o.datos) });
  assert.equal(registro.status, 400, 'el registro exige verificación de usuario');
  // Defensa en profundidad: una passkey registrada con verificación que después firma sin ella también se rechaza.
  const auth = new AutenticadorSoftware(ORIGEN, 'localhost');
  const o2 = await c.post(`/api/firma/${t}/passkey/opciones`);
  assert.equal((await c.post(`/api/firma/${t}/passkey/verificar`, { response: auth.crear(o2.datos) })).status, 200);
  auth.verificacionUsuario = false;
  const op = await c.post(`/api/firma/${t}/opciones`);
  assert.equal((await c.post(`/api/firma/${t}/firmar`, { response: auth.obtener(op.datos) })).status, 400);
  assert.equal((await admin.get(`/api/documentos/${id}`)).datos.documento.estado, 'EnFirma');
});
