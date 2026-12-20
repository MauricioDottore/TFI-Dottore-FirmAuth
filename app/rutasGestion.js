import { crearRouter, parametrosComunes } from './router.js';
import { fecha } from './validacion.js';
import { consulta } from './db.js';
import { verificarCadena, aEvento } from './cadenaBd.js';
import { requierePermiso } from './seguridad.js';
import { clavesEmisor, anclasEmisor } from './cripto.js';
import { enviarExcel, valorCelda } from './excel.js';
import { ErrorHttp } from './errores.js';
import { presentarTrazabilidad } from '../src/auditoria/presentacion.js';
import { armarTablero, periodoDesde, inicioSemanas } from '../src/servicios/tablero.js';

const r = crearRouter();
parametrosComunes(r);

// ---------- Auditoría (RF-23 a RF-26) ----------
async function datosTrazabilidad(id, organizacionId) {
  const d = (await consulta('SELECT id, titulo FROM documento WHERE id = $1 AND organizacion_id = $2', [id, organizacionId]))[0];
  if (!d) return null;
  const traza = await consulta('SELECT fecha, usuario, tabla, registro, operacion, campo, valor_anterior, valor_nuevo FROM dbo.fn_trazabilidad_documento($1) ORDER BY fecha, orden, campo', [d.id]);
  const firmantes = await consulta('SELECT id, nombre, email, orden FROM firmante WHERE documento_id = $1', [d.id]);
  const eventos = (await consulta('SELECT * FROM evento_cadena WHERE documento_id = $1 ORDER BY id', [d.id])).map(aEvento);
  return { documento: d, trazabilidad: presentarTrazabilidad(traza, firmantes), eventos, integridad: verificarCadena(eventos) };
}

r.get('/auditoria/documentos/:id', requierePermiso('AUD_VER'), async (req, res) => {
  const datos = await datosTrazabilidad(req.params.id, req.usuario.organizacionId);
  if (!datos) return res.status(404).json({ error: 'Documento inexistente' });
  res.json(datos);
});

r.get('/auditoria/documentos/:id/excel', requierePermiso('AUD_VER'), async (req, res) => {
  const datos = await datosTrazabilidad(req.params.id, req.usuario.organizacionId);
  if (!datos) return res.status(404).json({ error: 'Documento inexistente' });
  await enviarExcel(res, `auditoria_documento_${datos.documento.id}`, [
    { nombre: 'Trazabilidad', columnas: [
      { titulo: 'Fecha', clave: 'fecha', ancho: 18 }, { titulo: 'Usuario', clave: 'usuario', ancho: 28 }, { titulo: 'Automático', clave: 'automatico' },
      { titulo: 'Sobre qué', clave: 'sujeto', ancho: 32 }, { titulo: 'Operación', clave: 'operacionNombre', ancho: 14 }, { titulo: 'Campo', clave: 'campoNombre', ancho: 26 },
      { titulo: 'Valor anterior', clave: 'valor_anterior', ancho: 40 }, { titulo: 'Valor nuevo', clave: 'valor_nuevo', ancho: 40 }],
    filas: datos.trazabilidad.map((x) => ({ ...x, fecha: new Date(x.fecha), automatico: x.automatico ? 'Sí' : 'No',
      valor_anterior: valorCelda(x.valor_anterior), valor_nuevo: valorCelda(x.valor_nuevo) })) },
    { nombre: 'Eventos', columnas: [{ titulo: 'Fecha', clave: 'fecha', ancho: 18 }, { titulo: 'Tipo', clave: 'tipo', ancho: 24 }, { titulo: 'Hash', clave: 'hash', ancho: 70 }],
      filas: datos.eventos.map((e) => ({ fecha: new Date(e.fecha), tipo: e.tipo, hash: e.hash })) },
  ]);
});

const LIMITE_SESIONES = 500;          // pantalla
const LIMITE_SESIONES_EXCEL = 50000;  // exportación: protege la memoria del servidor ante rangos muy amplios
// Solo los usuarios de la organización. Los intentos con un usuario inexistente ('(desconocido)') no pertenecen
// a ninguna organización: mostrarlos acá expondría IPs y horarios de intentos ajenos a todas las organizaciones.
async function datosSesiones(query, organizacionId, limite) {
  const desde = fecha(query.desde, 'La fecha desde') ?? new Date(Date.now() - 30 * 864e5);
  const hasta = fecha(query.hasta, 'La fecha hasta', { finDelDia: true }) ?? new Date();
  if (desde > hasta) throw new ErrorHttp(400, 'La fecha desde no puede ser posterior a la fecha hasta');
  const usuarios = (await consulta('SELECT nombre_usuario FROM usuario WHERE organizacion_id = $1', [organizacionId])).map((x) => x.nombre_usuario);
  const resumen = (await consulta('SELECT * FROM dbo.fn_reporte_sesiones($1, $2)', [desde, hasta])).filter((x) => usuarios.includes(x.usuario));
  const filas = await consulta(`SELECT TOP (${limite + 1}) nombre_usuario, tipo, exito, ip, fecha FROM auditoria_sesion
    WHERE fecha BETWEEN $1 AND $2 AND nombre_usuario IN (SELECT value FROM OPENJSON($3)) ORDER BY fecha DESC`, [desde, hasta, usuarios]);
  const truncado = filas.length > limite;
  return { desde, hasta, resumen, detalle: truncado ? filas.slice(0, limite) : filas, truncado };
}

r.get('/auditoria/sesiones', requierePermiso('AUD_VER'), async (req, res) => {
  res.json(await datosSesiones(req.query, req.usuario.organizacionId, LIMITE_SESIONES));
});

const dia = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
r.get('/auditoria/sesiones/excel', requierePermiso('AUD_VER'), async (req, res) => {
  const s = await datosSesiones(req.query, req.usuario.organizacionId, LIMITE_SESIONES_EXCEL);
  const aviso = s.truncado ? [{ nombre: 'Aviso', columnas: [{ titulo: 'Aviso', clave: 'a', ancho: 90 }],
    filas: [{ a: `Se exportaron los ${LIMITE_SESIONES_EXCEL.toLocaleString('es-AR')} eventos más recientes del período. Acotá las fechas para ver el resto.` }] }] : [];
  await enviarExcel(res, `auditoria_sesiones_${dia(s.desde)}_${dia(s.hasta)}`, [
    { nombre: 'Resumen', columnas: [{ titulo: 'Usuario', clave: 'usuario', ancho: 28 }, { titulo: 'Ingresos', clave: 'logins_exitosos' },
      { titulo: 'Ingresos fallidos', clave: 'logins_fallidos', ancho: 18 }, { titulo: 'Cierres', clave: 'logouts' }, { titulo: 'Último ingreso', clave: 'ultimo_acceso', ancho: 18 }],
    filas: s.resumen.map((x) => ({ ...x, logins_exitosos: Number(x.logins_exitosos), logins_fallidos: Number(x.logins_fallidos), logouts: Number(x.logouts),
      ultimo_acceso: x.ultimo_acceso ? new Date(x.ultimo_acceso) : '' })) },
    { nombre: 'Detalle', columnas: [{ titulo: 'Fecha', clave: 'fecha', ancho: 18 }, { titulo: 'Usuario', clave: 'nombre_usuario', ancho: 28 },
      { titulo: 'Evento', clave: 'evento' }, { titulo: 'Resultado', clave: 'resultado' }, { titulo: 'IP', clave: 'ip', ancho: 18 }],
    filas: s.detalle.map((x) => ({ fecha: new Date(x.fecha), nombre_usuario: x.nombre_usuario, evento: x.tipo === 'login' ? 'Ingreso' : 'Cierre',
      resultado: x.exito ? 'Correcto' : 'Rechazado', ip: x.ip ?? '' })) },
    ...aviso,
  ]);
});

// ---------- Reportes de gestión (RF-27, RF-28) ----------
r.get('/reportes/tiempos', requierePermiso('REP_VER'), async (req, res) => {
  res.json(await consulta('SELECT tipo, mes, documentos, horas_promedio FROM v_tiempo_hasta_firma WHERE organizacion_id = $1 ORDER BY mes, tipo', [req.usuario.organizacionId]));
});

r.get('/reportes/resultados', requierePermiso('REP_VER'), async (req, res) => {
  const filas = await consulta('SELECT usuario, total, completados, rechazados, bloqueados, en_firma, tasa_exito FROM v_resultado_por_usuario WHERE organizacion_id = $1 ORDER BY usuario', [req.usuario.organizacionId]);
  res.json(filas.map((f) => ({ ...f, tasa_exito: Number(f.tasa_exito) })));
});

// Tablero: indicadores, firmas por semana, embudo, tiempos, usuarios y demorados del período elegido.
async function datosTablero(periodo, organizacionId) {
  const ahora = new Date();
  const desde = periodoDesde(periodo, ahora);
  const documentos = await consulta(`SELECT d.id, d.titulo, d.tipo, d.estado, u.nombre_usuario AS usuario, d.enviado_en, d.completado_en,
      (SELECT COUNT(*) FROM firmante f WHERE f.documento_id = d.id AND f.estado = 'pendiente') AS pendientes,
      (SELECT MIN(f.vence_en) FROM firmante f WHERE f.documento_id = d.id AND f.estado = 'pendiente') AS proximo_vencimiento
    FROM documento d JOIN usuario u ON u.id = d.creado_por
    WHERE d.organizacion_id = $1 AND d.estado <> 'Borrador' AND (d.enviado_en >= $2 OR d.completado_en >= $2 OR d.estado = 'EnFirma')`, [organizacionId, desde]);
  const firmas = await consulta(`SELECT fi.firmado_en FROM firma fi JOIN firmante f ON f.id = fi.firmante_id JOIN documento d ON d.id = f.documento_id
    WHERE d.organizacion_id = $1 AND fi.firmado_en >= $2`, [organizacionId, inicioSemanas(desde)]);
  return { periodo: periodo ?? '90', desde, ...armarTablero({ documentos: documentos.map((d) => ({ ...d, pendientes: Number(d.pendientes) })), firmas, desde, ahora }) };
}

r.get('/reportes/tablero', requierePermiso('REP_VER'), async (req, res) => {
  res.json(await datosTablero(req.query.periodo, req.usuario.organizacionId));
});

const nulo = (v) => v ?? '';
r.get('/reportes/tablero/excel', requierePermiso('REP_VER'), async (req, res) => {
  const t = await datosTablero(req.query.periodo, req.usuario.organizacionId);
  const k = t.kpis;
  const n = { formato: '0.0' };
  await enviarExcel(res, `reportes_${t.periodo}d`, [
    { nombre: 'Indicadores', columnas: [{ titulo: 'Indicador', clave: 'i', ancho: 44 }, { titulo: 'Valor', clave: 'v', ancho: 14 }], filas: [
      { i: `Período (desde ${dia(t.desde)})`, v: `${t.periodo} días` },
      { i: 'Documentos enviados', v: k.enviados }, { i: 'Firmas realizadas', v: k.firmas },
      { i: 'Tasa de éxito (% sobre circuitos terminados)', v: nulo(k.tasaExito) }, { i: 'Tiempo mediano hasta completar (h)', v: nulo(k.medianaHoras) },
      { i: 'Completados en 48 h o menos (%)', v: nulo(k.dentro48) }, { i: 'En firma ahora', v: k.enFirma }, { i: 'En firma que vencen en 48 h', v: k.porVencer }] },
    { nombre: 'Firmas por semana', columnas: [{ titulo: 'Semana (lunes)', clave: 'semana', ancho: 16 }, { titulo: 'Firmas', clave: 'firmas' }], filas: t.firmasPorSemana },
    { nombre: 'Embudo', columnas: [{ titulo: 'Etapa', clave: 'e', ancho: 16 }, { titulo: 'Documentos', clave: 'v' }], filas: [
      { e: 'Enviados', v: t.embudo.enviados }, { e: 'Completados', v: t.embudo.completados }, { e: 'En firma', v: t.embudo.enFirma },
      { e: 'Rechazados', v: t.embudo.rechazados }, { e: 'Bloqueados', v: t.embudo.bloqueados }] },
    { nombre: 'Tiempo por tipo', columnas: [{ titulo: 'Tipo', clave: 'tipo', ancho: 20 }, { titulo: 'Documentos', clave: 'documentos' },
      { titulo: 'Mediana (h)', clave: 'medianaHoras', ...n }, { titulo: 'Promedio (h)', clave: 'promedioHoras', ...n }, { titulo: 'En 48 h o menos (%)', clave: 'dentro48', ...n, ancho: 20 }],
    filas: t.tiempoPorTipo },
    { nombre: 'Por usuario', columnas: [{ titulo: 'Usuario', clave: 'usuario', ancho: 20 }, { titulo: 'Total', clave: 'total' }, { titulo: 'Completados', clave: 'completados' },
      { titulo: 'En firma', clave: 'enFirma' }, { titulo: 'Rechazados', clave: 'rechazados' }, { titulo: 'Bloqueados', clave: 'bloqueados' }, { titulo: 'Tasa de éxito (%)', clave: 'tasaExito', ...n, ancho: 18 }],
    filas: t.porUsuario.map((u) => ({ ...u, tasaExito: nulo(u.tasaExito) })) },
    { nombre: 'Demorados', columnas: [{ titulo: 'Id', clave: 'id', ancho: 8 }, { titulo: 'Documento', clave: 'titulo', ancho: 40 }, { titulo: 'Tipo', clave: 'tipo', ancho: 16 },
      { titulo: 'Usuario', clave: 'usuario', ancho: 16 }, { titulo: 'Enviado', clave: 'enviado_en', ancho: 18 }, { titulo: 'Horas en firma', clave: 'horas', ...n, ancho: 16 },
      { titulo: 'Firmantes pendientes', clave: 'pendientes', ancho: 20 }, { titulo: 'Próximo vencimiento', clave: 'proximo_vencimiento', ancho: 20 }],
    filas: t.demorados.map((d) => ({ ...d, enviado_en: new Date(d.enviado_en), proximo_vencimiento: d.proximo_vencimiento ? new Date(d.proximo_vencimiento) : '' })) },
  ]);
});

// Clave pública del emisor de certificados (para verificar fuera del sistema).
r.get('/evidencia/clave-publica', (req, res) => res.type('text/plain').send(clavesEmisor().publica));
r.get('/evidencia/emisor', (req, res) => res.json({ nombre: 'FirmAuth', huella: clavesEmisor().huella, clavePublica: clavesEmisor().publica, huellasReconocidas: anclasEmisor() }));

// ---------- Buzón de correo simulado: solo lo usan las pruebas automáticas (NODE_ENV=test); los emails reales salen por SMTP ----------
r.get('/dev/buzon', async (req, res) => {
  if (process.env.NODE_ENV !== 'test') return res.status(404).end();
  res.json(await consulta('SELECT TOP (100) * FROM buzon ORDER BY id DESC'));
});

export default r;
