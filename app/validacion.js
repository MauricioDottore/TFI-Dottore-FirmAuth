// Validación de las entradas de la API. Cada función devuelve el valor ya limpio o lanza un error 400.
import { ErrorHttp } from './errores.js';

const falla = (mensaje) => { throw new ErrorHttp(400, mensaje); };

export const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export const NOMBRE_USUARIO = /^[a-z0-9._-]{3,40}$/;

export function texto(valor, campo, { min = 1, max = 200, patron, mensaje } = {}) {
  if (valor === undefined || valor === null) { if (min === 0) return ''; falla(mensaje ?? `Falta ${campo}`); }
  if (typeof valor !== 'string') falla(`${campo} debe ser un texto`);
  const t = valor.trim();
  if (t.length < min || t.length > max) falla(mensaje ?? `${campo} debe tener entre ${min} y ${max} caracteres`);
  if (patron && !patron.test(t)) falla(mensaje ?? `${campo} no tiene un formato válido`);
  return t;
}

export function email(valor, campo = 'El email') {
  return texto(valor, campo, { max: 120, patron: EMAIL, mensaje: `${campo} no es válido` }).toLowerCase();
}

export function entero(valor, campo, { min = 1, max = 2147483647 } = {}) {
  const n = typeof valor === 'string' && /^-?\d{1,10}$/.test(valor) ? Number(valor) : valor;
  if (!Number.isInteger(n) || n < min || n > max) falla(`${campo} no es válido`);
  return n;
}

export function lista(valor, campo, { max = 50, item = (x) => x } = {}) {
  if (valor === undefined || valor === null) return [];
  if (!Array.isArray(valor) || valor.length > max) falla(`${campo} debe ser una lista de hasta ${max} elementos`);
  return valor.map(item);
}
export const codigos = (valor, campo) => lista(valor, campo, { max: 50, item: (x) => texto(x, campo, { max: 30, patron: /^[A-Za-z0-9_]+$/ }) });

export function opcion(valor, campo, permitidas) {
  if (!permitidas.includes(valor)) falla(`${campo} no es válido`);
  return valor;
}

export function fecha(valor, campo, { finDelDia = false } = {}) {
  if (valor === undefined || valor === '') return null;
  const t = texto(valor, campo, { max: 30 });
  // Una fecha sin hora se toma en hora local (sin esto, JavaScript la interpreta como medianoche UTC).
  const soloDia = /^\d{4}-\d{2}-\d{2}$/.test(t);
  const d = new Date(soloDia ? `${t}T${finDelDia ? '23:59:59.999' : '00:00:00'}` : t);
  if (Number.isNaN(d.getTime())) falla(`${campo} no es una fecha válida`);
  return d;
}
