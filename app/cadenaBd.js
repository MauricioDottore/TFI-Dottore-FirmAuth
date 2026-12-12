// Observador que persiste los eventos en evento_cadena, con una cadena de hashes por documento.
import { sha256hex, canonico } from './cripto.js';
import { json } from './db.js';

export const GENESIS = '0'.repeat(64);

export function hashEvento({ tipo, documentoId, detalle, fecha, hashPrevio }) {
  return sha256hex(canonico({ tipo, documentoId, detalle, fecha, hashPrevio }));
}

export function verificarCadena(eventos) {
  let previo = GENESIS;
  for (let i = 0; i < eventos.length; i++) {
    const e = eventos[i];
    if (e.hashPrevio !== previo || hashEvento(e) !== e.hash) return { integra: false, indiceRoto: i };
    previo = e.hash;
  }
  return { integra: true, indiceRoto: null };
}

export function aEvento(fila) {
  return { tipo: fila.tipo, documentoId: fila.documento_id, detalle: json(fila.detalle), fecha: new Date(fila.fecha).toISOString(), hashPrevio: fila.hash_previo, hash: fila.hash };
}

export class CadenaAuditoriaBd {
  constructor(c, actor) { this.c = c; this.actor = actor; this.cola = Promise.resolve(); }

  notificar(evento) {
    this.cola = this.cola.then(() => this.#insertar(evento));
  }
  vaciar() { return this.cola; }

  async #insertar({ tipo, documentoId, ...resto }) {
    const previo = (await this.c.query('SELECT TOP (1) hash FROM evento_cadena WITH (UPDLOCK, HOLDLOCK) WHERE documento_id = $1 ORDER BY id DESC', [documentoId])).rows[0];
    const ev = { tipo, documentoId, detalle: { ...resto, actor: this.actor }, fecha: new Date().toISOString(), hashPrevio: previo?.hash ?? GENESIS };
    ev.hash = hashEvento(ev);
    await this.c.query('INSERT INTO evento_cadena(documento_id, tipo, detalle, hash_previo, hash, fecha) VALUES ($1, $2, $3, $4, $5, $6)',
      [documentoId, tipo, ev.detalle, ev.hashPrevio, ev.hash, new Date(ev.fecha)]);
  }
}
