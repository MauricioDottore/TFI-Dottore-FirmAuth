// Revisa el entorno antes de instalar o probar: Node, conexión, versión de SQL Server, permisos y nombres de base.
// Uso: npm run diagnostico   (usa DATABASE_URL y, si está, DATABASE_URL_TEST). No modifica nada.
import sql from 'mssql';

const MARCAS = { ok: '[ok]   ', falla: '[FALLA]', aviso: '[aviso]' };
let fallas = 0;
const decir = (tipo, texto) => { if (tipo === 'falla') fallas++; console.log(`${MARCAS[tipo]} ${texto}`); };
const nombreBase = (url) => /Database=([^;]+)/i.exec(url)?.[1] ?? null;

function explicar(e) {
  const m = `${e.code ?? ''} ${e.message}`;
  if (/ELOGIN|Login failed/i.test(m)) return 'El usuario o la contraseña no coinciden, o falta la autenticación mixta (SQL Server y Windows) en el servidor.';
  if (/ESOCKET|ECONNREFUSED|ETIMEOUT|Failed to connect|getaddrinfo/i.test(m)) return 'No se llega al servidor: revisá que el servicio esté iniciado, que TCP/IP esté habilitado y que el puerto sea el de la cadena (1433 por defecto).';
  if (/certificate|self.signed|SSL/i.test(m)) return 'Problema de certificado: agregá TrustServerCertificate=true a la cadena de conexión.';
  if (/Cannot open database/i.test(m)) return 'La base indicada no existe o el usuario no tiene acceso: creala y dale db_owner (ver README, sección 1).';
  return null;
}

async function revisar(etiqueta, url, { paraPruebas = false } = {}) {
  console.log(`\n== ${etiqueta} ==`);
  const base = nombreBase(url);
  if (!base) { decir('falla', 'La cadena no tiene «Database=…».'); return null; }
  let pool;
  try { pool = await new sql.ConnectionPool(url.replace(/Database=[^;]+/i, paraPruebas ? 'Database=master' : `Database=${base}`)).connect(); }
  catch (e) { decir('falla', `No se pudo conectar (${e.message}). ${explicar(e) ?? ''}`); return null; }
  try {
    const [f] = (await pool.request().query(`SELECT CAST(SERVERPROPERTY('ProductMajorVersion') AS INT) AS version, CAST(SERVERPROPERTY('Edition') AS NVARCHAR(100)) AS edicion,
      IS_SRVROLEMEMBER('dbcreator') AS creador, IS_SRVROLEMEMBER('sysadmin') AS admin, SUSER_SNAME() AS login`)).recordset;
    decir('ok', `Conectado como ${f.login} a SQL Server (${f.edicion}).`);
    if (f.version >= 16) decir('ok', `Versión ${f.version}: admite tablas ledger y las funciones que usa el esquema.`);
    else decir('falla', `Versión ${f.version}: el esquema necesita SQL Server 2022 (versión 16). Con una anterior fallan IS DISTINCT FROM y las tablas ledger.`);
    if (paraPruebas) {
      if (f.creador || f.admin) decir('ok', 'El login puede crear y borrar bases (las pruebas lo necesitan).');
      else decir('falla', 'El login no tiene el rol dbcreator: las pruebas no pueden crear su base. Ejecutá ALTER SERVER ROLE dbcreator ADD MEMBER <login>.');
      const existe = (await pool.request().input('b', sql.NVarChar, base).query('SELECT DB_ID(@b) AS id')).recordset[0].id;
      decir(existe ? 'aviso' : 'ok', existe ? `La base «${base}» ya existe y las pruebas la van a BORRAR y volver a crear. Confirmá que es descartable.` : `La base de pruebas «${base}» no existe: se crea sola.`);
    } else {
      const [b] = (await pool.request().query(`SELECT compatibility_level AS nivel, IS_MEMBER('db_owner') AS duenio FROM sys.databases WHERE name = DB_NAME()`)).recordset;
      decir(b.nivel >= 160 ? 'ok' : 'falla', `Nivel de compatibilidad de la base: ${b.nivel}${b.nivel >= 160 ? '.' : ' (hace falta 160). Corregilo con: ALTER DATABASE [' + base + '] SET COMPATIBILITY_LEVEL = 160;'}`);
      decir(b.duenio ? 'ok' : 'falla', b.duenio ? 'El usuario es db_owner de la base.' : 'El usuario no es db_owner de la base: no puede crear las tablas.');
      const tablas = (await pool.request().query("SELECT COUNT(*) AS n FROM sys.tables WHERE name <> 'schema_migracion'")).recordset[0].n;
      decir('ok', tablas ? `La base ya tiene ${tablas} tablas (se aplican solo las migraciones pendientes).` : 'La base está vacía: la primera instalación crea todo.');
    }
  } catch (e) { decir('falla', `Falló una consulta de diagnóstico: ${e.message}`); } finally { await pool.close(); }
  return base;
}

const nodeMayor = Number(process.versions.node.split('.')[0]);
decir(nodeMayor >= 22 ? 'ok' : 'falla', `Node.js ${process.versions.node}${nodeMayor >= 22 ? '' : ' (hace falta 22 o superior)'}.`);
const url = process.env.DATABASE_URL, urlTest = process.env.DATABASE_URL_TEST;
if (!url && !urlTest) decir('aviso', 'No hay DATABASE_URL ni DATABASE_URL_TEST definidas en esta sesión (ver README, secciones 2 y 3).');
const baseApp = url ? await revisar('Base de la aplicación (DATABASE_URL)', url) : null;
const basePruebas = urlTest ? await revisar('Base de pruebas (DATABASE_URL_TEST)', urlTest, { paraPruebas: true }) : null;
if (baseApp && basePruebas && url && urlTest) {
  const mismoServidor = /Server=([^;]+)/i.exec(url)?.[1] === /Server=([^;]+)/i.exec(urlTest)?.[1];
  if (mismoServidor && baseApp.toLowerCase() === basePruebas.toLowerCase()) decir('falla', `DATABASE_URL y DATABASE_URL_TEST apuntan a la misma base («${baseApp}»): las pruebas la borrarían.`);
}
console.log(fallas ? `\nHay ${fallas} problema(s) para resolver antes de seguir.` : '\nTodo listo para instalar y probar.');
process.exitCode = fallas ? 1 : 0;
