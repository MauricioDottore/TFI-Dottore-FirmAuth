// Autenticador de software para pruebas: genera passkeys ES256 y responde ceremonias WebAuthn
// igual que lo haría el autenticador de un celular, sin navegador ni hardware.
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';

function cabecera(mayor, n) {
  if (n < 24) return Buffer.from([(mayor << 5) | n]);
  if (n < 256) return Buffer.from([(mayor << 5) | 24, n]);
  const b = Buffer.alloc(3); b[0] = (mayor << 5) | 25; b.writeUInt16BE(n, 1); return b;
}
function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? cabecera(0, v) : cabecera(1, -1 - v);
  if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); return Buffer.concat([cabecera(3, b.length), b]); }
  if (Buffer.isBuffer(v)) return Buffer.concat([cabecera(2, v.length), v]);
  if (v instanceof Map) return Buffer.concat([cabecera(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  throw new Error('Tipo CBOR no soportado');
}
const sha = (b) => createHash('sha256').update(b).digest();

export class AutenticadorSoftware {
  // verificacionUsuario: false simula un autenticador que solo comprueba presencia (sin huella, rostro ni PIN).
  constructor(origen, rpId, { verificacionUsuario = true } = {}) { Object.assign(this, { origen, rpId, verificacionUsuario }); this.credenciales = new Map(); }

  crear(opciones) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]);
    const idCred = randomBytes(16);
    const largo = Buffer.alloc(2); largo.writeUInt16BE(idCred.length);
    const authData = Buffer.concat([sha(this.rpId), Buffer.from([this.verificacionUsuario ? 0x45 : 0x41]), Buffer.alloc(4), Buffer.alloc(16), largo, idCred, cbor(cose)]);
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: opciones.challenge, origin: this.origen, crossOrigin: false }));
    const attestation = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
    const id = idCred.toString('base64url');
    this.credenciales.set(id, { privateKey, contador: 0, userHandle: opciones.user.id });
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
      response: { clientDataJSON: clientData.toString('base64url'), attestationObject: attestation.toString('base64url'), transports: ['internal'] } };
  }

  obtener(opciones) {
    const ids = (opciones.allowCredentials ?? []).map((c) => c.id);
    const id = ids.find((x) => this.credenciales.has(x));
    if (!id) throw new Error('El autenticador no tiene una passkey para este sitio');
    const c = this.credenciales.get(id);
    c.contador += 1;
    const contador = Buffer.alloc(4); contador.writeUInt32BE(c.contador);
    const authData = Buffer.concat([sha(this.rpId), Buffer.from([this.verificacionUsuario ? 0x05 : 0x01]), contador]);
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: opciones.challenge, origin: this.origen, crossOrigin: false }));
    const firma = sign('sha256', Buffer.concat([authData, sha(clientData)]), c.privateKey);
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
      response: { clientDataJSON: clientData.toString('base64url'), authenticatorData: authData.toString('base64url'), signature: firma.toString('base64url'), userHandle: c.userHandle } };
  }
}
