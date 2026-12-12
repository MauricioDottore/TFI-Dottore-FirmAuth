// Estrategia de verificación con passkeys (WebAuthn), basada en VerificadorPasskey del núcleo.
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { VerificadorPasskey } from '../src/servicios/verificadores.js';
import { Configuracion } from '../src/infra/configuracion.js';

export class VerificadorApp extends VerificadorPasskey {
  constructor() {
    const { origen, rpId } = Configuracion.obtener().valores;
    super({ verifyAuthenticationResponse, origen, rpId });
    this.ultimo = null;
  }
  async verificar(respuesta, desafio, credencial) {
    if (!credencial) return false;
    const { credencial: _omitida, ...response } = respuesta;
    try {
      this.ultimo = await this.verifyAuthenticationResponse({
        response, expectedChallenge: desafio, expectedOrigin: this.origen, expectedRPID: this.rpId,
        credential: { id: credencial.id, publicKey: new Uint8Array(credencial.clave_publica), counter: Number(credencial.contador) },
        requireUserVerification: true,
      });
      return this.ultimo.verified === true;
    } catch {
      return false;
    }
  }
}
