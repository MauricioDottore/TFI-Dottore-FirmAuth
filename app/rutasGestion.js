import { crearRouter, parametrosComunes } from './router.js';
import { fecha } from './validacion.js';
import { consulta } from './db.js';
import { verificarCadena, aEvento } from './cadenaBd.js';
import { requierePermiso } from './seguridad.js';
import { clavesEmisor, anclasEmisor } from './cripto.js';

const r = crearRouter();
parametrosComunes(r);

// ---------- Auditoría (RF-23 a RF-26) ----------
r.get('/auditoria/documentos/:id', requierePermiso('AUD_VER'), async (req, res) => {
  const d = (await consulta('SELECT id, titulo FROM documento WHERE id = $1 AND organizacion_id = $2', [req.params.id, req.usuario.organizacionId]))[0];
  if (!d) return res.status(404).json({ error: 'Documento inexistente' });
  const traza = await consulta('SELECT fecha, usuario, tabla, registro, operacion, campo, valor_anterior, valor_nuevo FROM dbo.fn_trazabilidad_documento($1) ORDER BY fecha, orden, campo', [d.id]);
  const eventos = (await consulta('SELECT * FROM evento_cadena WHERE documento_id = $1 ORDER BY id', [d.id])).map(aEvento);
  res.json({ documento: d, trazabilidad: traza, eventos, integridad: verificarCadena(eventos) });
});

r.get('/auditoria/sesiones', requierePermiso('AUD_VER'), async (req, res) => {
  const desde = fecha(req.query.desde, 'La fecha desde') ?? new Date(Date.now() - 30 * 864e5);
  const hasta = fecha(req.query.hasta, 'La fecha hasta', { finDelDia: true }) ?? new Date();
  const usuarios = (await consulta('SELECT nombre_usuario FROM usuario WHERE organizacion_id = $1', [req.usuario.organizacionId])).map((x) => x.nombre_usuario);
  const resumen = (await consulta('SELECT * FROM dbo.fn_reporte_sesiones($1, $2)', [desde, hasta])).filter((x) => usuarios.includes(x.usuario) || x.usuario === '(desconocido)');
  const detalle = await consulta(`SELECT TOP (100) nombre_usuario, tipo, exito, ip, fecha FROM auditoria_sesion
    WHERE fecha BETWEEN $1 AND $2 AND (nombre_usuario IN (SELECT value FROM OPENJSON($3)) OR nombre_usuario = '(desconocido)') ORDER BY fecha DESC`, [desde, hasta, usuarios]);
  res.json({ desde, hasta, resumen, detalle });
});

// ---------- Reportes de gestión (RF-27, RF-28) ----------
r.get('/reportes/tiempos', requierePermiso('REP_VER'), async (req, res) => {
  res.json(await consulta('SELECT tipo, mes, documentos, horas_promedio FROM v_tiempo_hasta_firma WHERE organizacion_id = $1 ORDER BY mes, tipo', [req.usuario.organizacionId]));
});

r.get('/reportes/resultados', requierePermiso('REP_VER'), async (req, res) => {
  const filas = await consulta('SELECT usuario, total, completados, rechazados, bloqueados, en_firma, tasa_exito FROM v_resultado_por_usuario WHERE organizacion_id = $1 ORDER BY usuario', [req.usuario.organizacionId]);
  res.json(filas.map((f) => ({ ...f, tasa_exito: Number(f.tasa_exito) })));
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
