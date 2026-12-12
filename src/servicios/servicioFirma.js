// Fachada (estructural) del circuito de firma. El método firmar es el analizado con ruta básica (T09).
import { Firma } from '../dominio/documento.js';

const error = (mensaje) => ({ ok: false, error: mensaje });
const ok = () => ({ ok: true });

export class ServicioFirma {
  constructor({ repo, almacen, hash, verificador, eventos, notificador, reloj = () => Date.now() }) {
    Object.assign(this, { repo, almacen, hash, verificador, eventos, notificador, reloj });
  }

  async enviarAFirma(documentoId) {
    const doc = await this.repo.buscarDocumento(documentoId);
    doc.enviar();
    await this.repo.guardar?.(doc);
    await this.invitarPendientes(doc);
    this.eventos.publicar({ tipo: 'envio', documentoId: doc.id });
    return ok();
  }

  async firmar(firmanteId, respuesta) {
    const firmante = await this.repo.buscarFirmante(firmanteId);              // 1
    if (!firmante) return error('no disponible');                            // 2 -> 4
    if (firmante.estado !== 'pendiente') return error('no disponible');      // 3 -> 4
    if (this.reloj() > firmante.venceEn) {                                   // 5
      await this.repo.marcarVencido(firmante);                               // 6
      return error('vencido');
    }
    const doc = await this.repo.buscarDocumento(firmante.documentoId);
    if (this.hash(await this.almacen.leer(doc)) !== doc.hash) {              // 7
      doc.bloquear();                                                        // 8
      await this.repo.guardar?.(doc);
      this.eventos.publicar({ tipo: 'incidente', documentoId: doc.id });
      return error('documento alterado');
    }
    if (!(await this.verificador.verificar(respuesta, firmante.desafio, respuesta.credencial))) // 9
      return error('firma inválida');                                        // 10
    doc.firmar(new Firma({ firmanteId, credencialId: respuesta.credencial?.id,          // 11
      hashVinculo: firmante.desafio, firmadoEn: new Date(this.reloj()).toISOString() }));
    await this.repo.guardar?.(doc);
    this.eventos.publicar({ tipo: 'firma', documentoId: doc.id, firmanteId });
    if (doc.firmasPendientes() > 0) await this.invitarPendientes(doc);       // 12
    else this.eventos.publicar({ tipo: 'completo', documentoId: doc.id });   // 13
    return ok();                                                             // 14
  }

  // En orden secuencial invita solo al siguiente firmante; en paralelo, a todos los pendientes
  // (el notificador no reenvía a quien ya fue invitado).
  async invitarPendientes(doc) {
    const aInvitar = doc.ordenSecuencial ? [doc.siguienteFirmante()].filter(Boolean) : doc.firmantes.filter((f) => f.estado === 'pendiente');
    for (const f of aInvitar) await this.notificador.invitar(f, doc);
  }
}
