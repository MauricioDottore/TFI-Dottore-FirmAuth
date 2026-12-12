// Notificador: envía los emails. Con SMTP_HOST definido los manda por SMTP a la casilla real; sin SMTP_HOST los deja
// en un buzón simulado (tabla buzon, visible en /buzon.html), que es lo que usan las pruebas automáticas.
//   SMTP_HOST, SMTP_PORT (587 por defecto), SMTP_SEGURO=true (para el puerto 465), SMTP_USUARIO, SMTP_CLAVE, SMTP_DESDE
import nodemailer from 'nodemailer';
import { token, sha256hex, hashVinculo, hexAb64url } from './cripto.js';
import { randomBytes } from 'node:crypto';
import { log } from './log.js';
import { Configuracion } from '../src/infra/configuracion.js';

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let transporte = null, huella = null;
export const smtpActivo = () => Boolean(process.env.SMTP_HOST);
function obtenerTransporte() {
  const e = process.env;
  const actual = [e.SMTP_HOST, e.SMTP_PORT, e.SMTP_SEGURO, e.SMTP_USUARIO, e.SMTP_CLAVE].join('|');
  if (!transporte || actual !== huella) {                // se rearma si cambia la configuración
    huella = actual;
    const puerto = Number(process.env.SMTP_PORT ?? 587);
    transporte = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: puerto, secure: process.env.SMTP_SEGURO ? process.env.SMTP_SEGURO === 'true' : puerto === 465,
      auth: process.env.SMTP_USUARIO ? { user: process.env.SMTP_USUARIO, pass: process.env.SMTP_CLAVE ?? '' } : undefined,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    });
  }
  return transporte;
}

// Al arrancar: sin SMTP configurado el servidor no inicia (salvo en las pruebas automáticas).
export function exigirSmtp() {
  if (process.env.NODE_ENV === 'test' || smtpActivo()) return;
  const falta = ['SMTP_HOST', 'SMTP_USUARIO', 'SMTP_CLAVE'].filter((v) => !process.env[v]);
  throw new Error(`Falta configurar el envío de email: definí ${falta.join(', ')} (y opcionalmente SMTP_PORT y SMTP_DESDE) antes de iniciar. Ver el README, sección «Email real».`);
}
// Comprueba contra el servidor SMTP que la conexión y las credenciales sirven, sin enviar nada.
export const verificarSmtp = () => (smtpActivo() ? obtenerTransporte().verify() : Promise.resolve());

export class Notificador {
  constructor(c) { this.c = c; }

  async enviar(para, asunto, cuerpo, enlace = null) {
    if (!smtpActivo()) {
      // Solo las pruebas automáticas (NODE_ENV=test) usan el buzón simulado; en cualquier otro caso hace falta SMTP.
      if (process.env.NODE_ENV !== 'test') throw new Error('Falta configurar el envío de email (variables SMTP_*). Ver el README, sección «Email real».');
      await this.c.query('INSERT INTO buzon(para, asunto, cuerpo, enlace) VALUES ($1, $2, $3, $4)', [para, asunto, cuerpo, enlace]);
      log.info({ para, asunto }, 'email en el buzón de pruebas');
      return;
    }
    // Con SMTP real no se guarda en el buzón: el enlace lleva un token de un solo uso y no debe quedar legible en la base.
    const desde = process.env.SMTP_DESDE ?? process.env.SMTP_USUARIO;
    try {
      await obtenerTransporte().sendMail({ from: desde, to: para, subject: asunto,
        text: enlace ? `${cuerpo}\n\n${enlace}\n\nSi no esperabas este mensaje, ignoralo.` : cuerpo,
        html: `<p>${esc(cuerpo)}</p>${enlace ? `<p><a href="${esc(enlace)}">${esc(enlace)}</a></p>` : ''}<p style="color:#555">Si no esperabas este mensaje, ignoralo.</p>` });
    } catch (e) {
      log.error({ err: e, asunto }, 'no se pudo enviar el email por SMTP');
      throw new Error('No se pudo enviar el email. Revisá la configuración SMTP del servidor.', { cause: e });
    }
    log.info({ asunto }, 'email enviado por SMTP');
  }

  // Invita a un firmante: genera el enlace de un solo uso y el desafío vinculado al documento.
  async invitar(firmante, doc) {
    const fila = (await this.c.query('SELECT invitado_en FROM firmante WHERE id = $1', [firmante.id])).rows[0];
    if (fila?.invitado_en) return; // ya invitado (orden en paralelo)
    const t = token();
    const nonce = randomBytes(16).toString('hex');
    const desafio = hexAb64url(hashVinculo({ hashDocumento: doc.hash, documentoId: doc.id, titulo: doc.titulo, firmanteId: firmante.id,
      nombre: firmante.nombre, email: firmante.email, nonce }));
    await this.c.query('UPDATE firmante SET token_invitacion_hash = $1, nonce = $2, desafio = $3, invitado_en = SYSDATETIMEOFFSET() WHERE id = $4',
      [sha256hex(t), nonce, desafio, firmante.id]);
    firmante.desafio = desafio;
    const enlace = `${Configuracion.obtener().valores.origen}/firmar.html?t=${t}`;
    await this.enviar(firmante.email, `Te invitan a firmar: ${doc.titulo}`,
      `Hola ${firmante.nombre}. Te invitan a firmar el documento "${doc.titulo}". El enlace es personal y de un solo uso.`, enlace);
  }
}
