import { crearRouter, parametrosComunes } from './router.js';
import { ErrorHttp } from './errores.js';
import { texto, email as validarEmail, codigos } from './validacion.js';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { Configuracion } from '../src/infra/configuracion.js';
import { Grupo, PermisoSimple } from '../src/seguridad/permisos.js';
import { consulta, tx, json, lista } from './db.js';
import { createHmac, randomBytes } from 'node:crypto';
import { sha256hex } from './cripto.js';
import { Notificador } from './correo.js';
import { permisosDe, requiereSesion, requierePermiso, opcionesRegistro, verificarRegistro, crearEnlace } from './seguridad.js';
import { obtenerSesion, leerSesion, regenerar, cerrar } from './sesiones.js';
import { limite } from './limites.js';
import { log } from './log.js';

const r = crearRouter();
parametrosComunes(r);
const cfg = () => Configuracion.obtener().valores;
const ip = (req) => (req.ip ?? '').replace('::ffff:', '') || null;
const enlaceUrl = (t) => `${cfg().origen}/registrar.html?t=${t}`;
const NOMBRE = /^[a-z0-9._-]{3,40}$/;
const SECRETO_ID = randomBytes(32);          // para identificadores de credencial falsos, estables durante la vida del proceso
const INTENTOS_MAX = Number(process.env.LOGIN_INTENTOS_MAX ?? 5);
const idFalso = (nombre) => createHmac('sha256', SECRETO_ID).update(nombre).digest().subarray(0, 16).toString('base64url');

// ---------- Iniciar y cerrar sesión (RF-15, RF-16) ----------
r.get('/sesion', async (req, res) => {
  const s = leerSesion(req);
  if (!s?.usuario) return res.status(401).json({ error: 'Sin sesión' });
  res.json({ usuario: s.usuario, permisos: await permisosDe(s.usuario.nombre) });
});

r.post('/sesion/opciones', limite('login'), async (req, res) => {
  const s = obtenerSesion(req, res);
  const nombre = String(req.body?.usuario ?? '').trim().toLowerCase().slice(0, 40);
  const creds = await consulta(`SELECT cr.id, cr.transportes FROM credencial cr JOIN usuario u ON u.id = cr.usuario_id
    WHERE u.nombre_usuario = $1 AND u.activo = 1 AND cr.revocada = 0`, [nombre]);
  // Un usuario inexistente o sin passkey recibe una credencial falsa estable: la respuesta no revela si el usuario existe.
  const permitidas = creds.length ? creds.map((c) => ({ id: c.id, transports: json(c.transportes) ?? undefined })) : [{ id: idFalso(nombre), transports: ['internal'] }];
  const opciones = await generateAuthenticationOptions({ rpID: cfg().rpId, userVerification: 'required', allowCredentials: permitidas });
  s.ingreso = { challenge: opciones.challenge, usuario: nombre };
  res.json(opciones);
});

r.post('/sesion', limite('login'), async (req, res) => {
  const s = obtenerSesion(req, res);
  const pendiente = s.ingreso; s.ingreso = null;
  if (pendiente && (await consulta(`SELECT count(*) AS n FROM auditoria_sesion WHERE nombre_usuario = $1 AND tipo = 'login' AND exito = 0
      AND fecha > DATEADD(MINUTE, -15, SYSDATETIMEOFFSET()) AND fecha > COALESCE((SELECT MAX(fecha) FROM auditoria_sesion WHERE nombre_usuario = $1 AND tipo = 'login' AND exito = 1), CAST('0001-01-01' AS DATETIMEOFFSET))`,
  [pendiente.usuario]))[0].n >= INTENTOS_MAX) return res.status(429).json({ error: 'Demasiados intentos fallidos con este usuario. Esperá 15 minutos o recuperá el acceso.' });
  const response = req.body?.response;
  const fila = pendiente && response?.id ? (await consulta(`SELECT cr.*, u.id AS uid, u.nombre_usuario, u.organizacion_id
    FROM credencial cr JOIN usuario u ON u.id = cr.usuario_id
    WHERE cr.id = $1 AND cr.revocada = 0 AND u.activo = 1 AND u.nombre_usuario = $2`, [response.id, pendiente.usuario]))[0] : null;
  let exito = false;
  if (fila) {
    try {
      const v = await verifyAuthenticationResponse({ response, expectedChallenge: pendiente.challenge, expectedOrigin: cfg().origen,
        expectedRPID: cfg().rpId, requireUserVerification: true,
        credential: { id: fila.id, publicKey: new Uint8Array(fila.clave_publica), counter: Number(fila.contador) } });
      exito = v.verified;
      if (exito) await consulta('UPDATE credencial SET contador = $1 WHERE id = $2', [BigInt(v.authenticationInfo.newCounter), fila.id]);
    } catch (e) { exito = false; log.warn({ motivo: e.message, origenEsperado: cfg().origen, rpId: cfg().rpId }, 'la passkey no pasó la verificación al iniciar sesión'); }
  } else log.warn({ usuario: pendiente?.usuario ?? null, hayRespuesta: Boolean(response?.id) }, 'inicio de sesión sin credencial que coincida (usuario inexistente, passkey revocada o sin desafío pendiente)');
  await consulta('EXEC sp_registrar_sesion @usuario = $1, @tipo = $2, @exito = $3, @ip = $4', [pendiente?.usuario ?? '(desconocido)', 'login', exito, ip(req)]);
  if (!exito) return res.status(401).json({ error: 'No se pudo iniciar sesión con esa passkey' });
  const nueva = regenerar(req, res, { usuario: { id: fila.uid, nombre: fila.nombre_usuario, organizacionId: fila.organizacion_id } });   // nuevo identificador de sesión
  res.json({ usuario: nueva.usuario, permisos: await permisosDe(fila.nombre_usuario) });
});

r.post('/sesion/cerrar', async (req, res) => {
  const s = leerSesion(req);
  if (s?.usuario) await consulta('EXEC sp_registrar_sesion @usuario = $1, @tipo = $2, @exito = $3, @ip = $4', [s.usuario.nombre, 'logout', true, ip(req)]);
  cerrar(req, res);
  res.json({ ok: true });
});

// ---------- Enlaces de un solo uso: alta, reseteo y recuperación de la clave ----------
async function enlaceValido(t) {
  return (await consulta(`SELECT e.*, u.nombre_usuario, u.activo FROM enlace e JOIN usuario u ON u.id = e.usuario_id
    WHERE e.token_hash = $1 AND e.usado_en IS NULL AND e.vence_en > SYSDATETIMEOFFSET() AND u.activo = 1`, [sha256hex(String(t))]))[0];
}
r.get('/enlaces/:t', limite('enlaces'), async (req, res) => {
  const e = await enlaceValido(req.params.t);
  if (!e) return res.status(404).json({ error: 'El enlace no es válido o venció' });
  res.json({ usuario: e.nombre_usuario, tipo: e.tipo });
});
r.post('/enlaces/:t/opciones', limite('enlaces'), async (req, res) => {
  const e = await enlaceValido(req.params.t);
  if (!e) return res.status(404).json({ error: 'El enlace no es válido o venció' });
  const opciones = await opcionesRegistro({ userId: `u:${e.usuario_id}`, userName: e.nombre_usuario });
  obtenerSesion(req, res).registro = { challenge: opciones.challenge, usuarioId: e.usuario_id, enlaceId: e.id };
  res.json(opciones);
});
async function guardarPasskeyUsuario(c, usuarioId, cred) {
  await c.query('UPDATE credencial SET revocada = 1 WHERE usuario_id = $1 AND revocada = 0', [usuarioId]); // revoca las anteriores
  await c.query(`INSERT INTO credencial(id, usuario_id, clave_publica, contador, tipo_dispositivo, respaldada, transportes)
    VALUES ($1, $2, $3, $4, $5, $6, $7)`, [cred.id, usuarioId, cred.clavePublica, cred.contador, cred.tipo, cred.respaldada, cred.transportes]);
}
r.post('/enlaces/:t/verificar', limite('enlaces'), async (req, res) => {
  const s = obtenerSesion(req, res);
  const e = await enlaceValido(req.params.t);
  if (!e || s.registro?.enlaceId !== e.id) return res.status(404).json({ error: 'El enlace no es válido o venció' });
  try {
    const cred = await verificarRegistro(req.body?.response, s.registro.challenge);
    await tx(e.nombre_usuario, async (c) => {
      await guardarPasskeyUsuario(c, e.usuario_id, cred);
      await c.query('UPDATE enlace SET usado_en = SYSDATETIMEOFFSET() WHERE id = $1', [e.id]);
    });
    s.registro = null;
    res.json({ ok: true, usuario: e.nombre_usuario });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// Recuperar clave (RF-21): respuesta neutra, no revela si el email existe.
r.post('/recuperar', limite('recuperar'), limite('recuperarEmail'), async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase().slice(0, 120);
  res.json({ mensaje: 'Si el email está registrado, te enviamos un enlace para recuperar el acceso.' });
  // El trabajo se hace después de responder para que el tiempo de respuesta no revele si el email existe.
  setImmediate(async () => {
    try {
      const u = (await consulta('SELECT TOP (1) id, nombre_usuario FROM usuario WHERE LOWER(email) = $1 AND activo = 1', [email]))[0];
      if (u) await tx('sistema', async (c) => {
        const t = await crearEnlace(c, u.id, 'recuperacion', 1);
        await new Notificador(c).enviar(email, 'Recuperar el acceso a FirmAuth',
          `Hola ${u.nombre_usuario}. Para registrar una nueva passkey usá este enlace, válido por una hora. Tus passkeys anteriores quedarán revocadas.`, enlaceUrl(t));
      });
    } catch (e) { log.error({ err: e }, 'no se pudo procesar la recuperación de acceso'); }
  });
});

// Cambiar clave (RF-20): el usuario con sesión registra una nueva passkey.
r.post('/cuenta/clave/opciones', requiereSesion, async (req, res) => {
  const opciones = await opcionesRegistro({ userId: `u:${req.usuario.id}`, userName: req.usuario.nombre });
  req.sesion.cambio = { challenge: opciones.challenge };
  res.json(opciones);
});
r.post('/cuenta/clave/verificar', requiereSesion, async (req, res) => {
  if (!req.sesion.cambio) return res.status(400).json({ error: 'Pedí primero las opciones' });
  try {
    const cred = await verificarRegistro(req.body?.response, req.sesion.cambio.challenge);
    await tx(req.usuario.nombre, (c) => guardarPasskeyUsuario(c, req.usuario.id, cred));
    req.sesion.cambio = null;
    res.json({ ok: true });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ---------- Gestionar usuarios (RF-17, RF-18) ----------
r.get('/usuarios', requierePermiso('SEG_USUARIOS'), async (req, res) => {
  const filas = await consulta(`SELECT u.id, u.nombre_usuario, u.email, u.activo,
      (SELECT STRING_AGG(g.codigo, ',') WITHIN GROUP (ORDER BY g.codigo) FROM usuario_grupo ug JOIN grupo g ON g.id = ug.grupo_id WHERE ug.usuario_id = u.id) AS grupos,
      CASE WHEN EXISTS (SELECT 1 FROM credencial cr WHERE cr.usuario_id = u.id AND cr.revocada = 0) THEN CAST(1 AS BIT) ELSE CAST(0 AS BIT) END AS tiene_passkey
    FROM usuario u WHERE u.organizacion_id = $1 ORDER BY u.nombre_usuario`, [req.usuario.organizacionId]);
  res.json(filas.map((u) => ({ ...u, grupos: lista(u.grupos) })));
});

// Los grupos pertenecen a una organización: un usuario solo puede recibir grupos de la suya.
async function asignarGrupos(c, usuarioId, organizacionId, codigosGrupos = []) {
  await c.query('DELETE FROM usuario_grupo WHERE usuario_id = $1', [usuarioId]);
  if (!codigosGrupos.length) return;
  const r2 = await c.query('INSERT INTO usuario_grupo SELECT $1, id FROM grupo WHERE codigo IN (SELECT value FROM OPENJSON($2)) AND organizacion_id = $3', [usuarioId, codigosGrupos, organizacionId]);
  if (r2.rowCount !== new Set(codigosGrupos).size) throw new ErrorHttp(400, 'Alguno de los grupos no existe en tu organización');
}

// Una organización no puede quedar sin nadie que administre usuarios y grupos: se verifica dentro de la transacción.
async function exigirAdministradores(c, organizacionId) {
  const hay = { SEG_USUARIOS: false, SEG_GRUPOS: false };
  for (const u of (await c.query('SELECT nombre_usuario FROM usuario WHERE organizacion_id = $1 AND activo = 1', [organizacionId])).rows) {
    for (const p of (await c.query('SELECT permiso FROM dbo.fn_permisos_usuario($1)', [u.nombre_usuario])).rows) if (p.permiso in hay) hay[p.permiso] = true;
  }
  if (!hay.SEG_USUARIOS || !hay.SEG_GRUPOS) throw new ErrorHttp(409, 'La organización debe conservar al menos un usuario que pueda gestionar usuarios y otro que pueda gestionar grupos');
}

r.post('/usuarios', requierePermiso('SEG_USUARIOS'), async (req, res) => {
  const nombre = String(req.body?.nombreUsuario ?? '').trim().toLowerCase().slice(0, 60);
  let email;
  try { email = validarEmail(req.body?.email); } catch { return res.status(400).json({ error: 'El email no es válido' }); }
  const grupos = codigos(req.body?.grupos, 'Los grupos');
  if (!NOMBRE.test(nombre)) return res.status(400).json({ error: 'El usuario debe tener de 3 a 40 caracteres: letras minúsculas, números, punto, guion o guion bajo' });
  if ((await consulta('SELECT 1 FROM usuario WHERE nombre_usuario = $1', [nombre])).length) return res.status(409).json({ error: 'Ese nombre de usuario ya existe' });
  const id = await tx(req.usuario.nombre, async (c) => {
    const nuevo = (await c.query('INSERT INTO usuario(organizacion_id, nombre_usuario, email) VALUES ($1, $2, $3); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;', [req.usuario.organizacionId, nombre, email])).rows[0].id;
    await asignarGrupos(c, nuevo, req.usuario.organizacionId, grupos);
    const t = await crearEnlace(c, nuevo, 'alta', 72);
    await new Notificador(c).enviar(email, 'Tu acceso a FirmAuth', `Hola ${nombre}. Registrá tu passkey con este enlace, válido por 72 horas.`, enlaceUrl(t));
    return nuevo;
  });
  res.status(201).json({ id });
});

async function usuarioDeLaOrganizacion(req) {
  const u = (await consulta('SELECT * FROM usuario WHERE id = $1 AND organizacion_id = $2', [req.params.id, req.usuario.organizacionId]))[0];
  if (!u) throw new ErrorHttp(404, 'Usuario inexistente');
  return u;
}

r.put('/usuarios/:id', requierePermiso('SEG_USUARIOS'), async (req, res) => {
  const u = await usuarioDeLaOrganizacion(req);
  let email = u.email;
  if (req.body?.email) { try { email = validarEmail(req.body.email); } catch { return res.status(400).json({ error: 'El email no es válido' }); } }
  const grupos = req.body?.grupos === undefined ? null : codigos(req.body.grupos, 'Los grupos');
  await tx(req.usuario.nombre, async (c) => {
    await c.query('UPDATE usuario SET email = $1 WHERE id = $2', [email, u.id]);
    if (grupos) { await asignarGrupos(c, u.id, req.usuario.organizacionId, grupos); await exigirAdministradores(c, req.usuario.organizacionId); }
  });
  res.json({ ok: true });
});

r.delete('/usuarios/:id', requierePermiso('SEG_USUARIOS'), async (req, res) => {
  const u = await usuarioDeLaOrganizacion(req);
  if (u.id === req.usuario.id) return res.status(409).json({ error: 'No podés eliminar tu propio usuario' });
  await tx(req.usuario.nombre, async (c) => {
    await c.query('UPDATE usuario SET activo = 0 WHERE id = $1', [u.id]);   // baja lógica
    await exigirAdministradores(c, req.usuario.organizacionId);
  });
  res.json({ ok: true });
});

r.post('/usuarios/:id/resetear', requierePermiso('SEG_USUARIOS'), async (req, res) => {
  const u = await usuarioDeLaOrganizacion(req);
  if (!u.activo) return res.status(409).json({ error: 'El usuario está dado de baja' });
  await tx(req.usuario.nombre, async (c) => {
    await c.query('UPDATE credencial SET revocada = 1 WHERE usuario_id = $1 AND revocada = 0', [u.id]);
    const t = await crearEnlace(c, u.id, 'reseteo', 24);
    await new Notificador(c).enviar(u.email, 'Se reseteó tu acceso a FirmAuth', `Hola ${u.nombre_usuario}. Un administrador reseteó tu clave. Registrá una nueva passkey con este enlace, válido por 24 horas.`, enlaceUrl(t));
  });
  res.json({ ok: true });
});

// ---------- Gestionar grupos (RF-19), con el patrón Composite ----------
r.get('/permisos', requierePermiso('SEG_GRUPOS'), async (req, res) => {
  res.json(await consulta('SELECT codigo, descripcion FROM permiso ORDER BY codigo'));
});

async function cargarGrupos(organizacionId) {
  const filas = await consulta(`SELECT g.id, g.codigo, g.descripcion,
      (SELECT STRING_AGG(p.codigo, ',') WITHIN GROUP (ORDER BY p.codigo) FROM grupo_permiso gp JOIN permiso p ON p.id = gp.permiso_id WHERE gp.grupo_id = g.id) AS permisos,
      (SELECT STRING_AGG(h.codigo, ',') WITHIN GROUP (ORDER BY h.codigo) FROM grupo_grupo gg JOIN grupo h ON h.id = gg.grupo_hijo_id WHERE gg.grupo_padre_id = g.id) AS hijos,
      (SELECT COUNT(*) FROM usuario_grupo ug JOIN usuario u ON u.id = ug.usuario_id WHERE ug.grupo_id = g.id AND u.activo = 1) AS usuarios
    FROM grupo g WHERE g.organizacion_id = $1 ORDER BY g.codigo`, [organizacionId]);
  return filas.map((g) => ({ ...g, permisos: lista(g.permisos), hijos: lista(g.hijos) }));
}
r.get('/grupos', requierePermiso('SEG_GRUPOS', 'SEG_USUARIOS'), async (req, res) => res.json(await cargarGrupos(req.usuario.organizacionId)));

// Arma el árbol de grupos de la organización con Composite y valida que el cambio no genere un ciclo.
async function validarJerarquia(organizacionId, codigo, hijosNuevos) {
  const grupos = await cargarGrupos(organizacionId);
  const mapa = new Map(grupos.map((g) => [g.codigo, new Grupo(g.codigo, g.descripcion)]));
  if (!mapa.has(codigo)) mapa.set(codigo, new Grupo(codigo, ''));
  for (const g of grupos) {
    if (g.codigo === codigo) continue;
    for (const h of g.hijos) mapa.get(g.codigo).hijos.push(mapa.get(h));
    for (const p of g.permisos) mapa.get(g.codigo).hijos.push(new PermisoSimple(p, p));
  }
  for (const h of hijosNuevos) {
    if (!mapa.has(h)) throw new Error(`No existe el grupo ${h}`);
    mapa.get(codigo).agregar(mapa.get(h)); // lanza un error si hay un ciclo
  }
}

async function guardarGrupo(c, id, organizacionId, { permisos = [], hijos = [] }) {
  await c.query('DELETE FROM grupo_permiso WHERE grupo_id = $1', [id]);
  await c.query('DELETE FROM grupo_grupo WHERE grupo_padre_id = $1', [id]);
  if (permisos.length) {
    const n = await c.query('INSERT INTO grupo_permiso SELECT $1, id FROM permiso WHERE codigo IN (SELECT value FROM OPENJSON($2))', [id, permisos]);
    if (n.rowCount !== new Set(permisos).size) throw new ErrorHttp(400, 'Alguno de los permisos no existe');
  }
  if (hijos.length) await c.query('INSERT INTO grupo_grupo SELECT $1, id FROM grupo WHERE codigo IN (SELECT value FROM OPENJSON($2)) AND organizacion_id = $3', [id, hijos, organizacionId]);
}

r.post('/grupos', requierePermiso('SEG_GRUPOS'), async (req, res) => {
  const org = req.usuario.organizacionId;
  const codigo = String(req.body?.codigo ?? '').trim().toUpperCase().slice(0, 40);
  const descripcion = String(req.body?.descripcion ?? '').trim();
  if (!/^[A-Z0-9_]{3,30}$/.test(codigo) || !descripcion || descripcion.length > 120) return res.status(400).json({ error: 'Código (3 a 30 letras, números o _) y descripción (hasta 120 caracteres) obligatorios' });
  const datosGrupo = { permisos: codigos(req.body?.permisos, 'Los permisos'), hijos: codigos(req.body?.hijos, 'Los grupos contenidos') };
  if ((await consulta('SELECT 1 FROM grupo WHERE codigo = $1 AND organizacion_id = $2', [codigo, org])).length) return res.status(409).json({ error: 'Ese grupo ya existe' });
  try { await validarJerarquia(org, codigo, datosGrupo.hijos); } catch (e) { return res.status(400).json({ error: e.message }); }
  const id = await tx(req.usuario.nombre, async (c) => {
    const nuevo = (await c.query('INSERT INTO grupo(codigo, descripcion, organizacion_id) VALUES ($1, $2, $3); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;', [codigo, descripcion, org])).rows[0].id;
    await guardarGrupo(c, nuevo, org, datosGrupo);
    return nuevo;
  });
  res.status(201).json({ id });
});

async function grupoDeLaOrganizacion(req) {
  const g = (await consulta('SELECT * FROM grupo WHERE id = $1 AND organizacion_id = $2', [req.params.id, req.usuario.organizacionId]))[0];
  if (!g) throw new ErrorHttp(404, 'Grupo inexistente');
  return g;
}

r.put('/grupos/:id', requierePermiso('SEG_GRUPOS'), async (req, res) => {
  const org = req.usuario.organizacionId;
  const g = await grupoDeLaOrganizacion(req);
  const datosGrupo = { permisos: codigos(req.body?.permisos, 'Los permisos'), hijos: codigos(req.body?.hijos, 'Los grupos contenidos') };
  const descripcion = req.body?.descripcion === undefined ? null : texto(req.body.descripcion, 'La descripción', { max: 120 });
  try { await validarJerarquia(org, g.codigo, datosGrupo.hijos); } catch (e) { return res.status(400).json({ error: e.message }); }
  await tx(req.usuario.nombre, async (c) => {
    if (descripcion) await c.query('UPDATE grupo SET descripcion = $1 WHERE id = $2', [descripcion, g.id]);
    await guardarGrupo(c, g.id, org, datosGrupo);
    await exigirAdministradores(c, org);
  });
  res.json({ ok: true });
});

r.delete('/grupos/:id', requierePermiso('SEG_GRUPOS'), async (req, res) => {
  const org = req.usuario.organizacionId;
  const g = (await cargarGrupos(org)).find((x) => String(x.id) === req.params.id);
  if (!g) return res.status(404).json({ error: 'Grupo inexistente' });
  if (g.usuarios > 0) return res.status(409).json({ error: 'El grupo tiene usuarios asignados' });
  await tx(req.usuario.nombre, async (c) => {
    await c.query('DELETE FROM grupo_grupo WHERE grupo_hijo_id = $1', [g.id]);
    await c.query('DELETE FROM usuario_grupo WHERE grupo_id = $1', [g.id]);
    await c.query('DELETE FROM grupo WHERE id = $1', [g.id]);
    await exigirAdministradores(c, org);
  });
  res.json({ ok: true });
});

export default r;
