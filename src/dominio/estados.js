// Patrón State (comportamiento): cada estado del documento decide qué operaciones admite.
export class ErrorDeEstado extends Error {
  constructor(estado, operacion) {
    super(`Operación "${operacion}" no permitida en estado ${estado}`);
    this.name = 'ErrorDeEstado';
  }
}

export class EstadoDocumento {
  get nombre() { throw new Error('Clase abstracta'); }
  enviar() { throw new ErrorDeEstado(this.nombre, 'enviar'); }
  firmar() { throw new ErrorDeEstado(this.nombre, 'firmar'); }
  rechazar() { throw new ErrorDeEstado(this.nombre, 'rechazar'); }
  bloquear() { throw new ErrorDeEstado(this.nombre, 'bloquear'); }
}

export class Borrador extends EstadoDocumento {
  get nombre() { return 'Borrador'; }
  enviar(doc) {
    if (doc.firmantes.length === 0) throw new Error('El documento no tiene firmantes');
    doc.cambiarEstado(new EnFirma());
  }
}

export class EnFirma extends EstadoDocumento {
  get nombre() { return 'EnFirma'; }
  firmar(doc, firma) {
    doc.agregarFirma(firma);
    if (doc.firmasPendientes() === 0) doc.cambiarEstado(new Completo());
  }
  rechazar(doc, firmanteId, motivo) {
    doc.registrarRechazo(firmanteId, motivo);
    doc.cambiarEstado(new Rechazado());
  }
  bloquear(doc) { doc.cambiarEstado(new Bloqueado()); }
}

export class Completo extends EstadoDocumento { get nombre() { return 'Completo'; } }
export class Rechazado extends EstadoDocumento { get nombre() { return 'Rechazado'; } }
export class Bloqueado extends EstadoDocumento { get nombre() { return 'Bloqueado'; } }
