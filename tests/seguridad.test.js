// Pruebas de la seguridad de la aplicación: sesiones, cabeceras, límites, aislamiento entre organizaciones y enlaces.
// Requiere DATABASE_URL_TEST (una base descartable). Si no está definida, se omite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { iniciarEntorno, tokenDe, PDF } from './ayudas.js';

const opciones = { skip: !process.env.DATABASE_URL_TEST && 'Definí DATABASE_URL_TEST para correr las pruebas de seguridad' };
let E;
before(async () => { if (process.env.DATABASE_URL_TEST) E = await iniciarEntorno({ puerto: 4197 }); });
after(async () => { if (E) await E.cerrar(); });

test('SG-01 la política de contenido es estricta y las respuestas de la API no se guardan en cachés', opciones, async () => {
  const r = await E.nuevoCliente().get('/index.html');
  const csp = r.cabeceras.get('content-security-policy');
  assert.match(csp, /default-src 'self'/); assert.match(csp, /script-src 'self'(;|$)/); assert.match(csp, /style-src 'self'(;|$)/);
  assert.ok(!/unsafe-inline|unsafe-eval|\*/.test(csp), 'no admite scripts ni estilos en línea');
  for (const h of ['x-content-type-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy', 'x-request-id']) assert.ok(r.cabeceras.get(h), h);
  assert.equal(r.cabeceras.get('strict-transport-security'), null, 'HSTS solo se envía sobre HTTPS');
  assert.equal((await E.admin.get('/api/sesion')).cabeceras.get('cache-control'), 'no-store');
  const html = fs.readdirSync('public').filter((f) => f.endsWith('.html')).map((f) => fs.readFileSync(path.join('public', f), 'utf8')).join('\n');
  assert.ok(!/<script(?![^>]*\ssrc=)/.test(html) && !/\sstyle="/.test(html) && !/\son\w+="/.test(html), 'las páginas no tienen scripts, estilos ni manejadores en línea');
  assert.ok(!fs.readFileSync('public/estilos.css', 'utf8').includes('googleapis'), 'las tipografías se sirven desde el propio sistema');
});

test('SG-02 un pedido que modifica datos y viene de otro sitio se rechaza (CSRF)', opciones, async () => {
  assert.equal((await E.admin.post('/api/sesion/cerrar', {}, { origin: 'http://sitio-malicioso.test' })).status, 403);
  assert.equal((await E.admin.post('/api/documentos', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await E.admin.get('/api/sesion', { origin: 'http://sitio-malicioso.test' })).status, 200, 'las lecturas no se bloquean');
  assert.equal((await E.admin.get('/api/sesion')).status, 200, 'la sesión sigue activa');
});

test('SG-03 al iniciar sesión cambia el identificador de sesión (no hay fijación de sesión)', opciones, async () => {
  const c = E.nuevoCliente();
  await c.post('/api/sesion/opciones', { usuario: 'admin' });
  const antes = c.cookie;
  assert.match(antes, /^fa_sid=/);
  assert.equal((await E.ingresar(c, E.authAdmin, 'admin')).status, 200);
  assert.notEqual(c.cookie, antes);
  const vieja = E.nuevoCliente(); vieja.cookie = antes;
  assert.equal((await vieja.get('/api/sesion')).status, 401, 'el identificador anterior ya no sirve');
  assert.equal((await c.get('/api/sesion')).status, 200);
});

test('SG-04 los pedidos sin sesión no consumen memoria del servidor', opciones, async () => {
  const { cantidadSesiones } = await import('../app/sesiones.js');
  const antes = cantidadSesiones();
  for (let i = 0; i < 200; i++) await fetch(`${E.ORIGEN}/api/sesion`);
  assert.equal(cantidadSesiones(), antes);
});

test('SG-05 la sesión vence por inactividad y la cookie es HttpOnly y SameSite=Strict', opciones, async () => {
  const c = E.nuevoCliente();
  const r = await c.post('/api/sesion/opciones', { usuario: 'admin' });
  const cookie = r.cabeceras.get('set-cookie');
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
  assert.equal((await E.ingresar(c, E.authAdmin, 'admin')).status, 200);
  process.env.SESION_INACTIVIDAD_MIN = '0.0005';                 // 30 milisegundos
  await new Promise((ok) => setTimeout(ok, 120));
  const despues = await c.get('/api/sesion');
  delete process.env.SESION_INACTIVIDAD_MIN;
  assert.equal(despues.status, 401);
});

test('SG-06 el ingreso no revela si un usuario existe', opciones, async () => {
  const dato = async (u) => (await E.nuevoCliente().post('/api/sesion/opciones', { usuario: u })).datos;
  const real = await dato('admin'), falso = await dato('usuario.inexistente'), falso2 = await dato('usuario.inexistente');
  assert.equal(real.allowCredentials.length, 1);
  assert.equal(falso.allowCredentials.length, 1, 'un usuario inexistente también recibe una credencial');
  assert.deepEqual(falso.allowCredentials, falso2.allowCredentials, 'y es siempre la misma');
  assert.notEqual(falso.allowCredentials[0].id, real.allowCredentials[0].id);
});

test('SG-07 tras varios intentos fallidos el usuario se bloquea unos minutos', opciones, async () => {
  const r = await E.admin.post('/api/usuarios', { nombreUsuario: 'bloqueo', email: 'bloqueo@sur.test', grupos: ['OPERATIVO'] });
  assert.equal(r.status, 201);
  const auth = E.nuevoAutenticador();
  await E.registrarConEnlace(E.nuevoCliente(), auth, tokenDe((await E.esperarMail('bloqueo@sur.test')).enlace));
  const ajena = E.nuevoAutenticador();
  for (let i = 0; i < 5; i++) assert.equal((await E.ingresar(E.nuevoCliente(), ajena, 'bloqueo')).status, 401);
  const bloqueado = await E.ingresar(E.nuevoCliente(), auth, 'bloqueo');
  assert.equal(bloqueado.status, 429, 'ni siquiera con la passkey correcta');
  assert.match(bloqueado.datos.error, /intentos fallidos/);
  assert.equal((await E.ingresar(E.nuevoCliente(), E.authAdmin, 'admin')).status, 200, 'otros usuarios no se afectan');
});

test('SG-08 los límites de intentos frenan el abuso del ingreso, la recuperación y la verificación pública', opciones, async () => {
  const { configurarLimites } = await import('../app/limites.js');
  configurarLimites({ activos: true, login: [3, 60000], recuperar: [2, 60000], verificar: [2, 60000] });
  try {
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push((await E.nuevoCliente().post('/api/sesion/opciones', { usuario: 'admin' })).status);
    assert.deepEqual(estados, [200, 200, 200, 429, 429]);
    const rec = [];
    for (let i = 0; i < 3; i++) rec.push((await E.nuevoCliente().post('/api/recuperar', { email: `x${i}@sur.test` })).status);
    assert.deepEqual(rec, [200, 200, 429]);
    const ver = [];
    for (let i = 0; i < 3; i++) ver.push((await E.nuevoCliente().post('/api/verificar', { documento: PDF.toString('base64'), certificado: {} })).status);
    assert.deepEqual(ver, [200, 200, 429]);
  } finally { configurarLimites(); }
  configurarLimites({ activos: true, recuperarEmail: [2, 60000] });
  try {
    const r = [];
    for (let i = 0; i < 3; i++) r.push((await E.nuevoCliente().post('/api/recuperar', { email: 'mismo@sur.test' })).status);
    assert.deepEqual(r, [200, 200, 429], 'también se limita por email, aunque cambie el origen');
  } finally { configurarLimites(); }
});

test('SG-09 el enlace de la copia solo sirve para ver el documento: no permite firmar ni rechazar', opciones, async () => {
  const a = 'copia1@mail.test', b = 'copia2@mail.test';
  const id = await E.crearYEnviar('Contrato con copias', [a, b]);
  for (const e of [a, b]) assert.equal((await E.firmarComo(tokenDe((await E.esperarMail(e, 'Te invitan')).enlace), E.nuevoAutenticador())).status, 200);
  const copia = tokenDe((await E.esperarMail(a, 'Documento firmado')).enlace);
  const c = E.nuevoCliente();
  assert.equal((await c.get(`/api/firma/${copia}`)).status, 200);
  const pdf = await c.get(`/api/firma/${copia}/archivo`);
  assert.equal(pdf.status, 200);
  assert.match(pdf.cabeceras.get('content-disposition'), /inline/); assert.equal(pdf.cabeceras.get('x-content-type-options'), 'nosniff');
  assert.equal((await c.post(`/api/firma/${copia}/opciones`)).status, 403);
  assert.equal((await c.post(`/api/firma/${copia}/rechazar`, { motivo: 'no quiero' })).status, 403);
  assert.equal((await c.post(`/api/firma/${copia}/firmar`, { response: {} })).status, 403);
  assert.equal((await E.admin.get(`/api/documentos/${id}`)).datos.documento.estado, 'Completo');
});

test('SG-10 una organización no ve ni modifica los grupos, usuarios ni documentos de otra', opciones, async () => {
  const { inicializar } = await import('../scripts/inicializar.js');
  const idDoc = await E.crearYEnviar('Documento de la organización uno', ['uno@mail.test']);
  const gruposUno = (await E.admin.get('/api/grupos')).datos;
  const { enlace } = await inicializar({ organizacion: 'Estudio Dos', cuit: '30111111118', admin: 'otro', email: 'otro@dos.test' });
  const otro = E.nuevoCliente(), authOtro = E.nuevoAutenticador();
  await E.registrarConEnlace(otro, authOtro, tokenDe(enlace));
  assert.equal((await E.ingresar(otro, authOtro, 'otro')).status, 200);
  const gruposDos = (await otro.get('/api/grupos')).datos;
  assert.equal(gruposDos.length, gruposUno.length, 'cada organización tiene sus propios grupos base');
  assert.ok(gruposDos.every((g) => !gruposUno.some((u) => u.id === g.id)), 'y son grupos distintos');
  assert.equal((await otro.put(`/api/grupos/${gruposUno[0].id}`, { permisos: [], hijos: [] })).status, 404);
  assert.equal((await otro.delete(`/api/grupos/${gruposUno[0].id}`)).status, 404);
  assert.equal((await otro.get(`/api/documentos/${idDoc}`)).status, 404);
  assert.equal((await otro.post(`/api/documentos/${idDoc}/certificado`)).status, 404);
  assert.deepEqual((await otro.get('/api/usuarios')).datos.map((u) => u.nombre_usuario), ['otro']);
  assert.ok(!(await E.admin.get('/api/usuarios')).datos.some((u) => u.nombre_usuario === 'otro'));
  const alta = await otro.post('/api/usuarios', { nombreUsuario: 'otro.ope', email: 'ope@dos.test', grupos: ['OPERATIVO'] });
  assert.equal(alta.status, 201);
  const org = (await E.db.consulta("SELECT g.organizacion_id FROM usuario_grupo ug JOIN grupo g ON g.id = ug.grupo_id WHERE ug.usuario_id = $1", [alta.datos.id]))[0].organizacion_id;
  assert.equal(org, (await E.db.consulta("SELECT organizacion_id FROM usuario WHERE nombre_usuario = 'otro'"))[0].organizacion_id);
  assert.equal((await otro.post('/api/usuarios', { nombreUsuario: 'otro.x', email: 'x@dos.test', grupos: ['GRUPO_QUE_NO_EXISTE'] })).status, 400);
});

test('SG-11 una organización no puede quedarse sin quien administre usuarios y grupos', opciones, async () => {
  const yo = (await E.admin.get('/api/usuarios')).datos.find((u) => u.nombre_usuario === 'admin');
  assert.equal((await E.admin.put(`/api/usuarios/${yo.id}`, { grupos: [] })).status, 409, 'no puede quitarse a sí mismo los permisos');
  const grupos = (await E.admin.get('/api/grupos')).datos;
  const adm = grupos.find((g) => g.codigo === 'ADMIN_SEG');
  assert.equal((await E.admin.put(`/api/grupos/${adm.id}`, { permisos: [], hijos: [] })).status, 409, 'ni vaciar el grupo que los otorga');
  assert.equal((await E.admin.delete(`/api/usuarios/${yo.id}`)).status, 409);
  assert.equal((await E.admin.get('/api/usuarios')).status, 200, 'sigue pudiendo administrar');
});

test('SG-12 la configuración de producción exige HTTPS y un RP ID coherente, y el registro oculta los secretos', opciones, async () => {
  const { Configuracion } = await import('../src/infra/configuracion.js');
  assert.throws(() => Configuracion.validar({ produccion: true, origen: 'http://firmauth.test', rpId: 'firmauth.test' }), /https/);
  assert.throws(() => Configuracion.validar({ produccion: true, origen: 'https://app.firmauth.test', rpId: 'otro.test' }), /RP_ID/);
  assert.doesNotThrow(() => Configuracion.validar({ produccion: false, origen: 'http://localhost:4000', rpId: 'localhost' }));
  const { log } = await import('../app/log.js');
  const escrito = []; const original = process.stdout.write.bind(process.stdout);
  process.env.LOG_NIVEL = 'info'; process.stdout.write = (t) => { escrito.push(String(t)); return true; };
  try { log.info({ token: 'SECRETO-123', enlace: 'http://x/?t=SECRETO-456', cookie: 'fa_sid=SECRETO-789', usuario: 'ana' }, 'prueba'); } finally { process.stdout.write = original; delete process.env.LOG_NIVEL; }
  const linea = escrito.join('');
  assert.ok(linea.includes('ana') && linea.includes('[oculto]') && !/SECRETO/.test(linea));
});
