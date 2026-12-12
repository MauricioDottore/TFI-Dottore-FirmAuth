// Crea la clave con la que FirmAuth firma los certificados de evidencia. En producción no se genera sola: se crea una vez,
// de forma deliberada, y se guarda en un lugar seguro (gestor de secretos o carpeta con permisos restringidos).
// Uso: npm run emisor:generar            (usa EMISOR_CLAVE_DIR, por omisión ./claves)
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { huellaClave } from '../app/cripto.js';

const dir = path.resolve(process.env.EMISOR_CLAVE_DIR ?? 'claves');
const archivo = path.join(dir, 'emisor_privada.pem');
if (fs.existsSync(archivo)) {
  const publica = createPublicKey(fs.readFileSync(archivo, 'utf8')).export({ type: 'spki', format: 'pem' });
  console.log(`La clave del emisor ya existe en ${dir}.\nHuella: ${huellaClave(publica)}`);
} else {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  fs.writeFileSync(archivo, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(path.join(dir, 'anclas.json'), JSON.stringify([huellaClave(pem)], null, 2));
  console.log(`Clave del emisor creada en ${dir}.\nHuella: ${huellaClave(pem)}\nGuardá una copia de la clave privada fuera del servidor: sin ella no se pueden emitir certificados con la misma identidad.`);
}
