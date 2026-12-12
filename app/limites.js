// Límite de intentos por origen (IP) y por dato sensible. Protege el ingreso, la recuperación, la verificación pública y los enlaces.
// Los contadores viven en memoria del proceso: con más de una instancia conviene un almacén compartido (ver README).
import rateLimit from 'express-rate-limit';

const DEFECTO = {                       // [máximo de pedidos, ventana en milisegundos]
  login: [20, 60e3], recuperar: [5, 3600e3], recuperarEmail: [3, 3600e3], verificar: [30, 600e3],
  firma: [120, 60e3], enlaces: [30, 60e3], api: [600, 60e3],
};
const MENSAJES = {
  login: 'Demasiados intentos de ingreso. Esperá un minuto y probá de nuevo.',
  recuperar: 'Demasiados pedidos de recuperación. Probá más tarde.', recuperarEmail: 'Demasiados pedidos de recuperación. Probá más tarde.',
  verificar: 'Demasiadas verificaciones seguidas. Probá en unos minutos.', firma: 'Demasiados pedidos. Esperá un momento.',
  enlaces: 'Demasiados pedidos. Esperá un momento.', api: 'Demasiados pedidos. Esperá un momento.',
};
let actuales = {};
let configuracion = {};

export function configurarLimites(config = {}) {
  configuracion = config;
  const hacer = (nombre) => {
    const [limit, windowMs] = config[nombre] ?? DEFECTO[nombre];
    return rateLimit({
      windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
      skip: () => process.env.NODE_ENV === 'test' && !config.activos,    // las pruebas de integración hacen cientos de pedidos
      keyGenerator: nombre === 'recuperarEmail' ? (req) => `e:${String(req.body?.email ?? '').toLowerCase().slice(0, 120)}` : undefined,
      validate: { keyGeneratorIpFallback: false },
      handler: (req, res) => res.status(429).json({ error: MENSAJES[nombre] }),
    });
  };
  actuales = Object.fromEntries(Object.keys(DEFECTO).map((n) => [n, hacer(n)]));
}
configurarLimites();

// Middleware estable: siempre usa el limitador vigente, aunque se reconfigure (pruebas).
export const limite = (nombre) => (req, res, next) => actuales[nombre](req, res, next);
export const limitesActuales = () => configuracion;
