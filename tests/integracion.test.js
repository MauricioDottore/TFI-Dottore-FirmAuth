// Prueba de integración de punta a punta contra el servidor real y PostgreSQL.
// Requiere DATABASE_URL_TEST (una base vacía y descartable). Si no está definida, se omite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AutenticadorSoftware } from './autenticadorSoftware.js';
import { reiniciarBase } from './ayudas.js';

const URL_BD = process.env.DATABASE_URL_TEST;
const PUERTO = 4199;
const ORIGEN = `http://localhost:${PUERTO}`;
const opciones = { skip: !URL_BD && 'Definí DATABASE_URL_TEST para correr la prueba de integración' };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
let servidor, almacenDir, db;

class Cliente {
  constructor() { this.cookie = ''; }
  async pedir(metodo, ruta, cuerpo) {
    const r = await fetch(ORIGEN + ruta, { method: metodo, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') ?? '';
    const datos = tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, datos };
  }
  get = (ruta) => this.pedir('GET', ruta);
  post = (ruta, cuerpo = {}) => this.pedir('POST', ruta, cuerpo);
  put = (ruta, cuerpo = {}) => this.pedir('PUT', ruta, cuerpo);
}
const tokenDe = (enlace) => new URL(enlace).searchParams.get('t');
async function ultimoMail(cliente, para) {
  const r = await cliente.get('/api/dev/buzon');
  return r.datos.find((m) => m.para === para);
}
async function registrarConEnlace(cliente, auth, t) {
  const o = await cliente.post(`/api/enlaces/${t}/opciones`);
  assert.equal(o.status, 200);
  const v = await cliente.post(`/api/enlaces/${t}/verificar`, { response: auth.crear(o.datos) });
  assert.equal(v.status, 200, JSON.stringify(v.datos));
}
async function ingresar(cliente, auth, usuario) {
  const o = await cliente.post('/api/sesion/opciones', { usuario });
  let response;
  try { response = auth.obtener(o.datos); } catch { response = { id: 'inexistente', response: {} }; }
  return cliente.post('/api/sesion', { response });
}
async function firmarComo(t, auth) {
  const c = new Cliente();
  const info = await c.get(`/api/firma/${t}`);
  if (!info.datos.tienePasskey) {
    const o = await c.post(`/api/firma/${t}/passkey/opciones`);
    assert.equal((await c.post(`/api/firma/${t}/passkey/verificar`, { response: auth.crear(o.datos) })).status, 200);
  }
  const o = await c.post(`/api/firma/${t}/opciones`);
  if (o.status !== 200) return o;
  return c.post(`/api/firma/${t}/firmar`, { response: auth.obtener(o.datos) });
}
async function crearYEnviar(cliente, titulo, firmantes) {
  const r = await cliente.post('/api/documentos', { titulo, tipo: 'Locación', ordenSecuencial: true, diasVencimiento: 7,
    firmantes, archivo: PDF.toString('base64'), tipoMime: 'application/pdf' });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal((await cliente.post(`/api/documentos/${r.datos.id}/enviar`)).status, 200);
  return r.datos.id;
}

const admin = new Cliente(), ana = new Cliente(), publico = new Cliente();
const authAdmin = new AutenticadorSoftware(ORIGEN, 'localhost'), authAna = new AutenticadorSoftware(ORIGEN, 'localhost');
const authJuan = new AutenticadorSoftware(ORIGEN, 'localhost'), authCarla = new AutenticadorSoftware(ORIGEN, 'localhost');
const estado = {};

before(async () => {
  if (!URL_BD) return;
  almacenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'firmauth-'));
  Object.assign(process.env, { DATABASE_URL: URL_BD, ALMACEN_DIR: almacenDir, EMISOR_CLAVE_DIR: path.join(almacenDir, '..', `${path.basename(almacenDir)}-claves`), ORIGEN, RP_ID: 'localhost', NODE_ENV: 'test' });
  db = await import('../app/db.js');
  await reiniciarBase(db);
  const { inicializar } = await import('../scripts/inicializar.js');
  estado.enlaceAdmin = (await inicializar()).enlace;
  const { crearApp } = await import('../app/servidor.js');
  await new Promise((ok) => { servidor = crearApp().listen(PUERTO, ok); });
});
after(async () => {
  if (!URL_BD) return;
  await new Promise((ok) => servidor.close(ok));
  await db.cerrarPool();
  fs.rmSync(almacenDir, { recursive: true, force: true });
  fs.rmSync(process.env.EMISOR_CLAVE_DIR, { recursive: true, force: true });
});

test('IT-01 el administrador registra su passkey con el enlace de alta e inicia sesión', opciones, async () => {
  await registrarConEnlace(admin, authAdmin, tokenDe(estado.enlaceAdmin));
  assert.equal((await admin.get(`/api/enlaces/${tokenDe(estado.enlaceAdmin)}`)).status, 404, 'el enlace es de un solo uso');
  const r = await ingresar(admin, authAdmin, 'admin');
  assert.equal(r.status, 200);
  assert.equal(r.datos.permisos.length, 7);
});

test('IT-02 un ingreso con una passkey ajena falla y queda auditado', opciones, async () => {
  const r = await ingresar(new Cliente(), authAna, 'admin');
  assert.equal(r.status, 401);
});

test('IT-03 el administrador da de alta a un usuario operativo, que registra su passkey', opciones, async () => {
  const r = await admin.post('/api/usuarios', { nombreUsuario: 'ana', email: 'ana@sur.test', grupos: ['OPERATIVO'] });
  assert.equal(r.status, 201);
  estado.anaId = r.datos.id;
  await registrarConEnlace(ana, authAna, tokenDe((await ultimoMail(admin, 'ana@sur.test')).enlace));
  assert.equal((await ingresar(ana, authAna, 'ana')).status, 200);
});

test('IT-04 los permisos por grupo se aplican: un operativo no gestiona usuarios', opciones, async () => {
  assert.equal((await ana.get('/api/usuarios')).status, 403);
  assert.equal((await ana.get('/api/reportes/tiempos')).status, 403);
  assert.equal((await ana.get('/api/documentos')).status, 200);
});

test('IT-05 un documento que exige escritura pública se rechaza (RD-02)', opciones, async () => {
  const r = await ana.post('/api/documentos', { titulo: 'Compraventa', tipo: 'Escritura pública', diasVencimiento: 7,
    firmantes: [{ nombre: 'X', email: 'x@mail.test' }], archivo: PDF.toString('base64'), tipoMime: 'application/pdf' });
  assert.equal(r.status, 422);
});

test('IT-06 circuito completo: dos firmantes en orden firman con passkey y el documento se completa', opciones, async () => {
  estado.doc = await crearYEnviar(ana, 'Contrato de locación Dpto 4B', [{ nombre: 'Juan Pérez', email: 'juan@mail.test' }, { nombre: 'Carla Ruiz', email: 'carla@mail.test' }]);
  assert.equal(await ultimoMail(admin, 'carla@mail.test'), undefined, 'en orden secuencial, el segundo todavía no fue invitado');
  const tJuan = tokenDe((await ultimoMail(admin, 'juan@mail.test')).enlace);
  assert.equal((await firmarComo(tJuan, authJuan)).status, 200);
  estado.tJuan = tJuan;
  const tCarla = tokenDe((await ultimoMail(admin, 'carla@mail.test')).enlace);
  assert.equal((await firmarComo(tCarla, authCarla)).status, 200);
  const d = await ana.get(`/api/documentos/${estado.doc}`);
  assert.equal(d.datos.documento.estado, 'Completo');
  assert.equal(d.datos.integridad.integra, true);
  assert.deepEqual(d.datos.eventos.map((e) => e.tipo), ['carga', 'envio', 'firma', 'firma', 'completo']);
  assert.match((await ultimoMail(admin, 'juan@mail.test')).asunto, /Documento firmado/);
  estado.tJuanCopia = tokenDe((await ultimoMail(admin, 'juan@mail.test')).enlace);
});

test('IT-07 una firma no se puede repetir: ni con el enlace de invitación ni con el de la copia', opciones, async () => {
  assert.equal((await firmarComo(estado.tJuan, authJuan)).status, 409, 'el enlace de invitación ya no permite firmar');
  assert.equal((await firmarComo(estado.tJuanCopia, authJuan)).status, 403, 'el enlace de la copia nunca permite firmar');
});

test('IT-08 se emite el certificado y la verificación pública lo valida', opciones, async () => {
  const e = await ana.post(`/api/documentos/${estado.doc}/certificado`);
  assert.equal(e.status, 201, JSON.stringify(e.datos));
  const cert = (await ana.get(`/api/certificados/${e.datos.id}.json`)).datos;
  const pdf = (await ana.get(`/api/certificados/${e.datos.id}.pdf`)).datos;
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  estado.cert = cert;
  const v = await publico.post('/api/verificar', { documento: PDF.toString('base64'), certificado: cert });
  assert.equal(v.datos.integro, true, JSON.stringify(v.datos.chequeos));
  assert.equal(v.datos.chequeos.length, 9);
  assert.equal(v.datos.emisorConfirmado, true);
});

test('IT-09 la verificación detecta un documento alterado y un certificado manipulado', opciones, async () => {
  const alterado = Buffer.from(PDF.toString().replace('Catalog', 'Catalogo'));
  assert.equal((await publico.post('/api/verificar', { documento: alterado.toString('base64'), certificado: estado.cert })).datos.integro, false);
  const trucho = structuredClone(estado.cert); trucho.dossier.titulo = 'Otro contrato';
  assert.equal((await publico.post('/api/verificar', { documento: PDF.toString('base64'), certificado: trucho })).datos.integro, false);
});

test('IT-10 si el archivo se modifica después del envío, la firma se rechaza y el documento se bloquea', opciones, async () => {
  const id = await crearYEnviar(ana, 'Garantía Pérez', [{ nombre: 'Juan Pérez', email: 'juan2@mail.test' }]);
  fs.writeFileSync(path.join(almacenDir, 'documentos', `${id}.pdf`), Buffer.concat([PDF, Buffer.from('% agregado\n')]));
  const r = await firmarComo(tokenDe((await ultimoMail(admin, 'juan2@mail.test')).enlace), new AutenticadorSoftware(ORIGEN, 'localhost'));
  assert.equal(r.status, 409);
  const d = await ana.get(`/api/documentos/${id}`);
  assert.equal(d.datos.documento.estado, 'Bloqueado');
  assert.ok(d.datos.eventos.some((e) => e.tipo === 'incidente'));
});

test('IT-11 un firmante rechaza con motivo y el documento queda rechazado', opciones, async () => {
  const id = await crearYEnviar(ana, 'Inventario Dpto 4B', [{ nombre: 'Luis Gómez', email: 'luis@mail.test' }]);
  const t = tokenDe((await ultimoMail(admin, 'luis@mail.test')).enlace);
  assert.equal((await publico.post(`/api/firma/${t}/rechazar`, { motivo: '' })).status, 400);
  assert.equal((await publico.post(`/api/firma/${t}/rechazar`, { motivo: 'El inventario no coincide' })).status, 200);
  const d = await ana.get(`/api/documentos/${id}`);
  assert.equal(d.datos.documento.estado, 'Rechazado');
  assert.equal(d.datos.documento.motivoRechazo, 'El inventario no coincide');
});

test('IT-12 un certificado no se emite si el documento no está completo', opciones, async () => {
  const id = await crearYEnviar(ana, 'Conformidad', [{ nombre: 'Pía', email: 'pia@mail.test' }]);
  const r = await ana.post(`/api/documentos/${id}/certificado`);
  assert.equal(r.status, 409);
  assert.match(r.datos.error, /Faltan: Pía/);
});

test('IT-13 la trazabilidad y el reporte de sesiones muestran lo ocurrido', opciones, async () => {
  const t = await admin.get(`/api/auditoria/documentos/${estado.doc}`);
  assert.equal(t.status, 200);
  assert.equal(t.datos.integridad.integra, true);
  assert.ok(t.datos.trazabilidad.some((x) => x.usuario === 'firmante:juan@mail.test' && x.campo === 'estado' && x.valor_nuevo === 'firmado'));
  const s = await admin.get('/api/auditoria/sesiones');
  const a = s.datos.resumen.find((x) => x.usuario === 'admin');
  assert.ok(Number(a.logins_exitosos) >= 1 && Number(a.logins_fallidos) >= 1);
  // Los intentos con un usuario inexistente no son de ninguna organización: no se muestran.
  assert.ok(!s.datos.resumen.some((x) => x.usuario === '(desconocido)'));
  assert.ok(!s.datos.detalle.some((x) => x.nombre_usuario === '(desconocido)'));
  // La trazabilidad viene lista para mostrar.
  assert.ok(t.datos.trazabilidad.every((x) => x.sujeto && x.campoNombre && x.operacionNombre));
});

test('IT-13b la auditoría y el tablero se exportan a Excel', opciones, async () => {
  for (const ruta of [`/api/auditoria/documentos/${estado.doc}/excel`, '/api/auditoria/sesiones/excel', '/api/reportes/tablero/excel?periodo=30']) {
    const r = await admin.get(ruta);
    assert.equal(r.status, 200, ruta);
    assert.ok(Buffer.isBuffer(r.datos) && r.datos.length > 0, ruta);
  }
  const t = await admin.get('/api/reportes/tablero?periodo=365');
  assert.equal(t.status, 200);
  assert.ok(t.datos.kpis.enviados >= 1);
});

test('IT-14 los reportes de gestión cruzan los datos', opciones, async () => {
  const r1 = await admin.get('/api/reportes/tiempos');
  assert.ok(r1.datos.some((x) => x.tipo === 'Locación' && x.documentos === 1));
  const r2 = await admin.get('/api/reportes/resultados');
  const fila = r2.datos.find((x) => x.usuario === 'ana');
  assert.equal(fila.completados, 1); assert.equal(fila.rechazados, 1); assert.equal(fila.bloqueados, 1);
});

test('IT-15 un grupo no puede contener a un grupo que ya lo contiene (Composite sin ciclos)', opciones, async () => {
  const g = (await admin.get('/api/grupos')).datos.find((x) => x.codigo === 'OPERATIVO');
  const r = await admin.put(`/api/grupos/${g.id}`, { permisos: g.permisos, hijos: ['GERENCIA'] });
  assert.equal(r.status, 400);
});

test('IT-16 recuperar la clave: respuesta neutra y nueva passkey por enlace de un solo uso', opciones, async () => {
  const r = await new Cliente().post('/api/recuperar', { email: 'nadie@mail.test' });
  const r2 = await new Cliente().post('/api/recuperar', { email: 'ana@sur.test' });
  assert.equal(r.datos.mensaje, r2.datos.mensaje, 'no revela si el email existe');
  const nueva = new AutenticadorSoftware(ORIGEN, 'localhost');
  let mail;
  for (let i = 0; i < 60 && !mail; i++) {              // la respuesta es inmediata y el email se envía después
    mail = (await admin.get('/api/dev/buzon')).datos.find((m) => m.para === 'ana@sur.test' && m.asunto.includes('Recuperar'));
    if (!mail) await new Promise((ok) => setTimeout(ok, 50));
  }
  const t = tokenDe(mail.enlace);
  await registrarConEnlace(new Cliente(), nueva, t);
  assert.equal((await new Cliente().get(`/api/enlaces/${t}`)).status, 404, 'el enlace no se reutiliza');
  assert.equal((await ingresar(new Cliente(), authAna, 'ana')).status, 401, 'la passkey anterior quedó revocada');
  assert.equal((await ingresar(ana, nueva, 'ana')).status, 200);
  estado.authAna = nueva;
});

test('IT-17 cambiar la clave: el usuario con sesión registra otra passkey y la anterior deja de valer', opciones, async () => {
  const otra = new AutenticadorSoftware(ORIGEN, 'localhost');
  const o = await ana.post('/api/cuenta/clave/opciones');
  assert.equal((await ana.post('/api/cuenta/clave/verificar', { response: otra.crear(o.datos) })).status, 200);
  assert.equal((await ingresar(new Cliente(), estado.authAna, 'ana')).status, 401);
  assert.equal((await ingresar(new Cliente(), otra, 'ana')).status, 200);
});

test('IT-18 resetear la clave revoca la passkey: el usuario ya no puede ingresar con ella', opciones, async () => {
  assert.equal((await admin.post(`/api/usuarios/${estado.anaId}/resetear`)).status, 200);
  assert.equal((await ingresar(new Cliente(), authAna, 'ana')).status, 401);
  const nueva = new AutenticadorSoftware(ORIGEN, 'localhost');
  await registrarConEnlace(new Cliente(), nueva, tokenDe((await ultimoMail(admin, 'ana@sur.test')).enlace));
  assert.equal((await ingresar(new Cliente(), nueva, 'ana')).status, 200);
});

test('IT-19 eliminar es baja lógica y cerrar sesión queda registrado', opciones, async () => {
  assert.equal((await admin.pedir('DELETE', `/api/usuarios/${estado.anaId}`)).status, 200);
  assert.equal((await ana.get('/api/documentos')).status, 403, 'la sesión de un usuario dado de baja pierde los permisos');
  assert.equal((await admin.post('/api/sesion/cerrar')).status, 200);
  assert.equal((await admin.get('/api/sesion')).status, 401);
});
