import { createHash, randomBytes, generateKeyPairSync, createSign, createVerify, createPublicKey, createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { raiz } from './almacen.js';
import { canonico } from '../src/infra/canonico.js';
import { log } from './log.js';

export { canonico };
export const sha256hex = (datos) => createHash('sha256').update(datos).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const hexAb64url = (hex) => Buffer.from(hex, 'hex').toString('base64url');
export const b64urlAhex = (b64) => Buffer.from(b64, 'base64url').toString('hex');

// Hash de vínculo (versión 2): es el desafío que firma la passkey. Ata la firma al documento exacto, a su título,
// a la identidad declarada del firmante (nombre y email) y a un valor único. Si cambia cualquiera de esos datos,
// la firma de la passkey deja de verificar.
export function hashVinculo({ hashDocumento, documentoId, titulo, firmanteId, nombre, email, nonce }) {
  return sha256hex(canonico({ version: 2, hashDocumento, documentoId, titulo, firmante: { id: firmanteId, nombre, email }, nonce }));
}

// ---------- Clave del emisor de certificados ----------
// La clave privada vive fuera del almacenamiento de documentos (y por lo tanto fuera de los resguardos de archivos):
// en una variable de entorno (EMISOR_CLAVE_PEM, para un gestor de secretos) o en la carpeta EMISOR_CLAVE_DIR.
let claves = null;
const dirClaves = () => path.resolve(process.env.EMISOR_CLAVE_DIR ?? 'claves');

export const huellaClave = (publicaPem) => sha256hex(createPublicKey(publicaPem).export({ type: 'spki', format: 'der' }));

export function clavesEmisor() {
  if (claves) return claves;
  let privadaPem = process.env.EMISOR_CLAVE_PEM?.replace(/\\n/g, '\n');
  const dir = dirClaves();
  const archivo = path.join(dir, 'emisor_privada.pem');
  if (!privadaPem) {
    const anterior = path.join(raiz(), 'claves', 'emisor_privada.pem');   // ubicación de versiones anteriores
    if (!fs.existsSync(archivo) && fs.existsSync(anterior)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.renameSync(anterior, archivo);
      fs.rmSync(path.join(raiz(), 'claves'), { recursive: true, force: true });
      log.warn({ destino: dir }, 'la clave del emisor se movió fuera del almacenamiento de documentos');
    }
    if (!fs.existsSync(archivo)) {
      if (process.env.NODE_ENV === 'production') throw new Error('Falta la clave del emisor: definí EMISOR_CLAVE_PEM o EMISOR_CLAVE_DIR');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(archivo, generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    }
    privadaPem = fs.readFileSync(archivo, 'utf8');
  }
  const publica = createPublicKey(createPrivateKey(privadaPem)).export({ type: 'spki', format: 'pem' });
  claves = { privada: privadaPem, publica, huella: huellaClave(publica) };
  if (!process.env.EMISOR_CLAVE_PEM) registrarAncla(claves.huella);
  return claves;
}

// Huellas de las claves de emisor que este servidor reconoce como propias: la actual y las anteriores (rotación de claves).
function registrarAncla(huella) {
  const archivo = path.join(dirClaves(), 'anclas.json');
  let guardadas = [];
  try { guardadas = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch { /* todavía no existe */ }
  if (!guardadas.includes(huella)) fs.writeFileSync(archivo, JSON.stringify([...guardadas, huella], null, 2));
}
export function anclasEmisor() {
  const adicionales = (process.env.EMISOR_ANCLAS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  let guardadas = [];
  try { guardadas = JSON.parse(fs.readFileSync(path.join(dirClaves(), 'anclas.json'), 'utf8')); } catch { /* sin archivo */ }
  return [...new Set([clavesEmisor().huella, ...adicionales, ...guardadas])];
}

export function firmarEmisor(texto) {
  return createSign('RSA-SHA256').update(texto).sign(clavesEmisor().privada, 'base64url');
}
export function verificarEmisor(texto, firma, clavePublicaPem) {
  try { return createVerify('RSA-SHA256').update(texto).verify(clavePublicaPem, firma, 'base64url'); } catch { return false; }
}
