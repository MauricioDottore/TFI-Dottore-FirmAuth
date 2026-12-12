// Patrón Strategy (comportamiento): la verificación de la firma es intercambiable.
export class VerificadorFirma {
  async verificar(/* respuesta, desafio, credencial */) { throw new Error('Clase abstracta'); }
}

// Implementación con WebAuthn. Recibe la función de verificación de @simplewebauthn/server
// por inyección, para poder reemplazarla en las pruebas.
export class VerificadorPasskey extends VerificadorFirma {
  constructor({ verifyAuthenticationResponse, origen, rpId }) {
    super();
    Object.assign(this, { verifyAuthenticationResponse, origen, rpId });
  }
  async verificar(respuesta, desafio, credencial) {
    const r = await this.verifyAuthenticationResponse({
      response: respuesta, expectedChallenge: desafio,
      expectedOrigin: this.origen, expectedRPID: this.rpId, credential: credencial,
    });
    return r.verified === true;
  }
}
