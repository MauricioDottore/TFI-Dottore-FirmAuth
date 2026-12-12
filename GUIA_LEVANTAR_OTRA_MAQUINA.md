# Levantar FirmAuth (SQL Server) en otra máquina

Requisitos: Node.js 22 o superior y una instancia de SQL Server 2022 que sea **solo tuya** (Express o Developer, o Docker). No uses una instancia con bases del trabajo.

## 1. SQL Server propio (elegí una)

**A. Docker** (PowerShell, una línea por comando):

```powershell
docker run -d --name firmauth-sql -e ACCEPT_EULA=Y -e "MSSQL_SA_PASSWORD=<CLAVE_FUERTE>" -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
```

**B. SQL Server Express / Developer:** instalar con autenticación mixta (modo SQL), habilitar TCP/IP en el puerto 1433 desde SQL Server Configuration Manager y reiniciar el servicio.

## 2. Crear la base y un login propio (en SSMS o sqlcmd, como sa)

```sql
CREATE DATABASE firmauth;
CREATE LOGIN firmauth WITH PASSWORD = '<CLAVE_FUERTE>', CHECK_POLICY = OFF;
USE firmauth;
CREATE USER firmauth FOR LOGIN firmauth;
ALTER ROLE db_owner ADD MEMBER firmauth;
-- Solo para las pruebas: necesitan crear y borrar su propia base.
USE master;
ALTER SERVER ROLE dbcreator ADD MEMBER firmauth;
```

## 3. Instalar y probar sin base

```powershell
cd FirmAuth_sistema_sqlserver
npm install
npm run lint
npm test
```

Antes de seguir con la base, definí `DATABASE_URL` y `DATABASE_URL_TEST` (pasos 4 y 5) y corré `npm run diagnostico`: confirma la conexión, la versión 2022, los permisos y que no vayas a borrar la base real. Si dice «Todo listo», los pasos siguientes deberían correr sin sorpresas.

Esperado: 35 pasan y 43 se omiten. Esto ya se verificó en esta máquina.

## 4. Pruebas con base (las 43 que nunca se ejecutaron)

`DATABASE_URL_TEST` apunta a una base descartable: **cada prueba la borra y la recrea**. Usá un nombre distinto del de la base real.

```powershell
$env:DATABASE_URL_TEST = "Server=localhost,1433;Database=firmauth_test;User Id=firmauth;Password=<CLAVE>;Encrypt=true;TrustServerCertificate=true"
npm test
```

Si falla alguna, el código fuente es la variante PostgreSQL: se corrige ahí y se regenera con `npm run generar:sqlserver`. Ese generador necesita la carpeta del proyecto PostgreSQL (`FirmAuth_codigo_y_artefactos.zip`).

## 5. Levantar la aplicación con datos nuevos

```powershell
$env:DATABASE_URL = "Server=localhost,1433;Database=firmauth;User Id=firmauth;Password=<CLAVE>;Encrypt=true;TrustServerCertificate=true"
npm run inicializar:demo
npm start
```

Abrí el enlace `registrar.html?t=...` que muestra `inicializar:demo` y registrá la passkey del usuario `admin`. Usá siempre `localhost`, nunca `127.0.0.1`. Los emails de desarrollo se leen en `/buzon.html`.
