// Evidencia: emisión del certificado (Builder del núcleo) y verificación independiente.
import PDFDocument from 'pdfkit';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { DossierBuilder } from '../src/dominio/dossierBuilder.js';
import { Configuracion } from '../src/infra/configuracion.js';
import { RepositorioDocumentos } from './repositorios.js';
import { CadenaAuditoriaBd, verificarCadena, aEvento } from './cadenaBd.js';
import { sha256hex, hashVinculo, hexAb64url, canonico, firmarEmisor, verificarEmisor, clavesEmisor, huellaClave } from './cripto.js';
import * as almacen from './almacen.js';
import { ErrorHttp } from './errores.js';
import { json } from './db.js';

export const FORMATO = 'firmauth-evidencia/2';
const ACLARACION = 'Firma electrónica en los términos del art. 5 de la Ley 25.506. No es firma digital. '
  + 'La identidad de cada firmante (nombre y email) fue declarada por la organización que cargó el documento y está vinculada '
  + 'criptográficamente a la firma de su passkey. Las fechas y el historial los certifica FirmAuth con la clave del emisor.';

export class ErrorEvidencia extends ErrorHttp { constructor(m, estado = 409) { super(estado, m); } }

// Fachada de la evidencia: emite el certificado (con el Builder del núcleo) y lo verifica de forma independiente.
export class ServicioEvidencia {
  constructor(c, usuario) {
    this.c = c;
    this.usuario = usuario;
    this.repo = new RepositorioDocumentos(c);
    this.cadena = new CadenaAuditoriaBd(c, usuario.nombre);
  }

  async emitirCertificado(documentoId) {
    const { c, usuario } = this;
    await this.repo.bloquear(documentoId);
    const doc = await this.repo.buscarDocumento(documentoId);
    if (!doc || doc.organizacionId !== usuario.organizacionId) throw new ErrorEvidencia('Documento inexistente', 404);
    const { cadena } = this;
    if (doc.estado.nombre !== 'Completo') {                                                  // RN11
      const faltan = doc.firmantes.filter((f) => f.estado !== 'firmado').map((f) => f.nombre);
      throw new ErrorEvidencia(`El documento no está completo. Faltan: ${faltan.join(', ')}`);
    }
    const eventos = (await c.query('SELECT * FROM evento_cadena WHERE documento_id = $1 ORDER BY id', [documentoId])).rows.map(aEvento);
    if (!verificarCadena(eventos).integra) {                                                  // RN12
      cadena.notificar({ tipo: 'incidente', documentoId, motivo: 'cadena de auditoría alterada' });
      await cadena.vaciar();
      throw new ErrorEvidencia('La cadena de auditoría del documento está alterada: no se emite el certificado');
    }
    const { rpId, origen } = Configuracion.obtener().valores;
    const filas = (await c.query(`SELECT fi.*, f.nombre, f.email, f.orden, f.nonce, cr.clave_publica, cr.tipo_dispositivo, cr.respaldada
      FROM firma fi JOIN firmante f ON f.id = fi.firmante_id JOIN credencial cr ON cr.id = fi.credencial_id
      WHERE f.documento_id = $1 ORDER BY f.orden`, [documentoId])).rows;
    const firmas = filas.map((r) => ({
      firmanteId: r.firmante_id, firmante: { nombre: r.nombre, email: r.email, orden: r.orden },
      credencialId: r.credencial_id, clavePublica: Buffer.from(r.clave_publica).toString('base64url'),
      hashVinculo: r.hash_vinculo.trim(), nonce: r.nonce, firmadoEn: new Date(r.firmado_en).toISOString(), respuesta: json(r.datos_cliente),
    }));
    for (const f of firmas) if (!(await ServicioEvidencia.verificarAsercion(f, rpId, origen))) throw new ErrorEvidencia(`La firma de ${f.firmante.nombre} no verifica`);
    const builder = new DossierBuilder(doc).conFirmas(firmas).conEventos(eventos);
    const TIPOS = { singleDevice: 'passkey en un solo dispositivo', multiDevice: 'passkey sincronizada' };
    filas.forEach((r) => builder.conAutenticador(r.firmante_id, TIPOS[r.tipo_dispositivo] ?? 'passkey'));
    const dossier = builder.construir();
    const emitidoEn = new Date().toISOString();
    const { publica, huella } = clavesEmisor();
    const certificado = {
      formato: FORMATO,
      aclaracion: ACLARACION,
      emisor: { nombre: 'FirmAuth', rpId, origen, clavePublica: publica, huella },
      emitidoEn, dossier,
      firmaEmisor: firmarEmisor(canonico({ formato: FORMATO, hashDossier: dossier.hashDossier, documentoId, emitidoEn, huellaEmisor: huella })),
    };
    const id = (await c.query(`INSERT INTO dossier(documento_id, hash_dossier, ubicacion_archivo, emitido_por)
      VALUES ($1, $2, 'pendiente', $3); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;`, [documentoId, dossier.hashDossier, usuario.id])).rows[0].id;
    const ubicacion = await almacen.guardar(`certificados/${id}.json`, JSON.stringify(certificado, null, 2));
    await almacen.guardar(`certificados/${id}.pdf`, await ServicioEvidencia.pdfCertificado(certificado));
    await c.query('UPDATE dossier SET ubicacion_archivo = $1 WHERE id = $2', [ubicacion, id]);
    cadena.notificar({ tipo: 'emision', documentoId, dossierId: id, hashDossier: dossier.hashDossier });
    await cadena.vaciar();
    return { id, hashDossier: dossier.hashDossier };
  }

  // Verifica un certificado sin base de datos ni servidor. «anclas» son las huellas de las claves de emisor que el
  // verificador reconoce: sin ellas, el archivo puede ser íntegro pero no se puede saber quién lo emitió.
  static async verificarCertificado(documento, cert, { anclas = null } = {}) {
    const chequeos = [];
    const ok = (nombre, resultado, detalle = '', obligatorio = true) => chequeos.push({ nombre, ok: Boolean(resultado), detalle, obligatorio });
    const informe = (extra = {}) => ({ integro: chequeos.filter((x) => x.obligatorio).every((x) => x.ok), emisorConfirmado: false, chequeos, ...extra });
    const d = cert?.dossier;
    if (!d || cert.formato !== FORMATO) {
      ok('Formato del archivo verificable', false, cert?.formato ? `Formato no soportado: ${String(cert.formato).slice(0, 40)}` : 'No es un certificado de FirmAuth');
      return informe();
    }
    try {
      const estructura = Array.isArray(d.firmas) && d.firmas.length > 0 && Array.isArray(d.eventos) && typeof d.hashDocumento === 'string'
        && typeof d.hashDossier === 'string' && typeof cert.firmaEmisor === 'string' && typeof cert.emisor?.clavePublica === 'string';
      ok('Estructura del archivo verificable', estructura);
      if (!estructura) return informe();
      ok('El documento coincide con la huella certificada', sha256hex(documento) === d.hashDocumento);
      const { hashDossier, ...contenido } = d;
      ok('El certificado no fue modificado', sha256hex(canonico(contenido)) === hashDossier);
      const huella = huellaClave(cert.emisor.clavePublica);
      ok('La firma del emisor es válida', verificarEmisor(canonico({ formato: cert.formato, hashDossier, documentoId: d.documentoId, emitidoEn: cert.emitidoEn, huellaEmisor: huella }),
        cert.firmaEmisor, cert.emisor.clavePublica));
      const reconocido = Array.isArray(anclas) && anclas.map((a) => String(a).toLowerCase()).includes(huella);
      if (Array.isArray(anclas)) ok('El emisor es una clave reconocida de FirmAuth', reconocido, reconocido ? `huella ${huella.slice(0, 16)}…` : 'La clave del emisor no es ninguna de las claves de FirmAuth');
      else ok('El emisor es una clave reconocida de FirmAuth', false, `Sin huella de referencia: compare la huella ${huella} con la que publica FirmAuth`, false);
      for (const f of d.firmas) {
        const vinculo = hashVinculo({ hashDocumento: d.hashDocumento, documentoId: d.documentoId, titulo: d.titulo, firmanteId: f.firmanteId,
          nombre: f.firmante?.nombre, email: f.firmante?.email, nonce: f.nonce }) === f.hashVinculo;
        const firma = vinculo && await ServicioEvidencia.verificarAsercion(f, cert.emisor.rpId, cert.emisor.origen);
        ok(`Firma de ${String(f.firmante?.nombre ?? '?').slice(0, 60)}`, vinculo && firma,
          !vinculo ? 'el nombre, el email, el título o el documento no coinciden con lo que firmó la passkey'
            : (firma ? `passkey verificada con huella, rostro o PIN; ${f.autenticador}` : 'la firma no verifica'));
      }
      const cadena = verificarCadena(d.eventos);
      ok('Historial de auditoría íntegro', cadena.integra && d.eventos.every((e) => e.documentoId === d.documentoId), `${d.eventos.length} eventos`);
      ok('El historial registra cada firma', d.firmas.every((f) => d.eventos.some((e) => e.tipo === 'firma' && e.detalle?.firmanteId === f.firmanteId)));
      return informe({ emisorConfirmado: reconocido, emisor: { huella }, documento: { titulo: d.titulo, firmas: d.firmas.length } });
    } catch {
      ok('Estructura del archivo verificable', false, 'El archivo contiene datos inválidos');
      return informe();
    }
  }

  // Verifica una firma (aserción WebAuthn) contra la clave pública y el hash de vínculo. Exige verificación de usuario.
  static async verificarAsercion(f, rpId, origen) {
    try {
      const r = await verifyAuthenticationResponse({
        response: f.respuesta, expectedChallenge: hexAb64url(f.hashVinculo), expectedOrigin: origen, expectedRPID: rpId,
        credential: { id: f.credencialId, publicKey: new Uint8Array(Buffer.from(f.clavePublica, 'base64url')), counter: 0 },
        requireUserVerification: true,
      });
      return r.verified === true;
    } catch { return false; }
  }

  static pdfCertificado(cert) {
    return new Promise((resolve) => {
      const pdf = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Certificado de evidencia: ${cert.dossier.titulo}` } });
      const partes = [];
      pdf.on('data', (b) => partes.push(b)).on('end', () => resolve(Buffer.concat(partes)));
      const d = cert.dossier;
      pdf.font('Helvetica-Bold').fontSize(18).text('Certificado de evidencia de firma electrónica');
      pdf.moveDown(0.3).font('Helvetica').fontSize(9).fillColor('#444').text(cert.aclaracion).fillColor('#000');
      pdf.moveDown().fontSize(11).font('Helvetica-Bold').text('Documento');
      pdf.font('Helvetica').fontSize(10).text(`Título: ${d.titulo}`).text(`Identificador: ${d.documentoId}`).text(`Huella SHA-256: ${d.hashDocumento}`);
      pdf.moveDown().font('Helvetica-Bold').fontSize(11).text('Firmas');
      for (const f of d.firmas) {
        pdf.font('Helvetica').fontSize(10).text(`${f.firmante.orden}. ${f.firmante.nombre} <${f.firmante.email}>`)
          .fontSize(9).text(`   Firmado: ${f.firmadoEn}   Autenticador: ${f.autenticador}`).text(`   Hash de vínculo: ${f.hashVinculo}`);
      }
      pdf.moveDown().font('Helvetica-Bold').fontSize(11).text('Historial de auditoría');
      for (const e of d.eventos) pdf.font('Helvetica').fontSize(9).text(`${e.fecha}  ${e.tipo}  ${e.detalle?.actor ?? ''}`);
      pdf.moveDown().font('Helvetica-Bold').fontSize(11).text('Integridad y emisor');
      pdf.font('Helvetica').fontSize(9).text(`Hash del certificado: ${d.hashDossier}`).text(`Emitido: ${cert.emitidoEn}`)
        .text(`Huella de la clave del emisor: ${cert.emisor.huella}`)
        .text('Para verificarlo, cargue el documento y el archivo verificable (.json) en la página pública de verificación de FirmAuth, o use el verificador independiente (npm run verificar -- certificado.json documento.pdf --huella <huella del emisor>). La huella del emisor se publica en /.well-known/firmauth-emisor.json.');
      pdf.end();
    });
  }
}
