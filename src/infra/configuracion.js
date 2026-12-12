// Patrón Singleton (creacional): una única configuración compartida por toda la aplicación.
export class Configuracion {
  static #instancia = null;
  static #creando = false;
  constructor() {
    if (!Configuracion.#creando) throw new Error('Usar Configuracion.obtener()');
    const produccion = process.env.NODE_ENV === 'production';
    const origen = process.env.ORIGEN ?? 'http://localhost:4000';
    const rpId = process.env.RP_ID ?? 'localhost';
    Configuracion.validar({ produccion, origen, rpId });
    this.valores = Object.freeze({
      produccion,
      rpId,
      origen,
      vencimientoInvitacionDias: Number(process.env.VENC_DIAS ?? 7),
      retencionAnios: 10,
      proxyConfiable: process.env.PROXY_CONFIABLE ?? 'loopback',
    });
  }
  // Falla al arrancar, no en medio de una firma: en producción exige HTTPS y que el RP ID corresponda al sitio.
  static validar({ produccion, origen, rpId }) {
    let url;
    try { url = new URL(origen); } catch { throw new Error(`ORIGEN no es una URL válida: ${origen}`); }
    if (produccion) {
      if (url.protocol !== 'https:') throw new Error('En producción ORIGEN debe usar https (WebAuthn exige un contexto seguro)');
      if (!process.env.RP_ID) throw new Error('En producción hay que definir RP_ID (el dominio del sitio)');
      if (url.hostname !== rpId && !url.hostname.endsWith(`.${rpId}`)) throw new Error(`RP_ID (${rpId}) no corresponde al dominio de ORIGEN (${url.hostname})`);
    }
  }
  static obtener() {
    if (!Configuracion.#instancia) {
      Configuracion.#creando = true;
      Configuracion.#instancia = new Configuracion();
      Configuracion.#creando = false;
    }
    return Configuracion.#instancia;
  }
}
