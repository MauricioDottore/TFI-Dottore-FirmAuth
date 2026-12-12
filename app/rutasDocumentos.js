import { crearRouter, parametrosComunes } from './router.js';
import { ErrorHttp } from './errores.js';
import { opcion, texto } from './validacion.js';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { Configuracion } from '../src/infra/configuracion.js';
import { validarCargaDocumento } from '../src/servicios/validaciones.js';
import { consulta, tx, json } from './db.js';
import { sha256hex, token, anclasEmisor } from './cripto.js';
import * as almacen from './almacen.js';
import { Notificador } from './correo.js';
import { CadenaAuditoriaBd, verificarCadena, aEvento } from './cadenaBd.js';
import { servicioFirma } from './servicios.js';
import { RepositorioDocumentos } from './repositorios.js';
import { ServicioEvidencia, ErrorEvidencia } from './evidencia.js';
import { requierePermiso, opcionesRegistro, verificarRegistro } from './seguridad.js';
import { obtenerSesion } from './sesiones.js';
import { limite } from './limites.js';

const r = crearRouter();
parametrosComunes(r);
const cfg = () => Configuracion.obtener().valores;
export const TIPOS = ['Locación', 'Garantía', 'Inventario', 'Acta de entrega', 'Conformidad', 'Mandato', 'Acuerdo de confidencialidad', 'Presupuesto', 'Otro'];
const EXCLUIDOS = ['Escritura pública', 'Poder notarial', 'Testamento', 'Acto de derecho de familia']; // RD-02

async function documentoDeLaOrganizacion(id, req) {
  const d = (await consulta('SELECT * FROM documento WHERE id = $1 AND organizacion_id = $2', [id, req.usuario.organizacionId]))[0];
  if (!d) throw new ErrorHttp(404, 'Documento inexistente');
  return d;
}

// ---------- Documentos (RF-01, RF-02, RF-08) ----------
r.get('/documentos/tipos', requierePermiso('DOC_CARGAR'), (req, res) => res.json({ tipos: TIPOS, excluidos: EXCLUIDOS }));

r.get('/documentos', requierePermiso('DOC_CARGAR'), async (req, res) => {
  const estado = req.query.estado ? opcion(String(req.query.estado), 'El estado', ['Borrador', 'EnFirma', 'Completo', 'Rechazado', 'Bloqueado']) : null;
  res.json(await consulta(`SELECT TOP (200) d.id, d.titulo, d.tipo, d.estado, d.creado_en, d.enviado_en, d.completado_en, u.nombre_usuario AS creado_por,
      (SELECT COUNT(*) FROM firmante f WHERE f.documento_id = d.id) AS firmantes,
      (SELECT COUNT(*) FROM firmante f WHERE f.documento_id = d.id AND f.estado = 'firmado') AS firmados
    FROM documento d JOIN usuario u ON u.id = d.creado_por
    WHERE d.organizacion_id = $1 AND ($2 IS NULL OR d.estado = $2)
    ORDER BY d.creado_en DESC, d.id DESC`, [req.usuario.organizacionId, estado]));
});

r.post('/documentos', requierePermiso('DOC_CARGAR'), async (req, res) => {
  const b = req.body ?? {};
  if (typeof b.tipo === 'string' && EXCLUIDOS.includes(b.tipo)) return res.status(422).json({ error: `Un ${b.tipo.toLowerCase()} exige escritura pública u otra forma especial: no se puede firmar por este medio` });
  if (!TIPOS.includes(b.tipo)) return res.status(400).json({ error: 'Tipo de documento no válido' });
  const titulo = String(b.titulo ?? '').trim();
  if (titulo.length < 3 || titulo.length > 160) return res.status(400).json({ error: 'El título debe tener de 3 a 160 caracteres' });
  const archivo = Buffer.from(String(b.archivo ?? ''), 'base64');
  const firmantes = (Array.isArray(b.firmantes) ? b.firmantes : []).slice(0, 11).map((f) => ({ nombre: String(f?.nombre ?? '').trim(), email: String(f?.email ?? '').trim().toLowerCase() }));
  const dias = Number(b.diasVencimiento);
  const v = validarCargaDocumento({ tipoMime: b.tipoMime, tamanioBytes: archivo.length, emails: firmantes.map((f) => f.email), diasVencimiento: dias });
  if (archivo.length && archivo.subarray(0, 5).toString() !== '%PDF-') v.errores.push('El archivo no es un PDF válido');
  if (firmantes.some((f) => f.nombre.length < 2 || f.nombre.length > 120)) v.errores.push('Cada firmante necesita un nombre de 2 a 120 caracteres');
  if (firmantes.some((f) => f.email.length > 120)) v.errores.push('Hay un email demasiado largo');
  if (new Set(firmantes.map((f) => f.email)).size !== firmantes.length) v.errores.push('Hay emails repetidos');
  if (v.errores.length) return res.status(400).json({ error: v.errores.join('. ') });
  const hash = sha256hex(archivo);
  const id = await tx(req.usuario.nombre, async (c) => {
    const nuevo = (await c.query(`INSERT INTO documento(organizacion_id, titulo, tipo, hash_sha256, ubicacion_archivo, orden_secuencial, creado_por)
      VALUES ($1, $2, $3, $4, 'pendiente', $5, $6); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;`, [req.usuario.organizacionId, titulo, b.tipo, hash, b.ordenSecuencial !== false, req.usuario.id])).rows[0].id;
    const ubicacion = await almacen.guardar(`documentos/${nuevo}.pdf`, archivo);
    await c.query('UPDATE documento SET ubicacion_archivo = $1 WHERE id = $2', [ubicacion, nuevo]);
    for (const [i, f] of firmantes.entries())
      await c.query(`INSERT INTO firmante(documento_id, nombre, email, orden, vence_en) VALUES ($1, $2, $3, $4, DATEADD(DAY, $5, SYSDATETIMEOFFSET()))`, [nuevo, f.nombre, f.email, i + 1, dias]);
    const cadena = new CadenaAuditoriaBd(c, req.usuario.nombre);
    cadena.notificar({ tipo: 'carga', documentoId: nuevo, hashDocumento: hash, firmantes: firmantes.length });
    await cadena.vaciar();
    return nuevo;
  });
  res.status(201).json({ id, hash });
});

r.get('/documentos/:id', requierePermiso('DOC_CARGAR'), async (req, res) => {
  const d = await documentoDeLaOrganizacion(req.params.id, req);
  const firmantes = await consulta(`SELECT f.id, f.nombre, f.email, f.orden, f.estado, f.vence_en, f.invitado_en, fi.firmado_en, cr.tipo_dispositivo
    FROM firmante f LEFT JOIN firma fi ON fi.firmante_id = f.id LEFT JOIN credencial cr ON cr.id = fi.credencial_id
    WHERE f.documento_id = $1 ORDER BY f.orden`, [d.id]);
  const eventos = (await consulta('SELECT * FROM evento_cadena WHERE documento_id = $1 ORDER BY id', [d.id])).map(aEvento);
  const certificados = await consulta('SELECT id, hash_dossier, emitido_en FROM dossier WHERE documento_id = $1 ORDER BY id DESC', [d.id]);
  res.json({ documento: { id: d.id, titulo: d.titulo, tipo: d.tipo, estado: d.estado, hash: d.hash_sha256, ordenSecuencial: d.orden_secuencial,
    motivoRechazo: d.motivo_rechazo, creadoEn: d.creado_en, enviadoEn: d.enviado_en, completadoEn: d.completado_en },
    firmantes, eventos, integridad: verificarCadena(eventos), certificados });
});

r.get('/documentos/:id/archivo', requierePermiso('DOC_CARGAR'), async (req, res) => {
  const d = await documentoDeLaOrganizacion(req.params.id, req);
  pdf(res, await almacen.leer(d.ubicacion_archivo));
});

// Enviar a firma (RF-03): usa ServicioFirma del núcleo (Facade) con el patrón State.
r.post('/documentos/:id/enviar', requierePermiso('DOC_ENVIAR'), async (req, res) => {
  const d = await documentoDeLaOrganizacion(req.params.id, req);
  await tx(req.usuario.nombre, async (c) => {
    await new RepositorioDocumentos(c).bloquear(d.id);
    const { servicio, cadena } = servicioFirma(c, req.usuario.nombre);
    await servicio.enviarAFirma(d.id);
    await cadena.vaciar();
  });
  res.json({ ok: true });
});

// Reenviar la invitación a un firmante vencido o que no la recibió (RN10).
r.post('/documentos/:id/firmantes/:fid/reenviar', requierePermiso('DOC_ENVIAR'), async (req, res) => {
  const d = await documentoDeLaOrganizacion(req.params.id, req);
  if (d.estado !== 'EnFirma') return res.status(409).json({ error: 'Solo se reenvían invitaciones de documentos en firma' });
  const dias = Math.min(30, Math.max(1, Number(req.body?.diasVencimiento ?? 7)));
  await tx(req.usuario.nombre, async (c) => {
    await new RepositorioDocumentos(c).bloquear(d.id);
    const fid = Number(req.params.fid);
    const r2 = await c.query("UPDATE firmante SET estado = 'pendiente', vence_en = DATEADD(DAY, $1, SYSDATETIMEOFFSET()), invitado_en = NULL WHERE id = $2 AND documento_id = $3 AND estado IN ('pendiente','vencido')", [dias, fid, d.id]);
    if (!r2.rowCount) throw new ErrorEvidencia('El firmante ya firmó o rechazó', 409);
    const f = { id: fid };
    const repo = new RepositorioDocumentos(c);
    const doc = await repo.buscarDocumento(d.id);
    await new Notificador(c).invitar(doc.firmantes.find((x) => x.id === f.id), doc);
    const cadena = new CadenaAuditoriaBd(c, req.usuario.nombre);
    cadena.notificar({ tipo: 'reenvio', documentoId: d.id, firmanteId: f.id });
    await cadena.vaciar();
  });
  res.json({ ok: true });
});

// ---------- Certificado de evidencia (RF-11, RF-12) ----------
r.post('/documentos/:id/certificado', requierePermiso('EVI_EMITIR'), async (req, res) => {
  const d = await documentoDeLaOrganizacion(req.params.id, req);
  res.status(201).json(await tx(req.usuario.nombre, (c) => new ServicioEvidencia(c, req.usuario).emitirCertificado(d.id)));
});

r.get('/certificados/:id.:ext(pdf|json)', requierePermiso('EVI_EMITIR'), async (req, res) => {
  const x = (await consulta(`SELECT ds.* FROM dossier ds JOIN documento d ON d.id = ds.documento_id WHERE ds.id = $1 AND d.organizacion_id = $2`, [req.params.id, req.usuario.organizacionId]))[0];
  if (!x) return res.status(404).json({ error: 'Certificado inexistente' });
  const datos = await almacen.leer(`almacen://certificados/${x.id}.${req.params.ext}`);
  res.setHeader('Content-Disposition', `attachment; filename="certificado_${x.documento_id}_${x.id}.${req.params.ext}"`);
  res.type(req.params.ext === 'pdf' ? 'application/pdf' : 'application/json').send(datos);
});

// ---------- Página de firma (firmante sin cuenta, por enlace de un solo uso) ----------
async function firmantePorToken(t) {
  return (await consulta(`SELECT f.*, d.titulo, d.estado AS estado_documento, d.hash_sha256, d.ubicacion_archivo, d.creado_por, o.razon_social,
      (SELECT count(*) FROM firmante x WHERE x.documento_id = d.id) AS total
    FROM firmante f JOIN documento d ON d.id = f.documento_id JOIN organizacion o ON o.id = d.organizacion_id
    WHERE f.token_invitacion_hash = $1 OR f.token_copia_hash = $1`, [sha256hex(String(t))]))[0];
}
// Hay dos clases de enlace: el de invitación (sirve para firmar o rechazar) y el de la copia (solo para ver el documento firmado).
const esDeInvitacion = (f, t) => f.token_invitacion_hash === sha256hex(String(t));
const conFirmante = (fn, { soloInvitacion = false } = {}) => async (req, res) => {
  const f = await firmantePorToken(req.params.t);
  if (!f) return res.status(404).json({ error: 'El enlace no es válido' });
  if (soloInvitacion && !esDeInvitacion(f, req.params.t)) return res.status(403).json({ error: 'Este enlace es solo para ver la copia del documento' });
  await fn(req, res, f);
};
const pdf = (res, datos) => res.type('application/pdf').setHeader('Content-Disposition', 'inline; filename="documento.pdf"').send(datos);

r.get('/firma/:t', limite('firma'), conFirmante(async (req, res, f) => {
  const creds = await consulta('SELECT count(*) AS n FROM credencial WHERE firmante_id = $1 AND revocada = 0', [f.id]);
  res.json({ documento: { titulo: f.titulo, hash: f.hash_sha256, organizacion: f.razon_social, estado: f.estado_documento },
    firmante: { nombre: f.nombre, orden: f.orden, total: f.total, estado: f.estado, vencido: new Date(f.vence_en) < new Date() }, tienePasskey: creds[0].n > 0 });
}));

r.get('/firma/:t/archivo', limite('firma'), conFirmante(async (req, res, f) => pdf(res, await almacen.leer(f.ubicacion_archivo))));

// Crear la passkey del firmante en el momento de la firma (RF-05).
r.post('/firma/:t/passkey/opciones', limite('firma'), conFirmante(async (req, res, f) => {
  const opciones = await opcionesRegistro({ userId: `f:${f.id}`, userName: f.email, displayName: f.nombre });
  obtenerSesion(req, res).registroFirmante = { challenge: opciones.challenge, firmanteId: f.id };
  res.json(opciones);
}, { soloInvitacion: true }));
r.post('/firma/:t/passkey/verificar', limite('firma'), conFirmante(async (req, res, f) => {
  const s = obtenerSesion(req, res);
  if (s.registroFirmante?.firmanteId !== f.id) return res.status(400).json({ error: 'Pedí primero las opciones' });
  try {
    const cred = await verificarRegistro(req.body?.response, s.registroFirmante.challenge);
    await tx(`firmante:${f.email}`, (c) => c.query(`INSERT INTO credencial(id, firmante_id, clave_publica, contador, tipo_dispositivo, respaldada, transportes)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`, [cred.id, f.id, cred.clavePublica, cred.contador, cred.tipo, cred.respaldada, cred.transportes]));
    s.registroFirmante = null;
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
}, { soloInvitacion: true }));

// El desafío de la firma es el hash de vínculo (huella del documento + firmante + valor único).
r.post('/firma/:t/opciones', limite('firma'), conFirmante(async (req, res, f) => {
  if (f.estado !== 'pendiente' || f.estado_documento !== 'EnFirma' || !f.desafio) return res.status(409).json({ error: 'Este documento no espera tu firma' });
  const creds = await consulta('SELECT id, transportes FROM credencial WHERE firmante_id = $1 AND revocada = 0', [f.id]);
  res.json(await generateAuthenticationOptions({ rpID: cfg().rpId, userVerification: 'required', challenge: Buffer.from(f.desafio, 'base64url'),
    allowCredentials: creds.map((c) => ({ id: c.id, transports: json(c.transportes) ?? undefined })) }));
}, { soloInvitacion: true }));

r.post('/firma/:t/firmar', limite('firma'), conFirmante(async (req, res, f) => {
  const response = req.body?.response;
  const resultado = await tx(`firmante:${f.email}`, async (c) => {
    await new RepositorioDocumentos(c).bloquear(f.documento_id);   // serializa las firmas simultáneas del mismo documento
    const credencial = (await c.query('SELECT * FROM credencial WHERE id = $1 AND firmante_id = $2 AND revocada = 0', [response?.id ?? '', f.id])).rows[0];
    const contexto = { respuesta: response };
    const { servicio, cadena, repo, notificador } = servicioFirma(c, `firmante:${f.email}`, contexto);
    const r1 = await servicio.firmar(f.id, { ...response, credencial });
    await cadena.vaciar();
    if (r1.ok) {
      const doc = await repo.buscarDocumento(f.documento_id);
      if (doc.estado.nombre === 'Completo') await enviarCopias(c, doc, notificador, f.creado_por);
    }
    return r1;
  });
  if (!resultado.ok) return res.status(resultado.error === 'firma inválida' ? 400 : 409).json({ error: mensajeFirma(resultado.error) });
  res.json({ ok: true });
}, { soloInvitacion: true }));

function mensajeFirma(e) {
  return { 'no disponible': 'Este enlace ya no está disponible', vencido: 'La invitación venció. Pedile a quien te la envió que la reenvíe',
    'documento alterado': 'El documento fue modificado después de enviarse: por seguridad se bloqueó y no puede firmarse',
    'firma inválida': 'No se pudo verificar la firma con tu passkey. Intentá de nuevo' }[e] ?? e;
}

// Copia del documento firmado para cada firmante (RF-09) y aviso a la organización.
async function enviarCopias(c, doc, notificador, creadoPor) {
  for (const f of doc.firmantes) {
    const t = token();
    await c.query('UPDATE firmante SET token_copia_hash = $1 WHERE id = $2', [sha256hex(t), f.id]);
    await notificador.enviar(f.email, `Documento firmado: ${doc.titulo}`, `Todas las partes firmaron "${doc.titulo}". Podés descargar tu copia con este enlace.`, `${cfg().origen}/firmar.html?t=${t}`);
  }
  const u = (await c.query('SELECT email FROM usuario WHERE id = $1', [creadoPor])).rows[0];
  if (u) await notificador.enviar(u.email, `Documento completo: ${doc.titulo}`, 'Todas las partes firmaron. Ya podés emitir el certificado de evidencia.', `${cfg().origen}/detalle.html?id=${doc.id}`);
}

// Rechazar con motivo (RF-07, RN7).
r.post('/firma/:t/rechazar', limite('firma'), conFirmante(async (req, res, f) => {
  const motivo = texto(req.body?.motivo ?? '', 'El motivo', { min: 0, max: 500 });
  if (motivo.length < 3) return res.status(400).json({ error: 'Indicá el motivo del rechazo (hasta 500 caracteres)' });
  if (f.estado !== 'pendiente') return res.status(409).json({ error: 'Este documento no espera tu firma' });
  await tx(`firmante:${f.email}`, async (c) => {
    const repo = new RepositorioDocumentos(c);
    await repo.bloquear(f.documento_id);
    const doc = await repo.buscarDocumento(f.documento_id);
    doc.rechazar(f.id, motivo);
    await repo.guardar(doc);
    const cadena = new CadenaAuditoriaBd(c, `firmante:${f.email}`);
    cadena.notificar({ tipo: 'rechazo', documentoId: doc.id, firmanteId: f.id, motivo });
    await cadena.vaciar();
    const u = (await c.query('SELECT email FROM usuario WHERE id = $1', [f.creado_por])).rows[0];
    if (u) await new Notificador(c).enviar(u.email, `Documento rechazado: ${doc.titulo}`, `${f.nombre} rechazó el documento. Motivo: ${motivo}`, `${cfg().origen}/detalle.html?id=${doc.id}`);
  });
  res.json({ ok: true });
}, { soloInvitacion: true }));

// ---------- Verificación pública (RF-13): sin cuenta ----------
r.post('/verificar', limite('verificar'), async (req, res) => {
  const documento = Buffer.from(String(req.body?.documento ?? ''), 'base64');
  let cert = req.body?.certificado;
  if (typeof cert === 'string') { try { cert = JSON.parse(cert); } catch { cert = null; } }
  if (!documento.length || !cert || typeof cert !== 'object' || Array.isArray(cert)) return res.status(400).json({ error: 'Cargá el documento y el archivo verificable' });
  res.json(await ServicioEvidencia.verificarCertificado(documento, cert, { anclas: anclasEmisor() }));
});

export default r;
