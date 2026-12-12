// Envía un email de prueba real con la configuración SMTP actual, para comprobarla antes de usar el sistema.
// Uso: npm run probar:correo -- destino@ejemplo.com
import { Notificador, exigirSmtp, verificarSmtp } from '../app/correo.js';

const destino = process.argv[2];
if (!destino || !destino.includes('@')) { console.error('Uso: npm run probar:correo -- destino@ejemplo.com'); process.exit(1); }
try {
  exigirSmtp();
  await verificarSmtp();
  console.log('Conexión y credenciales SMTP correctas. Enviando el mensaje de prueba…');
  await new Notificador({ query: async () => ({ rows: [] }) }).enviar(destino, 'Prueba de FirmAuth',
    'Si recibís este mensaje, FirmAuth ya puede enviar emails reales.', process.env.ORIGEN ?? 'http://localhost:4000');
  console.log(`Listo: se envió un email a ${destino}. Revisá la bandeja de entrada (y el correo no deseado).`);
} catch (e) {
  console.error(`No se pudo enviar: ${e.message}`);
  if (e.cause?.message) console.error(`Motivo: ${e.cause.message}`);
  process.exitCode = 1;
}
