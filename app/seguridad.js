// Seguridad: sesiones, autorización por permisos (grupos anidados) y ceremonias de passkey.
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import { Configuracion } from '../src/infra/configuracion.js';
import { consulta } from './db.js';
import { token, sha256hex } from './cripto.js';
import { leerSesion } from './sesiones.js';

export { obtenerSesion, leerSesion, regenerar, cerrar } from './sesiones.js';

export async function permisosDe(nombreUsuario) {
  return (await consulta('SELECT permiso FROM dbo.fn_permisos_usuario($1)', [nombreUsuario])).map((r) => r.permiso);
}

export function requiereSesion(req, res, next) {
  const s = leerSesion(req);
  if (!s?.usuario) return res.status(401).json({ error: 'Iniciá sesión para continuar' });
  req.sesion = s; req.usuario = s.usuario;
  next();
}

// Autorización: cada operación exige un permiso, resuelto por los grupos del usuario (RF-22).
export function requierePermiso(...codigos) {
  return async (req, res, next) => {
    const s = leerSesion(req);
    if (!s?.usuario) return res.status(401).json({ error: 'Iniciá sesión para continuar' });
    const permisos = await permisosDe(s.usuario.nombre);
    if (!codigos.some((c) => permisos.includes(c))) return res.status(403).json({ error: 'No tenés permiso para esta operación' });
    req.sesion = s; req.usuario = s.usuario; req.permisos = permisos;
    next();
  };
}

export async function opcionesRegistro({ userId, userName, displayName, excluir = [] }) {
  const { rpId } = Configuracion.obtener().valores;
  return generateRegistrationOptions({
    rpName: 'FirmAuth', rpID: rpId, userName, userDisplayName: displayName ?? userName,
    userID: new TextEncoder().encode(userId), attestationType: 'none',
    excludeCredentials: excluir.map((id) => ({ id })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
}

export async function verificarRegistro(response, challenge) {
  const { rpId, origen } = Configuracion.obtener().valores;
  const r = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origen, expectedRPID: rpId, requireUserVerification: true });
  if (!r.verified) throw new Error('No se pudo verificar la passkey');
  const { credential, credentialDeviceType, credentialBackedUp } = r.registrationInfo;
  return { id: credential.id, clavePublica: Buffer.from(credential.publicKey), contador: credential.counter,
    transportes: response.response?.transports ?? [], tipo: credentialDeviceType, respaldada: credentialBackedUp };
}

// Enlace de un solo uso para registrar una passkey (alta, reseteo o recuperación).
export async function crearEnlace(c, usuarioId, tipo, horas) {
  const t = token();
  await c.query(`INSERT INTO enlace(usuario_id, tipo, token_hash, vence_en) VALUES ($1, $2, $3, DATEADD(HOUR, $4, SYSDATETIMEOFFSET()))`,
    [usuarioId, tipo, sha256hex(t), horas]);
  return t;
}
