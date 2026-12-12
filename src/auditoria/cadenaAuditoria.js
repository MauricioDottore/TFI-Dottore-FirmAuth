// Auditoría append-only con hash encadenado. Actúa como observador (patrón Observer).
import { createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');

export class CadenaAuditoria {
  constructor() { this.registros = []; }

  notificar(evento) {
    const hashPrevio = this.registros.at(-1)?.hash ?? 'GENESIS';
    const fecha = evento.fecha ?? new Date().toISOString();
    const cuerpo = JSON.stringify({ ...evento, fecha, hashPrevio });
    this.registros.push({ ...evento, fecha, hashPrevio, hash: sha(cuerpo) });
  }

  verificarIntegridad() {
    let previo = 'GENESIS';
    for (let i = 0; i < this.registros.length; i++) {
      const { hash, ...resto } = this.registros[i];
      if (resto.hashPrevio !== previo || sha(JSON.stringify(resto)) !== hash) return { integra: false, indiceRoto: i };
      previo = hash;
    }
    return { integra: true, indiceRoto: null };
  }
}
