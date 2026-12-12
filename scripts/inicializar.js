// Instalación en SQL Server: aplica las migraciones, crea la organización con sus grupos y permisos, y el administrador.
// Uso: npm run inicializar. No carga datos de ejemplo: la base queda con la organización y el administrador.
// ADMIN_EMAIL (opcional) define el email real del administrador, donde llegan los enlaces de recuperación si hay SMTP configurado.
import { fileURLToPath } from 'node:url';
import { consulta, tx, cerrarPool } from '../app/db.js';
import { crearEnlace } from '../app/seguridad.js';
import { Configuracion } from '../src/infra/configuracion.js';
import { migrar } from './migrar.js';

const PERMISOS = [['DOC_CARGAR', 'Cargar documentos'], ['DOC_ENVIAR', 'Enviar a firma'], ['EVI_EMITIR', 'Emitir certificado'],
  ['REP_VER', 'Ver reportes'], ['AUD_VER', 'Ver auditoría'], ['SEG_USUARIOS', 'Gestionar usuarios'], ['SEG_GRUPOS', 'Gestionar grupos']];
const GRUPOS = [['OPERATIVO', 'Usuarios operativos', ['DOC_CARGAR', 'DOC_ENVIAR', 'EVI_EMITIR']],
  ['GERENCIA', 'Gerencia', ['REP_VER', 'AUD_VER']], ['ADMIN_SEG', 'Administradores de seguridad', ['SEG_USUARIOS', 'SEG_GRUPOS']]];

// Crea una organización con sus grupos base, el administrador y los permisos del catálogo.
export async function crearOrganizacion(c, { organizacion, cuit, admin, email }) {
  const org = (await c.query("INSERT INTO organizacion(razon_social, cuit, [plan]) VALUES ($1, $2, 'Profesional'); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;", [organizacion, cuit])).rows[0].id;
  for (const [codigo, descripcion] of PERMISOS)
    await c.query('INSERT INTO permiso(codigo, descripcion) SELECT CAST($1 AS VARCHAR(30)), CAST($2 AS NVARCHAR(120)) WHERE NOT EXISTS (SELECT 1 FROM permiso WHERE codigo = $1)', [codigo, descripcion]);
  for (const [codigo, descripcion, permisos] of GRUPOS) {
    const g = (await c.query('INSERT INTO grupo(codigo, descripcion, organizacion_id) VALUES ($1, $2, $3); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;', [codigo, descripcion, org])).rows[0].id;
    await c.query('INSERT INTO grupo_permiso(grupo_id, permiso_id) SELECT $1, id FROM permiso WHERE codigo IN (SELECT value FROM OPENJSON($2))', [g, permisos]);
  }
  await c.query("INSERT INTO grupo_grupo(grupo_padre_id, grupo_hijo_id) SELECT p.id, h.id FROM grupo p, grupo h WHERE p.organizacion_id = $1 AND h.organizacion_id = $1 AND p.codigo = 'GERENCIA' AND h.codigo = 'OPERATIVO'", [org]);
  const u = (await c.query('INSERT INTO usuario(organizacion_id, nombre_usuario, email) VALUES ($1, $2, $3); SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;', [org, admin, email])).rows[0];
  await c.query("INSERT INTO usuario_grupo(usuario_id, grupo_id) SELECT $1, id FROM grupo WHERE organizacion_id = $2 AND codigo IN ('ADMIN_SEG', 'GERENCIA')", [u.id, org]);
  return u;
}

export async function inicializar({ organizacion = 'Inmobiliaria de prueba', cuit = '30000000007', admin = 'admin', email = process.env.ADMIN_EMAIL ?? 'admin@firmauth.test' } = {}) {
  await migrar();                      // crea el esquema la primera vez y aplica los cambios pendientes después
  const token = await tx('instalacion', async (c) => {
    let u = (await c.query('SELECT id FROM usuario WHERE nombre_usuario = $1', [admin])).rows[0];
    if (!u) u = await crearOrganizacion(c, { organizacion, cuit, admin, email });
    return crearEnlace(c, u.id, 'alta', 72);
  });
  let ledger = null;
  try { ledger = (await consulta("SELECT ledger_type FROM sys.tables WHERE name = 'auditoria_cambio'"))[0]?.ledger_type === 2; } catch { /* edición sin ledger */ }
  return { enlace: `${Configuracion.obtener().valores.origen}/registrar.html?t=${token}`, token, ledger };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  inicializar()
    .then(({ enlace, ledger }) => {
      console.log('\nFirmAuth quedó instalado.');
      console.log(ledger ? 'Auditoría: tablas ledger de solo inserción (SQL Server 2022).' : 'Auditoría: triggers que bloquean modificaciones y borrados.');
      console.log('Abrí este enlace para registrar la passkey del administrador (usuario "admin"), válido por 72 horas:\n');
      console.log(`  ${enlace}\n`);
    })
    .catch((e) => { console.error('No se pudo inicializar:', e.message); process.exitCode = 1; })
    .finally(cerrarPool);
}
