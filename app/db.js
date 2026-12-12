// Capa de datos para SQL Server: un único pool de conexiones (Singleton) y transacciones
// que informan a los triggers de auditoría qué usuario hizo cada cambio (SESSION_CONTEXT).
import sql from 'mssql';
import { log } from './log.js';

let pool = null;
const CADENA_DESARROLLO = 'Server=localhost,1433;Database=firmauth;User Id=firmauth;Password=FirmAuth.2026!;Encrypt=true;TrustServerCertificate=true';

export async function obtenerPool() {
  if (!pool) {
    const url = process.env.DATABASE_URL ?? (process.env.NODE_ENV === 'production' ? null : CADENA_DESARROLLO);
    if (!url) throw new Error('Falta DATABASE_URL: en producción no hay una conexión por defecto');
    const nuevo = new sql.ConnectionPool(/request timeout/i.test(url) ? url : `${url};Request Timeout=30000`);
    nuevo.on('error', (e) => log.error({ err: e }, 'error en una conexión de la base'));
    pool = await nuevo.connect();
  }
  return pool;
}
export async function cerrarPool() { if (pool) { await pool.close(); pool = null; } }

// Infiere el tipo de SQL Server de cada parámetro.
function tipoDe(v) {
  if (v === null || v === undefined) return [sql.NVarChar(4000), null];
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return [sql.VarBinary(sql.MAX), Buffer.from(v)];
  if (typeof v === 'boolean') return [sql.Bit, v];
  if (typeof v === 'bigint') return [sql.BigInt, v];
  if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) > 2147483647 ? [sql.BigInt, v] : [sql.Int, v]) : [sql.Float, v];
  if (v instanceof Date) return [sql.DateTimeOffset(3), v];
  // Objetos y listas viajan como JSON. Los textos cortos van como NVARCHAR(4000): sp_set_session_context
  // (sql_variant) no admite NVARCHAR(MAX).
  const texto = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return [texto.length <= 4000 ? sql.NVarChar(4000) : sql.NVarChar(sql.MAX), texto];
}

// Ejecuta una consulta con parámetros $1, $2… (se traducen a @p1, @p2…).
async function ejecutar(solicitud, texto, params = []) {
  params.forEach((v, i) => { const [tipo, valor] = tipoDe(v); solicitud.input(`p${i + 1}`, tipo, valor); });
  const r = await solicitud.query(texto.replace(/\$(\d+)/g, '@p$1'));
  return { rows: r.recordset ?? [], rowCount: (r.rowsAffected ?? []).reduce((a, b) => a + b, 0) };
}

export async function consulta(texto, params = []) {
  return (await ejecutar((await obtenerPool()).request(), texto, params)).rows;
}

const FIJAR_USUARIO = "EXEC sp_set_session_context @key = N'firmauth.usuario', @value = $1";

// Ejecuta fn dentro de una transacción con el usuario de la auditoría.
// Una transacción de SQL Server usa una sola conexión y esa conexión no admite dos consultas a la vez
// («There is another request in progress»). El código llama a c.query sin esperar en algunos lugares (por ejemplo, los
// observadores que guardan eventos de auditoría), así que las consultas de cada transacción se ponen en fila y corren de a una.
function consultasEnFila(transaccion) {
  let fila = Promise.resolve();
  return {
    query(texto, params) {
      const p = fila.then(() => ejecutar(new sql.Request(transaccion), texto, params));
      fila = p.catch(() => {});
      return p;
    },
    drenar: () => fila,        // espera a que termine todo lo pendiente
  };
}

export async function tx(usuario, fn) {
  const transaccion = new sql.Transaction(await obtenerPool());
  await transaccion.begin();
  const c = consultasEnFila(transaccion);
  try {
    await c.query(FIJAR_USUARIO, [usuario]);
    const r = await fn(c);
    await c.drenar();
    await c.query(FIJAR_USUARIO, [null]); // la conexión vuelve al pool sin usuario
    await transaccion.commit();
    return r;
  } catch (e) {
    await c.drenar();
    try { await c.query(FIJAR_USUARIO, [null]); } catch { /* transacción ya abortada */ }
    try { await transaccion.rollback(); } catch { /* ya revertida */ }
    throw e;
  }
}

// Ejecuta un script T-SQL separado en lotes por líneas "GO". Con transaccion, todos los lotes se aplican o ninguno;
// «antes de confirmar» recibe un ejecutor de consultas de esa misma transacción (por ejemplo, para registrar una migración).
export async function ejecutarScript(texto, { transaccion = false, antesDeConfirmar } = {}) {
  const p = await obtenerPool();
  const lotes = texto.split(/^\s*GO\s*$/im).map((x) => x.trim()).filter(Boolean);
  if (!transaccion) { for (const lote of lotes) await p.request().batch(lote); return; }
  const t = new sql.Transaction(p);
  await t.begin();
  try {
    for (const lote of lotes) await new sql.Request(t).batch(lote);
    if (antesDeConfirmar) await antesDeConfirmar(consultasEnFila(t));
    await t.commit();
  } catch (e) { try { await t.rollback(); } catch { /* ya revertida */ } throw e; }
}

// Utilidades para valores que SQL Server devuelve como texto
export const json = (v) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);
export const lista = (v) => (v ? String(v).split(',') : []);
