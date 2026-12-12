// Resguardo (T07) con las copias nativas de SQL Server más el almacenamiento de archivos.
// Uso: npm run resguardo                  copia completa
//      npm run resguardo -- --diferencial  copia diferencial (cambios desde la última completa)
// La copia .bak la escribe el servicio de SQL Server en su carpeta de copias por defecto
// (o en RESGUARDO_BD_DIR, que debe ser accesible para ese servicio).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { consulta, cerrarPool } from '../app/db.js';

const diferencial = process.argv.includes('--diferencial');
const ALMACEN = process.env.ALMACEN_DIR ?? path.resolve('almacen');
const DESTINO = path.resolve(process.env.RESGUARDO_DIR ?? 'resguardos');
const marca = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const carpeta = path.join(DESTINO, `firmauth_${marca}${diferencial ? '_dif' : ''}`);

try {
  const [{ bd, dirDefecto, edicion }] = await consulta("SELECT DB_NAME() AS bd, CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS NVARCHAR(400)) AS dirDefecto, CAST(SERVERPROPERTY('Edition') AS NVARCHAR(100)) AS edicion");
  const dirBd = process.env.RESGUARDO_BD_DIR ?? dirDefecto;
  const separador = dirBd.includes('\\') ? '\\' : '/';
  const archivoBak = `${dirBd.replace(/[\\/]$/, '')}${separador}firmauth_${marca}${diferencial ? '_dif' : ''}.bak`;
  const compresion = /express/i.test(edicion) ? '' : ', COMPRESSION'; // Express no admite compresión
  await consulta(`BACKUP DATABASE [${bd}] TO DISK = $1 WITH ${diferencial ? 'DIFFERENTIAL, ' : ''}INIT, CHECKSUM${compresion}, NAME = $2`, [archivoBak, `FirmAuth ${diferencial ? 'diferencial' : 'completo'} ${marca}`]);
  await consulta('RESTORE VERIFYONLY FROM DISK = $1 WITH CHECKSUM', [archivoBak]);

  fs.mkdirSync(carpeta, { recursive: true });
  if (fs.existsSync(ALMACEN)) fs.cpSync(ALMACEN, path.join(carpeta, 'almacen'), { recursive: true });
  const sumas = [];
  (function recorrer(d) {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) recorrer(p);
      else sumas.push(`${createHash('sha256').update(fs.readFileSync(p)).digest('hex')}  ${path.relative(carpeta, p)}`);
    }
  })(path.join(carpeta, 'almacen'));
  fs.writeFileSync(path.join(carpeta, 'SHA256SUMS'), `${sumas.join('\n')}\n`);
  fs.writeFileSync(path.join(carpeta, 'resguardo.json'), JSON.stringify({ base: bd, archivoBak, tipo: diferencial ? 'diferencial' : 'completo', fecha: new Date().toISOString() }, null, 2));
  console.log(`Copia ${diferencial ? 'diferencial' : 'completa'} de la base verificada: ${archivoBak}`);
  console.log(`Almacenamiento y sumas de verificación en ${carpeta} (${sumas.length} archivos).`);
  console.log('Copiá ambos a otro medio o ubicación (por ejemplo, almacenamiento en otra región).');
} catch (e) {
  console.error('No se pudo hacer el resguardo:', e.message);
  process.exitCode = 1;
} finally { await cerrarPool(); }
