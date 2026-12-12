// Restauración (T07): verifica las sumas, restaura la base (completa y, si se indica, la diferencial),
// restaura el almacenamiento y comprueba la integridad de la auditoría.
// Uso: npm run restaurar -- resguardos/firmauth_AAAAMMDDHHMM [resguardos/firmauth_AAAAMMDDHHMM_dif]
// Requiere un usuario con permiso para restaurar (por ejemplo, del rol dbcreator o sysadmin).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sql from 'mssql';

const [completa, dif] = process.argv.slice(2);
if (!completa || !fs.existsSync(path.join(completa, 'resguardo.json'))) { console.log('Uso: npm run restaurar -- <carpeta del resguardo completo> [<carpeta del diferencial>]'); process.exit(2); }
const URL_BD = process.env.DATABASE_URL ?? 'Server=localhost,1433;Database=firmauth;User Id=firmauth;Password=FirmAuth.2026!;Encrypt=true;TrustServerCertificate=true';
const ALMACEN = process.env.ALMACEN_DIR ?? path.resolve('almacen');
const ultima = dif ?? completa;

for (const c of [completa, dif].filter(Boolean)) {
  const malas = fs.readFileSync(path.join(c, 'SHA256SUMS'), 'utf8').trim().split('\n').filter(Boolean).filter((l) => {
    const [suma, rel] = l.split('  ');
    return createHash('sha256').update(fs.readFileSync(path.join(c, rel))).digest('hex') !== suma;
  });
  if (malas.length) { console.error(`El resguardo ${c} está dañado: ${malas.length} archivos no coinciden con su suma.`); process.exit(1); }
}
console.log('Sumas de verificación correctas.');

const bd = /Database=([^;]+)/i.exec(URL_BD)[1];
const maestro = await new sql.ConnectionPool(URL_BD.replace(/Database=[^;]+/i, 'Database=master')).connect();
const bakCompleto = JSON.parse(fs.readFileSync(path.join(completa, 'resguardo.json'), 'utf8')).archivoBak;
const bakDif = dif ? JSON.parse(fs.readFileSync(path.join(dif, 'resguardo.json'), 'utf8')).archivoBak : null;
try {
  await maestro.request().batch(`IF DB_ID(N'${bd}') IS NOT NULL ALTER DATABASE [${bd}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE`);
  await maestro.request().input('bak', sql.NVarChar, bakCompleto).query(`RESTORE DATABASE [${bd}] FROM DISK = @bak WITH REPLACE, CHECKSUM${bakDif ? ', NORECOVERY' : ''}`);
  if (bakDif) await maestro.request().input('bak', sql.NVarChar, bakDif).query(`RESTORE DATABASE [${bd}] FROM DISK = @bak WITH CHECKSUM, RECOVERY`);
} finally {
  await maestro.request().batch(`IF DB_ID(N'${bd}') IS NOT NULL ALTER DATABASE [${bd}] SET MULTI_USER`).catch(() => {});
  await maestro.close();
}
if (fs.existsSync(path.join(ultima, 'almacen'))) fs.cpSync(path.join(ultima, 'almacen'), ALMACEN, { recursive: true });

const { consulta, cerrarPool } = await import('../app/db.js');
const { verificarCadena, aEvento } = await import('../app/cadenaBd.js');
const [c] = await consulta('SELECT (SELECT COUNT(*) FROM documento) AS documentos, (SELECT COUNT(*) FROM firma) AS firmas, (SELECT COUNT(*) FROM auditoria_cambio) AS cambios');
const eventos = await consulta('SELECT * FROM evento_cadena ORDER BY documento_id, id');
const porDoc = Object.groupBy(eventos, (e) => e.documento_id);
const alteradas = Object.values(porDoc).filter((evs) => !verificarCadena(evs.map(aEvento)).integra).length;
const n = Object.keys(porDoc).length;
await cerrarPool();
console.log(`Restaurado: ${c.documentos} documentos, ${c.firmas} firmas, ${c.cambios} cambios auditados.`);
console.log(alteradas ? `ATENCIÓN: ${alteradas} documentos con la cadena de auditoría alterada.` : `Cadenas de auditoría íntegras en ${n} ${n === 1 ? 'documento' : 'documentos'}.`);
