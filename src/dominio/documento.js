import { Borrador } from './estados.js';

export class Firmante {
  constructor({ id, documentoId, nombre, email, orden, venceEn, desafio }) {
    Object.assign(this, { id, documentoId, nombre, email, orden, venceEn, desafio });
    this.estado = 'pendiente';
    this.firma = null; // composición: la firma existe solo como parte de la participación del firmante
  }
}

export class Firma {
  constructor({ firmanteId, credencialId, hashVinculo, firmadoEn }) {
    Object.assign(this, { firmanteId, credencialId, hashVinculo, firmadoEn });
  }
}

export class Documento {
  constructor({ id, titulo, hash, ordenSecuencial = true }) {
    Object.assign(this, { id, titulo, hash, ordenSecuencial });
    this.firmantes = [];   // composición: los firmantes existen solo dentro de su documento
    this.motivoRechazo = null;
    this.estado = new Borrador();
    this.observadores = [];
  }

  // Delegación al estado actual (patrón State)
  enviar() { this.estado.enviar(this); }
  firmar(firma) { this.estado.firmar(this, firma); }
  rechazar(firmanteId, motivo) { this.estado.rechazar(this, firmanteId, motivo); }
  bloquear() { this.estado.bloquear(this); }

  cambiarEstado(nuevo) {
    const anterior = this.estado.nombre;
    this.estado = nuevo;
    this.observadores.forEach((o) => o({ tipo: 'cambio_estado', documentoId: this.id, anterior, nuevo: nuevo.nombre }));
  }

  agregarFirmante(firmante) { this.firmantes.push(firmante); }

  // Atributo derivado (/firmas): las firmas de los firmantes del documento.
  get firmas() { return this.firmantes.map((f) => f.firma).filter(Boolean); }

  agregarFirma(firma) {
    const f = this.firmantes.find((x) => x.id === firma.firmanteId);
    if (!f || f.estado !== 'pendiente') throw new Error('Firmante no habilitado para firmar');
    f.estado = 'firmado';
    f.firma = firma;
  }

  registrarRechazo(firmanteId, motivo) {
    const f = this.firmantes.find((x) => x.id === firmanteId);
    if (!f) throw new Error('Firmante inexistente');
    f.estado = 'rechazado';
    this.motivoRechazo = motivo;
  }

  firmasPendientes() { return this.firmantes.filter((f) => f.estado === 'pendiente').length; }

  siguienteFirmante() {
    return this.firmantes.filter((f) => f.estado === 'pendiente').sort((a, b) => a.orden - b.orden)[0] ?? null;
  }
}
