// Cabeceras y controles de seguridad HTTP comunes a todas las respuestas.
import { Configuracion } from '../src/infra/configuracion.js';

// La interfaz no usa scripts, estilos ni recursos en línea o de terceros: todo es del propio origen.
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'",
  "frame-src 'self'", "object-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'self'"].join('; ');

export function seguridadHttp(req, res, next) {
  const { origen } = Configuracion.obtener().valores;
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), publickey-credentials-get=(self), publickey-credentials-create=(self)');
  if (origen.startsWith('https')) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// Defensa contra CSRF: un pedido que modifica datos debe venir del propio sitio.
// Los navegadores siempre envían Origin en los pedidos fetch de tipo POST, PUT y DELETE.
export function origenPermitido(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const { origen } = Configuracion.obtener().valores;
  const o = req.headers.origin;
  const sitio = req.headers['sec-fetch-site'];
  const permitido = o ? o === origen : !sitio || ['same-origin', 'none'].includes(sitio);
  if (!permitido) return res.status(403).json({ error: 'Origen no permitido' });
  next();
}

// Las respuestas de la API contienen datos de la organización: no deben quedar en cachés.
export function sinCache(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
