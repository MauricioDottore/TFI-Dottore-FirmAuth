// Ayudas compartidas por las pruebas de integración: servidor real, base descartable y un cliente HTTP con cookies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AutenticadorSoftware } from './autenticadorSoftware.js';

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
// Deja la base vacía. Es lo único de las pruebas que depende del motor (ver scripts/sqlserver para la variante de SQL Server).
export async function reiniciarBase() {
  const { default: sql } = await import('mssql');
  const url = process.env.DATABASE_URL_TEST;
  const nombre = /Database=([^;]+)/i.exec(url)[1];
  const maestro = await new sql.ConnectionPool(url.replace(/Database=[^;]+/i, 'Database=master')).connect();
  await maestro.request().batch(`IF DB_ID(N'${nombre}') IS NOT NULL BEGIN ALTER DATABASE [${nombre}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${nombre}]; END`);
  await maestro.request().batch(`CREATE DATABASE [${nombre}]`);
  await maestro.close();
}
export const tokenDe = (enlace) => new URL(enlace).searchParams.get('t');

export class Cliente {
  constructor(origen, cabeceras = {}) { this.origen = origen; this.cookie = ''; this.cabeceras = cabeceras; }
  async pedir(metodo, ruta, cuerpo, crudo, cabeceras = {}) {
    const r = await fetch(this.origen + ruta, { method: metodo, headers: { 'content-type': 'application/json', cookie: this.cookie, ...this.cabeceras, ...cabeceras },
      body: crudo ?? (cuerpo ? JSON.stringify(cuerpo) : undefined) });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') ?? '';
    return { status: r.status, cabeceras: r.headers, datos: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  }
  get = (ruta, cabeceras) => this.pedir('GET', ruta, undefined, undefined, cabeceras);
  post = (ruta, cuerpo = {}, cabeceras) => this.pedir('POST', ruta, cuerpo, undefined, cabeceras);
  put = (ruta, cuerpo = {}) => this.pedir('PUT', ruta, cuerpo);
  delete = (ruta) => this.pedir('DELETE', ruta);
}

// Levanta el sistema completo en un puerto y deja una sesión de administrador iniciada.
export async function iniciarEntorno({ puerto }) {
  const ORIGEN = `http://localhost:${puerto}`;
  const almacenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'firmauth-t-'));
  const clavesDir = `${almacenDir}-claves`;
  Object.assign(process.env, { DATABASE_URL: process.env.DATABASE_URL_TEST, ALMACEN_DIR: almacenDir, EMISOR_CLAVE_DIR: clavesDir, ORIGEN, RP_ID: 'localhost', NODE_ENV: 'test' });
  const db = await import('../app/db.js');
  await reiniciarBase(db);
  const { inicializar } = await import('../scripts/inicializar.js');
  const { enlace } = await inicializar();
  const { crearApp } = await import('../app/servidor.js');
  const servidor = await new Promise((ok) => { const s = crearApp().listen(puerto, () => ok(s)); });
  const nuevoCliente = () => new Cliente(ORIGEN);
  const nuevoAutenticador = (opciones) => new AutenticadorSoftware(ORIGEN, 'localhost', opciones);

  const admin = nuevoCliente(), authAdmin = nuevoAutenticador();
  const registrarConEnlace = async (cliente, auth, t) => {
    const o = await cliente.post(`/api/enlaces/${t}/opciones`);
    assert.equal(o.status, 200, JSON.stringify(o.datos));
    const v = await cliente.post(`/api/enlaces/${t}/verificar`, { response: auth.crear(o.datos) });
    assert.equal(v.status, 200, JSON.stringify(v.datos));
  };
  const ingresar = async (cliente, auth, usuario) => {
    const o = await cliente.post('/api/sesion/opciones', { usuario });
    let response;
    try { response = auth.obtener(o.datos); } catch { response = { id: 'inexistente', response: {} }; }
    return cliente.post('/api/sesion', { response });
  };
  await registrarConEnlace(admin, authAdmin, tokenDe(enlace));
  assert.equal((await ingresar(admin, authAdmin, 'admin')).status, 200);

  // Los emails llegan al buzón; algunos se envían después de responder, por eso se espera.
  const esperarMail = async (para, asunto, cliente = admin) => {
    for (let i = 0; i < 60; i++) {
      const m = (await cliente.get('/api/dev/buzon')).datos.find((x) => x.para === para && (!asunto || x.asunto.includes(asunto)));
      if (m) return m;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error(`No llegó el email a ${para}`);
  };
  const ultimoMail = async (para) => (await admin.get('/api/dev/buzon')).datos.find((m) => m.para === para);
  const firmarComo = async (t, auth) => {
    const c = nuevoCliente();
    const info = await c.get(`/api/firma/${t}`);
    if (!info.datos.tienePasskey) {
      const o = await c.post(`/api/firma/${t}/passkey/opciones`);
      await c.post(`/api/firma/${t}/passkey/verificar`, { response: auth.crear(o.datos) });
    }
    const o = await c.post(`/api/firma/${t}/opciones`);
    if (o.status !== 200) return o;
    return c.post(`/api/firma/${t}/firmar`, { response: auth.obtener(o.datos) });
  };
  const crearYEnviar = async (titulo, emails, secuencial = false, cliente = admin) => {
    const r = await cliente.post('/api/documentos', { titulo, tipo: 'Locación', ordenSecuencial: secuencial, diasVencimiento: 7,
      firmantes: emails.map((e, i) => ({ nombre: `Firmante ${i + 1}`, email: e })), archivo: PDF.toString('base64'), tipoMime: 'application/pdf' });
    assert.equal(r.status, 201, JSON.stringify(r.datos));
    assert.equal((await cliente.post(`/api/documentos/${r.datos.id}/enviar`)).status, 200);
    return r.datos.id;
  };
  const cerrar = async () => {
    await new Promise((ok) => servidor.close(ok));
    await db.cerrarPool();
    fs.rmSync(almacenDir, { recursive: true, force: true });
    fs.rmSync(clavesDir, { recursive: true, force: true });
  };
  return { ORIGEN, db, admin, authAdmin, nuevoCliente, nuevoAutenticador, registrarConEnlace, ingresar, esperarMail, ultimoMail, firmarComo, crearYEnviar, cerrar, almacenDir, clavesDir };
}
