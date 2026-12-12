// Patrón Builder (creacional): arma el dossier de evidencia paso a paso y valida antes de construir.
import { createHash } from 'node:crypto';
import { canonico } from '../infra/canonico.js';

export class DossierBuilder {
  constructor(documento) {
    this.documento = documento;
    this.firmas = null;
    this.eventos = null;
    this.autenticadores = {};
  }
  conFirmas(firmas) { this.firmas = firmas; return this; }
  conEventos(eventos) { this.eventos = eventos; return this; }
  conAutenticador(firmanteId, tipo) { this.autenticadores[firmanteId] = tipo; return this; }

  construir() {
    if (this.documento.estado.nombre !== 'Completo') throw new Error('Solo se emite dossier de documentos completos');
    if (!this.firmas || this.firmas.length === 0) throw new Error('Faltan las firmas');
    if (!this.eventos) throw new Error('Faltan los eventos de auditoría');
    const contenido = {
      documentoId: this.documento.id,
      titulo: this.documento.titulo,
      hashDocumento: this.documento.hash,
      firmas: this.firmas.map((f) => ({ ...f, autenticador: this.autenticadores[f.firmanteId] ?? 'desconocido' })),
      eventos: this.eventos,
    };
    const hashDossier = createHash('sha256').update(canonico(contenido)).digest('hex');
    return Object.freeze({ ...contenido, hashDossier });
  }
}
