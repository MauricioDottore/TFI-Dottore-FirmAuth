# FirmAuth — variante para SQL Server 2022

Esta carpeta nace del proyecto de PostgreSQL con `npm run generar:sqlserver` (ese generador y el código fuente de PostgreSQL **no están en esta carpeta**). La lógica es la misma; cambian la conexión (`app/db.js`, paquete `mssql`), las migraciones (`sql/`, `scripts/migrar.js`), la instalación y el resguardo (`BACKUP DATABASE`).

> **Cambios hechos directamente en esta carpeta (23/11/2026).** Si se vuelve a generar la variante desde PostgreSQL, hay que repetirlos o se pierden:
> - `public/estilos.css` y `public/index.html`: rediseño de la interfaz (barra oscura, ingreso dividido con el sello, tablas y botones).
> - Se eliminaron los datos de demostración (`sql/07_datos_demo.sql` y `npm run inicializar:demo`): la base arranca solo con la organización y el administrador.
> - `app/correo.js`: envío de email real por SMTP (nodemailer), obligatorio: el servidor no arranca sin `SMTP_*`. Ya no hay buzón simulado (se quitó `/buzon.html`); solo las pruebas automáticas (`NODE_ENV=test`) guardan los emails en una tabla. Ver «Email real».
> - `app/rutasSeguridad.js`: el servidor registra en su consola el motivo exacto por el que falla un inicio de sesión.
> - `README.md` y los archivos `GUIA_*` y `CONTEXTO_*` de la carpeta superior.
>
> **Estado:** las 40 pruebas que no usan la base (35 anteriores y 5 de correo SMTP) y ESLint pasan. Las 43 pruebas con base (`npm test` con `DATABASE_URL_TEST`) **nunca se ejecutaron**: hay que correrlas por primera vez en una instancia real de SQL Server. Tampoco se probó el envío por SMTP contra un servidor real. Las pruebas se hacen en una instancia propia de SQL Server 2022 (ver sección 1), no en la nube. El archivo `.github/workflows/ci.yml` está escrito para la carpeta del proyecto PostgreSQL y no se usa en esta carpeta.
>
> **Antes de instalar, corré `npm run diagnostico`** (con `DATABASE_URL` y `DATABASE_URL_TEST` definidas, secciones 2 y 3). Revisa Node, la conexión, que el servidor sea SQL Server 2022, el nivel de compatibilidad 160, los permisos y que la base de pruebas no sea la real, y dice qué corregir. No modifica nada.

## 1. Preparar SQL Server (una sola vez)

1. En SSMS: clic derecho sobre el servidor, **Propiedades**, **Seguridad**, marcar **Modo de autenticación de SQL Server y Windows**. Reiniciar el servicio.
2. En **SQL Server Configuration Manager**: **Protocolos de SQL Server**, habilitar **TCP/IP**. Para una instancia con nombre (por ejemplo SQLEXPRESS), fijar el puerto 1433 en **IPAll** (borrar «Puertos dinámicos TCP» y escribir 1433 en «Puerto TCP») o iniciar el servicio **SQL Server Browser**. Reiniciar el servicio.
3. Verificar: `Test-NetConnection localhost -Port 1433` debe decir `TcpTestSucceeded : True`.
4. Crear el usuario y la base (con su propia contraseña, sin punto y coma):

```sql
CREATE LOGIN firmauth WITH PASSWORD = 'UnaClaveSegura.2026';
ALTER SERVER ROLE dbcreator ADD MEMBER firmauth;
CREATE DATABASE firmauth;
GO
USE firmauth;
CREATE USER firmauth FOR LOGIN firmauth;
ALTER ROLE db_owner ADD MEMBER firmauth;
```

## 2. Instalar y arrancar

```powershell
npm install
$env:DATABASE_URL = "Server=localhost,1433;Database=firmauth;User Id=firmauth;Password=UnaClaveSegura.2026;Encrypt=true;TrustServerCertificate=true"
npm run inicializar        # aplica las migraciones y muestra el enlace del administrador
npm start                  # http://localhost:4000
```

Después abrí el enlace `registrar.html?t=...` que se muestra al final y registrá la passkey del usuario `admin`. Usá siempre `localhost`, nunca `127.0.0.1`. La base queda sin documentos ni datos de ejemplo.

Para que el administrador tenga un email real (donde llega la recuperación de acceso), definí antes `$env:ADMIN_EMAIL = "tu@correo.com"` y corré `npm run inicializar`. Si el usuario `admin` ya existe, el email no se cambia.

## Email real (SMTP)

FirmAuth envía los emails por SMTP a casillas reales y **no arranca sin esta configuración**: no existe un buzón simulado. Definí estas variables **antes de `npm start`**, en la misma ventana de PowerShell:

```powershell
$env:SMTP_HOST = "smtp.gmail.com"
$env:SMTP_PORT = "587"
$env:SMTP_USUARIO = "tu.cuenta@gmail.com"
$env:SMTP_CLAVE = "<CLAVE_DE_APLICACION>"
$env:SMTP_DESDE = "FirmAuth <tu.cuenta@gmail.com>"
```

- Usá una cuenta **personal**, nunca la del trabajo. En Gmail hace falta la verificación en dos pasos y una «contraseña de aplicación» (no la clave normal de la cuenta).
- El puerto 465 usa conexión segura directa (`SMTP_SEGURO=true`); el 587 usa STARTTLS. Si el servidor tarda más de 10 segundos en responder, el envío falla.
- Antes de usar el sistema, comprobá la configuración: `npm run probar:correo -- tu@correo.com` verifica la conexión y las credenciales y envía un mensaje real de prueba. Al arrancar, `npm start` también verifica la conexión SMTP y se detiene con un mensaje si falla.
- Los emails no se guardan en ninguna tabla (los enlaces llevan un token de un solo uso). Si el envío falla, la operación (por ejemplo, enviar un documento a firma) devuelve el error «No se pudo enviar el email» y el motivo exacto queda en la consola del servidor.
- Los enlaces de los emails usan `ORIGEN` (por defecto `http://localhost:4000`): solo funcionan abriéndolos en la misma máquina. Para firmar desde otro dispositivo hace falta HTTPS con un dominio propio y definir `ORIGEN` y `RP_ID`.

Con una instancia con nombre y el servicio Browser activo: `Server=localhost\SQLEXPRESS;...`. Usá una instancia de desarrollo, nunca la de producción de otro sistema: FirmAuth crea y usa su propia base.

## 3. Pruebas

```powershell
$env:DATABASE_URL_TEST = "Server=localhost,1433;Database=firmauth_test;User Id=firmauth;Password=UnaClaveSegura.2026;Encrypt=true;TrustServerCertificate=true"
npm test
```

La base `firmauth_test` se borra y se crea sola en cada corrida: no uses el nombre de la base real. El resultado esperado es `# pass 83` y `# fail 0`.

## Auditoría y resguardo

Las tablas de auditoría usan **tablas ledger** de solo inserción (SQL Server 2022). Si la instancia no las admite, el instalador usa triggers que bloquean modificaciones y borrados, y lo informa. `npm run resguardo` hace `BACKUP DATABASE … WITH CHECKSUM` (con `-- --diferencial` para uno diferencial) y `npm run restaurar -- <carpeta>` lo restaura y verifica las cadenas de auditoría. SQL Server Express no admite compresión en el respaldo.

## Si algo falla

| Mensaje | Causa probable |
|---|---|
| `Login failed for user 'firmauth'` | Falta la autenticación mixta o la contraseña no coincide |
| `Failed to connect … ECONNREFUSED` | TCP/IP deshabilitado o puerto distinto de 1433 |
| `CREATE DATABASE permission denied` | Falta el rol `dbcreator` |
| `Incorrect syntax near 'DISTINCT'` o error al crear tablas ledger | La instancia no es SQL Server 2022 (versión 16) o la base tiene nivel de compatibilidad menor a 160 |
| Error en una migración | Pasá el texto completo: el sistema revierte la migración y no deja la base a medias |
