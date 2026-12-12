// Router de Express 4 que captura los errores de los manejadores asíncronos.
// Express 4 no lo hace solo: sin esto, una promesa rechazada termina el proceso entero.
import { Router } from 'express';
import { ErrorHttp } from './errores.js';

const envolver = (fn) => {
  if (typeof fn !== 'function' || fn.length === 4) return fn;          // los de 4 argumentos son manejadores de error
  return (req, res, next) => {
    try { Promise.resolve(fn(req, res, next)).catch(next); } catch (e) { next(e); }
  };
};
const aplicar = (arg) => (Array.isArray(arg) ? arg.map(aplicar) : envolver(arg));

export function crearRouter() {
  const r = Router();
  for (const metodo of ['get', 'post', 'put', 'patch', 'delete', 'all', 'use']) {
    const original = r[metodo].bind(r);
    r[metodo] = (...args) => original(...args.map(aplicar));
  }
  return r;
}

// Valida los parámetros de ruta comunes: un identificador numérico o un enlace con el formato esperado.
export function parametrosComunes(r) {
  const id = (req, res, next, v) => (/^\d{1,9}$/.test(v) ? next() : next(new ErrorHttp(404, 'Recurso inexistente')));
  r.param('id', id);
  r.param('fid', id);
  r.param('t', (req, res, next, v) => (/^[A-Za-z0-9_-]{16,128}$/.test(v) ? next() : next(new ErrorHttp(404, 'El enlace no es válido'))));
}
