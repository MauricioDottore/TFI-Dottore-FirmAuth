// Verificador independiente de certificados: no necesita la base de datos ni el servidor.
// Uso: npm run verificar -- certificado.json documento.pdf --huella <huella del emisor>
//      (la huella se obtiene del sitio de FirmAuth, en /.well-known/firmauth-emisor.json, o de quien emitió el certificado)
import fs from 'node:fs';
import { ServicioEvidencia } from '../app/evidencia.js';

const args = process.argv.slice(2);
const i = args.indexOf('--huella');
const huellas = i >= 0 ? args.splice(i, 2).slice(1).flatMap((h) => h.split(',')).map((h) => h.trim()).filter(Boolean) : [];
const [certificado, documento] = args;
if (!certificado || !documento) {
  console.log('Uso: npm run verificar -- certificado.json documento.pdf --huella <huella del emisor>');
  process.exit(2);
}
let cert;
try { cert = JSON.parse(fs.readFileSync(certificado, 'utf8')); } catch { console.error('El archivo verificable no es un JSON válido.'); process.exit(2); }
const r = await ServicioEvidencia.verificarCertificado(fs.readFileSync(documento), cert, { anclas: huellas.length ? huellas : null });
for (const c of r.chequeos) console.log(`${c.ok ? '[OK]  ' : (c.obligatorio ? '[FALLA]' : '[AVISO]')} ${c.nombre}${c.detalle ? ` (${c.detalle})` : ''}`);
if (!r.integro) console.log('\nResultado: la verificación FALLÓ.');
else if (!r.emisorConfirmado) console.log('\nResultado: el documento y las firmas son íntegros, pero NO se confirmó quién emitió el certificado (falta --huella).');
else console.log('\nResultado: documento íntegro, firmas válidas y emisor reconocido.');
process.exitCode = r.integro && r.emisorConfirmado ? 0 : 1;
