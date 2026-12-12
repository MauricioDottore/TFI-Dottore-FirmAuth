// Migraciones de la base de datos (SQL Server): aplica en orden, una sola vez cada una, y registra su suma de verificación.
// Uso: npm run migrar. Los pasos base (1 a 5) no se modifican nunca; todo cambio posterior es un archivo nuevo en
// sql/migraciones, con el nombre NNNN_descripcion.sql.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { consulta, ejecutarScript, cerrarPool } from '../app/db.js';
import { log } from '../app/log.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sql');
// Paso 2 intenta tablas ledger (SQL Server 2022 las admite en todas las ediciones recientes) y, si la instancia no las admite, usa triggers.
const BASE = [[1, ['01_esquema.sql']], [2, ['02_auditoria.sql', '02_auditoria_sin_ledger.sql']], [3, ['03_auditoria_objetos.sql', '04_reportes.sql']],
  [4, ['05_seguridad.sql']], [5, ['06_aplicacion.sql']]];

export function listarMigraciones() {
  const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
  const base = BASE.map(([version, archivos]) => ({ version, archivo: archivos[0], archivos, sql: leer(archivos[0]),
    checksum: createHash('sha256').update(leer(archivos[0]) + (version === 3 ? leer(archivos[1]) : '')).digest('hex') }));
  const dir = path.join(raiz, 'migraciones');
  const nuevas = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort().map((archivo) => {
    const texto = fs.readFileSync(path.join(dir, archivo), 'utf8');
    return { version: Number(archivo.slice(0, 4)), archivo: `migraciones/${archivo}`, sql: texto, checksum: createHash('sha256').update(texto).digest('hex') };
  }) : [];
  const versiones = new Set();
  for (const m of [...base, ...nuevas]) { if (versiones.has(m.version)) throw new Error(`Versión de migración repetida: ${m.version}`); versiones.add(m.version); }
  return [...base, ...nuevas];
}

export async function migrar() {
  await consulta(`IF OBJECT_ID(N'dbo.schema_migracion') IS NULL CREATE TABLE schema_migracion (version INT NOT NULL PRIMARY KEY,
    archivo VARCHAR(200) NOT NULL, checksum CHAR(64) NOT NULL, aplicada_en DATETIMEOFFSET(3) NOT NULL DEFAULT SYSDATETIMEOFFSET())`);
  const todas = listarMigraciones();
  let aplicadas = new Map((await consulta('SELECT * FROM schema_migracion')).map((r) => [r.version, r]));
  const existente = (await consulta("SELECT OBJECT_ID(N'dbo.organizacion') AS t"))[0].t;
  if (!aplicadas.size && existente) {                      // instalación anterior al sistema de migraciones
    for (const m of todas.filter((x) => x.version <= BASE.length)) await consulta('INSERT INTO schema_migracion(version, archivo, checksum) VALUES ($1, $2, $3)', [m.version, m.archivo, m.checksum]);
    aplicadas = new Map((await consulta('SELECT * FROM schema_migracion')).map((r) => [r.version, r]));
  }
  const nuevas = [];
  const registrar = (m) => (c) => c.query('INSERT INTO schema_migracion(version, archivo, checksum) VALUES ($1, $2, $3)', [m.version, m.archivo, m.checksum]);
  for (const m of todas) {
    const previa = aplicadas.get(m.version);
    if (previa) {
      if (previa.checksum.trim() !== m.checksum) throw new Error(`La migración ${m.archivo} fue modificada después de aplicarse`);
      continue;
    }
    try {
      if (m.version === 2) {
        try { await ejecutarScript(m.sql, { transaccion: true, antesDeConfirmar: registrar(m) }); } catch (e) {
          log.warn({ err: e }, 'no se pudieron crear tablas ledger: se usa la auditoría con triggers');
          await ejecutarScript(fs.readFileSync(path.join(raiz, m.archivos[1]), 'utf8'), { transaccion: true, antesDeConfirmar: registrar(m) });
        }
      } else if (m.version === 3) {
        await ejecutarScript(m.sql + '\nGO\n' + fs.readFileSync(path.join(raiz, m.archivos[1]), 'utf8'), { transaccion: true, antesDeConfirmar: registrar(m) });
      } else {
        await ejecutarScript(m.sql, { transaccion: true, antesDeConfirmar: registrar(m) });
      }
    } catch (e) { throw new Error(`Falló la migración ${m.archivo}: ${e.message}`, { cause: e }); }
    nuevas.push(m.archivo);
    log.info({ migracion: m.archivo }, 'migración aplicada');
  }
  return nuevas;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrar().then((n) => console.log(n.length ? `Migraciones aplicadas: ${n.join(', ')}` : 'La base ya está actualizada.'))
    .catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(cerrarPool);
}
