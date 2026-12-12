// Patrón Observer (comportamiento): el servicio publica eventos y los observadores reaccionan.
export class PublicadorEventos {
  constructor() { this.observadores = []; }
  suscribir(observador) { this.observadores.push(observador); }
  publicar(evento) { this.observadores.forEach((o) => o.notificar(evento)); }
}
