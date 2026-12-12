// Envío de email por SMTP, de punta a punta contra un servidor SMTP falso (no usa la base ni sale a internet).
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';

// Servidor SMTP mínimo: acepta un mensaje, guarda lo recibido y responde como uno real.
function servidorSmtp({ exigirAuth = false } = {}) {
  const recibidos = [];
  const servidor = net.createServer((socket) => {
    let datos = false, buffer = '', actual = { auth: null, desde: null, para: [], crudo: '' };
    const decir = (t) => socket.write(`${t}\r\n`);
    decir('220 smtp.falso ESMTP');
    socket.on('data', (trozo) => {
      buffer += trozo.toString('utf8');
      let i;
      while (!datos && (i = buffer.indexOf('\r\n')) >= 0) {
        const linea = buffer.slice(0, i); buffer = buffer.slice(i + 2);
        if (/^EHLO/i.test(linea)) { socket.write(`250-smtp.falso\r\n${exigirAuth ? '250-AUTH PLAIN LOGIN\r\n' : ''}250 8BITMIME\r\n`); }
        else if (/^AUTH PLAIN/i.test(linea)) { actual.auth = Buffer.from(linea.split(' ')[2] ?? '', 'base64').toString('utf8').split('\0').slice(1).join(':'); decir('235 2.7.0 autenticado'); }
        else if (/^MAIL FROM/i.test(linea)) { actual.desde = /<([^>]+)>/.exec(linea)?.[1]; decir('250 ok'); }
        else if (/^RCPT TO/i.test(linea)) { actual.para.push(/<([^>]+)>/.exec(linea)?.[1]); decir('250 ok'); }
        else if (/^DATA/i.test(linea)) { datos = true; decir('354 siga'); }
        else if (/^QUIT/i.test(linea)) { decir('221 chau'); socket.end(); }
        else decir('250 ok');
      }
      if (datos && (i = buffer.indexOf('\r\n.\r\n')) >= 0) {
        actual.crudo = buffer.slice(0, i); buffer = buffer.slice(i + 5); datos = false;
        recibidos.push(actual); actual = { auth: null, desde: null, para: [], crudo: '' };
        decir('250 aceptado');
      }
    });
    socket.on('error', () => {});
  });
  return new Promise((ok) => servidor.listen(0, '127.0.0.1', () => ok({ servidor, recibidos, puerto: servidor.address().port })));
}
const decodificarQP = (t) => t.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

test('CO-01 con SMTP configurado el email sale al servidor, con asunto, destinatario y enlace, y no toca la base', async () => {
  const { servidor, recibidos, puerto } = await servidorSmtp({ exigirAuth: true });
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(puerto), SMTP_SEGURO: 'false', SMTP_USUARIO: 'cuenta@ejemplo.test', SMTP_CLAVE: 'clave-de-app', SMTP_DESDE: 'FirmAuth <cuenta@ejemplo.test>' });
  try {
    const { Notificador } = await import('../app/correo.js');
    const baseTocada = [];
    const n = new Notificador({ query: async (t) => { baseTocada.push(t); return { rows: [] }; } });
    await n.enviar('ana@ejemplo.test', 'Te invitan a firmar: Contrato <b>2026</b>', 'Hola Ana "la firmante". Entrá con tu enlace.', 'http://localhost:4000/firmar.html?t=abc123_-XYZ');
    assert.equal(baseTocada.length, 0, 'con SMTP no se guarda nada en el buzón');
    assert.equal(recibidos.length, 1);
    const m = recibidos[0];
    assert.deepEqual(m.para, ['ana@ejemplo.test']);
    assert.equal(m.desde, 'cuenta@ejemplo.test');
    assert.equal(m.auth, 'cuenta@ejemplo.test:clave-de-app', 'envía el usuario y la clave configurados');
    const texto = decodificarQP(m.crudo);
    assert.match(m.crudo, /^Subject: /m);
    assert.ok(texto.includes('http://localhost:4000/firmar.html?t=abc123_-XYZ'), 'el enlace llega completo');
    assert.ok(texto.includes('&quot;la firmante&quot;'), 'el cuerpo HTML escapa las comillas del texto');
  } finally { servidor.close(); for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SEGURO', 'SMTP_USUARIO', 'SMTP_CLAVE', 'SMTP_DESDE']) delete process.env[k]; }
});

test('CO-02 si el servidor SMTP no responde, enviar falla con un mensaje claro y no deja el email en el buzón', async () => {
  const { servidor, puerto } = await servidorSmtp();
  servidor.close();                                       // el puerto queda cerrado
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(puerto), SMTP_DESDE: 'a@ejemplo.test' });
  try {
    const { Notificador } = await import('../app/correo.js');
    const n = new Notificador({ query: async () => { throw new Error('no debe usar la base'); } });
    await assert.rejects(() => n.enviar('ana@ejemplo.test', 'Asunto', 'Cuerpo'), /No se pudo enviar el email/);
  } finally { for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_DESDE']) delete process.env[k]; }
});

test('CO-03 en las pruebas automáticas (NODE_ENV=test) sin SMTP el email va al buzón de pruebas', async () => {
  delete process.env.SMTP_HOST;
  const previo = process.env.NODE_ENV; process.env.NODE_ENV = 'test';
  try {
    const { Notificador } = await import('../app/correo.js');
    const guardado = [];
    await new Notificador({ query: async (t, p) => { guardado.push(p); return { rows: [] }; } }).enviar('ana@ejemplo.test', 'Asunto', 'Cuerpo', 'http://x/y');
    assert.deepEqual(guardado, [['ana@ejemplo.test', 'Asunto', 'Cuerpo', 'http://x/y']]);
  } finally { if (previo === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previo; }
});

test('CO-04 fuera de las pruebas, sin SMTP no hay buzón falso: enviar falla y el servidor se niega a arrancar', async () => {
  delete process.env.SMTP_HOST;
  const previo = process.env.NODE_ENV; process.env.NODE_ENV = 'development';
  try {
    const { Notificador, exigirSmtp } = await import('../app/correo.js');
    const n = new Notificador({ query: async () => { throw new Error('no debe usar la base'); } });
    await assert.rejects(() => n.enviar('ana@ejemplo.test', 'Asunto', 'Cuerpo'), /Falta configurar el envío de email/);
    assert.throws(() => exigirSmtp(), /SMTP_HOST, SMTP_USUARIO, SMTP_CLAVE/);
  } finally { if (previo === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previo; }
});

test('CO-05 verificarSmtp comprueba la conexión con el servidor configurado', async () => {
  const { servidor, puerto } = await servidorSmtp();
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(puerto) });
  try {
    const { verificarSmtp } = await import('../app/correo.js');
    await verificarSmtp();                                // responde: no debe fallar
    servidor.close();
    process.env.SMTP_PORT = '1';                          // nada escucha ahí
    await assert.rejects(() => verificarSmtp());
  } finally { servidor.close(); delete process.env.SMTP_HOST; delete process.env.SMTP_PORT; }
});
