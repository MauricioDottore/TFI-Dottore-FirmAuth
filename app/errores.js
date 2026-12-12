// Errores de la aplicación y su traducción a respuestas HTTP. Un único lugar decide qué ve el cliente.
import { ErrorDeEstado } from '../src/dominio/estados.js';

export class ErrorHttp extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}
export const noEncontrado = (m = 'Recurso inexistente') => new ErrorHttp(404, m);

// Códigos de PostgreSQL que indican un dato inválido del cliente y no una falla del sistema.
const PG = {
  22001: [400, 'Uno de los datos es demasiado largo'],
  '22P02': [400, 'Uno de los datos tiene un formato inválido'],
  22003: [400, 'Uno de los números está fuera de rango'],
  22007: [400, 'Una fecha tiene un formato inválido'],
  22008: [400, 'Una fecha tiene un formato inválido'],
  23502: [400, 'Falta un dato obligatorio'],
  23514: [400, 'Uno de los datos no cumple las reglas del sistema'],
  23505: [409, 'Ese registro ya existe'],
  23503: [409, 'La operación depende de otro registro'],
  40001: [503, 'El sistema está ocupado: reintentá en unos segundos'],
  '40P01': [503, 'El sistema está ocupado: reintentá en unos segundos'],
};

// Números de error de SQL Server equivalentes (campo number del error del controlador mssql).
const MSSQL = {
  2628: [400, 'Uno de los datos es demasiado largo'], 8152: [400, 'Uno de los datos es demasiado largo'],
  245: [400, 'Uno de los datos tiene un formato inválido'], 8114: [400, 'Uno de los datos tiene un formato inválido'], 8115: [400, 'Uno de los números está fuera de rango'],
  241: [400, 'Una fecha tiene un formato inválido'], 242: [400, 'Una fecha tiene un formato inválido'], 515: [400, 'Falta un dato obligatorio'],
  2627: [409, 'Ese registro ya existe'], 2601: [409, 'Ese registro ya existe'], 547: [409, 'La operación depende de otro registro'],
  1205: [503, 'El sistema está ocupado: reintentá en unos segundos'],
};

export function traducirError(err) {
  if (err instanceof ErrorHttp) return { estado: err.estado, mensaje: err.message };
  if (err instanceof ErrorDeEstado) return { estado: 409, mensaje: 'El documento no admite esa operación en su estado actual' };
  if (err?.type === 'entity.too.large') return { estado: 413, mensaje: 'El archivo supera el tamaño permitido' };
  if (err?.type === 'entity.parse.failed' || err?.type === 'encoding.unsupported') return { estado: 400, mensaje: 'El cuerpo del pedido no es un JSON válido' };
  if (err?.code === 'ENOENT') return { estado: 404, mensaje: 'El archivo no está disponible' };
  const motor = PG[err?.code] ?? MSSQL[err?.number ?? err?.originalError?.info?.number];
  if (motor) return { estado: motor[0], mensaje: motor[1] };
  return { estado: 500, mensaje: 'Error interno', interno: true };
}
