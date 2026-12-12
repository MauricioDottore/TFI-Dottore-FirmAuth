// FirmAuth: servidor web (capa de API). Arranque: npm start
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Configuracion } from '../src/infra/configuracion.js';
import rutasSeguridad from './rutasSeguridad.js';
import rutasDocumentos from './rutasDocumentos.js';
import rutasGestion from './rutasGestion.js';
import { clavesEmisor, anclasEmisor } from './cripto.js';
import { consulta, cerrarPool } from './db.js';
import * as almacen from './almacen.js';
import { traducirError } from './errores.js';
import { log } from './log.js';
import { exigirSmtp, verificarSmtp } from './correo.js';
import { seguridadHttp, origenPermitido, sinCache } from './seguridadHttp.js';
import { configurarLimites, limite } from './limites.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(dir, '..', 'package.json'), 'utf8')).version;

// Los límites de tamaño dependen de la ruta: solo la carga de documentos y la verificación reciben archivos.
const jsonGrande = express.json({ limit: '30mb' });
const jsonChico = express.json({ limit: '100kb' });
const recibeArchivos = (req) => req.method === 'POST' && (req.path === '/documentos' || req.path === '/verificar');

export function crearApp({ limites } = {}) {
  configurarLimites(limites);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Configuracion.obtener().valores.proxyConfiable);

  app.use((req, res, next) => {            // identificador de pedido y registro de acceso (sin enlaces ni tokens)
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    const inicio = process.hrtime.bigint();
    res.on('finish', () => {
      const ruta = req.route ? `${req.baseUrl}${req.route.path}` : req.baseUrl || '(estático)';
      if (ruta === '(estático)' && res.statusCode < 400) return;
      log[res.statusCode >= 500 ? 'error' : 'info']({ id: req.id, metodo: req.method, ruta, estado: res.statusCode,
        ms: Number((process.hrtime.bigint() - inicio) / 1000000n), usuario: req.usuario?.nombre }, 'pedido');
    });
    next();
  });
  app.use(seguridadHttp);

  app.get('/salud', (req, res) => res.json({ estado: 'ok', version }));
  app.get('/listo', async (req, res) => {
    try {
      await consulta('SELECT 1');
      await almacen.guardar('.listo', 'ok');
      res.json({ estado: 'listo', version });
    } catch (e) {
      log.error({ err: e }, 'el servicio no está listo');
      res.status(503).json({ estado: 'no disponible' });
    }
  });

  // Huella publicada de la clave del emisor: el punto de referencia para verificar certificados fuera del sistema.
  app.get('/.well-known/firmauth-emisor.json', (req, res) => res.json({ nombre: 'FirmAuth', huella: clavesEmisor().huella, clavePublica: clavesEmisor().publica, huellasReconocidas: anclasEmisor() }));

  app.use('/api', sinCache, limite('api'), origenPermitido);
  app.use('/api', (req, res, next) => (recibeArchivos(req) ? jsonGrande : jsonChico)(req, res, next));
  app.use('/vendor', express.static(path.join(dir, '..', 'node_modules', '@simplewebauthn', 'browser', 'dist', 'bundle')));
  app.use(express.static(path.join(dir, '..', 'public')));
  app.use('/api', rutasSeguridad, rutasDocumentos, rutasGestion);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta inexistente' }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const { estado, mensaje, interno } = traducirError(err);
    if (interno) log.error({ err, id: req.id, metodo: req.method, ruta: req.route?.path }, 'error no controlado');
    res.status(estado).json({ error: mensaje, ...(interno ? { id: req.id } : {}) });
  });
  return app;
}

export function arrancar() {
  const cfg = Configuracion.obtener();
  const { origen, rpId } = cfg.valores;
  const puerto = Number(process.env.PORT ?? new URL(origen).port ?? 4000);
  clavesEmisor();
  exigirSmtp();                            // sin SMTP no se arranca: los emails son reales, no hay buzón simulado
  const servidor = crearApp().listen(puerto, () => log.info({ origen, rpId, version }, 'FirmAuth escuchando'));
  let apagando = false;
  const apagar = (motivo, codigo = 0) => {
    if (apagando) return;
    apagando = true;
    log[codigo ? 'fatal' : 'info']({ motivo: String(motivo) }, 'apagando el servidor');
    setTimeout(() => process.exit(1), 10000).unref();
    servidor.close(async () => { await cerrarPool().catch(() => {}); process.exit(codigo); });
  };
  verificarSmtp().then(() => log.info('conexión SMTP verificada: los emails salen por el servidor configurado'))
    .catch((e) => { log.fatal({ err: e }, 'no se pudo conectar al servidor SMTP (revisá SMTP_HOST, SMTP_PORT, SMTP_USUARIO y SMTP_CLAVE)'); apagar('SMTP', 1); });
  process.on('SIGTERM', () => apagar('SIGTERM'));
  process.on('SIGINT', () => apagar('SIGINT'));
  process.on('unhandledRejection', (e) => { log.fatal({ err: e }, 'rechazo no controlado'); apagar('unhandledRejection', 1); });
  process.on('uncaughtException', (e) => { log.fatal({ err: e }, 'excepción no controlada'); apagar('uncaughtException', 1); });
  return servidor;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { arrancar(); } catch (e) { console.error(`\nNo se pudo iniciar FirmAuth: ${e.message}\n`); process.exit(1); }
}
