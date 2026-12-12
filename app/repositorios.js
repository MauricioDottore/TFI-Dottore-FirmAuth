// Repositorios: traducen entre las tablas y los objetos del dominio (incluido su estado).
import { Documento, Firmante, Firma } from '../src/dominio/documento.js';
import { Borrador, EnFirma, Completo, Rechazado, Bloqueado } from '../src/dominio/estados.js';
import { b64urlAhex } from './cripto.js';

const ESTADOS = { Borrador, EnFirma, Completo, Rechazado, Bloqueado };

function aFirmante(f) {
  const x = new Firmante({ id: f.id, documentoId: f.documento_id, nombre: f.nombre, email: f.email, orden: f.orden,
    venceEn: new Date(f.vence_en).getTime(), desafio: f.desafio });
  x.estado = f.estado;
  x.estadoOriginal = f.estado;      // para guardar solo lo que cambió y no pisar cambios de otra transacción
  return x;
}

export class RepositorioDocumentos {
  // contexto: { respuesta, verificador } de la firma en curso, para guardar la evidencia.
  constructor(c, contexto = {}) { this.c = c; this.contexto = contexto; }

  // Bloquea la fila del documento hasta el fin de la transacción: serializa las firmas simultáneas del mismo documento.
  async bloquear(documentoId) {
    const f = (await this.c.query('SELECT id FROM documento WITH (UPDLOCK, ROWLOCK) WHERE id = $1', [documentoId])).rows[0];
    return Boolean(f);
  }

  async buscarFirmante(id) {
    const f = (await this.c.query('SELECT * FROM firmante WHERE id = $1', [id])).rows[0];
    return f ? aFirmante(f) : null;
  }

  async buscarDocumento(id) {
    const d = (await this.c.query('SELECT * FROM documento WHERE id = $1', [id])).rows[0];
    if (!d) return null;
    const doc = new Documento({ id: d.id, titulo: d.titulo, hash: d.hash_sha256, ordenSecuencial: d.orden_secuencial });
    for (const f of (await this.c.query('SELECT * FROM firmante WHERE documento_id = $1 ORDER BY orden', [id])).rows) doc.agregarFirmante(aFirmante(f));
    const firmas = (await this.c.query('SELECT fi.* FROM firma fi JOIN firmante f ON f.id = fi.firmante_id WHERE f.documento_id = $1', [id])).rows;
    for (const r of firmas) {
      const fi = new Firma({ firmanteId: r.firmante_id, credencialId: r.credencial_id, hashVinculo: r.hash_vinculo, firmadoEn: new Date(r.firmado_en).toISOString() });
      fi.persistida = true;
      doc.firmantes.find((f) => f.id === r.firmante_id).firma = fi;
    }
    doc.estado = new ESTADOS[d.estado]();
    Object.assign(doc, { motivoRechazo: d.motivo_rechazo, organizacionId: d.organizacion_id, ubicacion: d.ubicacion_archivo, creadoPor: d.creado_por, tipo: d.tipo });
    return doc;
  }

  async marcarVencido(f) {
    await this.c.query("UPDATE firmante SET estado = 'vencido' WHERE id = $1", [f.id]);
  }

  async guardar(doc) {
    await this.c.query(`UPDATE documento SET estado = $1, motivo_rechazo = $2,
        enviado_en = CASE WHEN $1 = 'EnFirma' AND enviado_en IS NULL THEN SYSDATETIMEOFFSET() ELSE enviado_en END,
        completado_en = CASE WHEN $1 = 'Completo' THEN coalesce(completado_en, SYSDATETIMEOFFSET()) ELSE completado_en END
      WHERE id = $3`, [doc.estado.nombre, doc.motivoRechazo ?? null, doc.id]);
    for (const f of doc.firmantes.filter((x) => x.estado !== x.estadoOriginal)) {
      await this.c.query('UPDATE firmante SET estado = $1 WHERE id = $2', [f.estado, f.id]);
      f.estadoOriginal = f.estado;
    }
    for (const fi of doc.firmas.filter((x) => !x.persistida)) {
      const r = this.contexto.respuesta;
      await this.c.query(`INSERT INTO firma(firmante_id, credencial_id, hash_vinculo, firma, datos_autenticador, datos_cliente, firmado_en)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [fi.firmanteId, fi.credencialId, b64urlAhex(fi.hashVinculo),
        Buffer.from(r.response.signature, 'base64url'), Buffer.from(r.response.authenticatorData, 'base64url'), r, new Date(fi.firmadoEn)]);
      const nuevo = this.contexto.verificador?.ultimo?.authenticationInfo?.newCounter;
      if (nuevo !== undefined) await this.c.query('UPDATE credencial SET contador = $1 WHERE id = $2', [BigInt(nuevo), fi.credencialId]);
      fi.persistida = true;
    }
  }
}
