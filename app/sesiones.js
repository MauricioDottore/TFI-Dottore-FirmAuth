// Sesiones del panel: identificador aleatorio de 256 bits, vencimiento por inactividad y absoluto, tope de cantidad
// y renovación del identificador al iniciar sesión (evita la fijación de sesión).
// Quedan en memoria del proceso: con más de una instancia hay que usar un almacén compartido (ver README).
import { randomBytes } from 'node:crypto';
import { Configuracion } from '../src/infra/configuracion.js';
import { ErrorHttp } from './errores.js';

const sesiones = new Map();
const inactividadMs = () => Number(process.env.SESION_INACTIVIDAD_MIN ?? 30) * 60000;
const duracionMs = () => Number(process.env.SESION_DURACION_HORAS ?? 8) * 3600000;
const maximo = () => Number(process.env.SESION_MAXIMO ?? 20000);
const vigente = (s, ahora) => ahora - s.creada < duracionMs() && ahora - s.ultimo < inactividadMs();

export function limpiar(ahora = Date.now()) {
  for (const [id, s] of sesiones) if (!vigente(s, ahora)) sesiones.delete(id);
}
setInterval(limpiar, 60000).unref();

const idDeCookie = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith('fa_sid='))?.slice(7);
const atributos = () => `HttpOnly; SameSite=Strict; Path=/${Configuracion.obtener().valores.origen.startsWith('https') ? '; Secure' : ''}`;

function crear(res, datos = {}) {
  if (sesiones.size >= maximo()) {
    limpiar();
    if (sesiones.size >= maximo()) throw new ErrorHttp(503, 'El servicio está ocupado: reintentá en unos minutos');
  }
  const id = randomBytes(32).toString('base64url');
  const ahora = Date.now();
  const s = { sid: id, creada: ahora, ultimo: ahora, ...datos };
  sesiones.set(id, s);
  res.setHeader('Set-Cookie', `fa_sid=${id}; ${atributos()}`);
  return s;
}

// Devuelve la sesión vigente o null: nunca crea una (los pedidos sin sesión no consumen memoria).
export function leerSesion(req) {
  const id = idDeCookie(req);
  const s = id && sesiones.get(id);
  if (!s) return null;
  const ahora = Date.now();
  if (!vigente(s, ahora)) { sesiones.delete(id); return null; }
  s.ultimo = ahora;
  return s;
}
// Para los flujos que necesitan guardar un estado (desafío de una ceremonia de passkey).
export const obtenerSesion = (req, res) => leerSesion(req) ?? crear(res);
// Al iniciar sesión se descarta el identificador anterior y se emite uno nuevo.
export function regenerar(req, res, datos) {
  const previa = idDeCookie(req);
  if (previa) sesiones.delete(previa);
  return crear(res, datos);
}
export function cerrar(req, res) {
  const id = idDeCookie(req);
  if (id) sesiones.delete(id);
  res.setHeader('Set-Cookie', `fa_sid=; ${atributos()}; Max-Age=0`);
}
export const cantidadSesiones = () => sesiones.size;
