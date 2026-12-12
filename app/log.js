// Registro estructurado: una línea JSON por evento en producción y una línea legible en desarrollo.
// Nunca registra enlaces, tokens ni cookies: los datos sensibles se reemplazan antes de escribir.
const NIVELES = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50, silent: 99 };
const SENSIBLES = /token|cookie|authorization|clave|password|secreto|enlace|^t$/i;

function limpiar(valor, profundidad = 0) {
  if (valor instanceof Error) return { tipo: valor.name, mensaje: valor.message, codigo: valor.code, pila: process.env.NODE_ENV === 'production' ? undefined : valor.stack?.split('\n').slice(0, 6).join('\n') };
  if (Array.isArray(valor)) return profundidad > 3 ? '[…]' : valor.slice(0, 20).map((x) => limpiar(x, profundidad + 1));
  if (valor && typeof valor === 'object') {
    if (profundidad > 3) return '[…]';
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, SENSIBLES.test(k) ? '[oculto]' : limpiar(v, profundidad + 1)]));
  }
  return typeof valor === 'string' && valor.length > 300 ? `${valor.slice(0, 300)}…` : valor;
}

function escribir(nivel, datos, mensaje) {
  const minimo = NIVELES[process.env.LOG_NIVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info')] ?? 20;
  if (NIVELES[nivel] < minimo) return;
  const registro = { nivel, hora: new Date().toISOString(), mensaje, ...limpiar(datos ?? {}) };
  const salida = nivel === 'error' || nivel === 'fatal' ? process.stderr : process.stdout;
  if (process.env.NODE_ENV === 'production') salida.write(`${JSON.stringify(registro)}\n`);
  else {
    const { nivel: _n, hora, mensaje: _m, ...resto } = registro;
    salida.write(`${hora.slice(11, 19)} ${nivel.toUpperCase().padEnd(5)} ${mensaje}${Object.keys(resto).length ? ` ${JSON.stringify(resto)}` : ''}\n`);
  }
}

export const log = Object.fromEntries(['debug', 'info', 'warn', 'error', 'fatal'].map((n) => [n, (datos, mensaje) =>
  (typeof datos === 'string' ? escribir(n, {}, datos) : escribir(n, datos, mensaje))]));
