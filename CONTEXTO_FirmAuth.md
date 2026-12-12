# Contexto del proyecto FirmAuth

Este archivo resume el trabajo hecho hasta el 15/11/2026 para continuarlo en otra herramienta. No contiene contraseñas: las credenciales de la base van siempre en variables de entorno.

## Qué es

Trabajo Final de Ingeniería en Sistemas (UAI, sede Rosario) de Mauricio Dottore (legajo B00048060), profesora Silvia Poncio. FirmAuth es un SaaS B2B de **firma electrónica de documentos con passkeys y evidencia verificable**, para inmobiliarias y estudios contables. Es firma electrónica (art. 5, Ley 25.506): sin presunción de autoría, no sirve para escrituras ni actos de familia.

## Estado del código

- Node.js 22, Express 4, módulos ES. Fuente única de la lógica: variante **PostgreSQL 16**.
- La variante de **SQL Server 2022** (la que el autor usa) se **genera** con `npm run generar:sqlserver` desde ese código. No se edita a mano: se cambia el código de PostgreSQL y se regenera. El generador falla si una regla de traducción deja de aplicarse o si queda una construcción de PostgreSQL sin traducir.
- 78 pruebas (12 unidad, 7 ruta básica, 15 caja negra, 19 integración, 12 regresión RG, 12 seguridad SG, 1 API). En PostgreSQL pasan las 78. En SQL Server pasan las 35 que no usan base; **las 43 con base nunca se ejecutaron**: hay que correrlas en una instancia real.
- ESLint sin observaciones. `npm audit`: 0 vulnerabilidades. Cobertura: 95,0 % líneas, 81,6 % ramas.
- Los scripts T-SQL (esquema, migraciones 0006 y 0007, `scripts/sqlserver/`) se verificaron con un analizador, no ejecutándolos.

## Cambios del 23/11/2026 (hechos en la carpeta `FirmAuth_sistema_sqlserver`, fuera del generador)

- Interfaz rediseñada: `public/estilos.css` y `public/index.html` (las demás pantallas heredan el CSS; solo se revisaron en el navegador el ingreso y el listado de documentos).
- `sql/07_datos_demo.sql`: 8 documentos fijos y 3 usuarios en lugar de 180 al azar. No se ejecutó nunca.
- Estos cambios no están en el código fuente de PostgreSQL: si se regenera la variante, se pierden.
- Verificado en esa fecha: `npm install` (0 vulnerabilidades), ESLint limpio, 35 pruebas pasan y 43 omitidas. **No hay SQL Server en la PC de trabajo del autor ni permisos para instalarlo**, por eso las pruebas con base y el recorrido completo siguen sin ejecutarse. Procedimiento para otra máquina: `GUIA_LEVANTAR_OTRA_MAQUINA.md`.
- Las pruebas se harán en una instancia propia de SQL Server 2022 en otra máquina, no en la nube. El `ci.yml` es para la carpeta de PostgreSQL y no se usa.
- Se agregó `npm run diagnostico` (`scripts/diagnostico.js`): revisa conexión, versión 2022, compatibilidad 160, permisos y que la base de pruebas no sea la real, antes de instalar. Solo se probó contra un puerto cerrado (el camino de error); contra un SQL Server real no se ejecutó.
- Revisión estática previa a la prueba: se leyeron `app/db.js`, `scripts/migrar.js`, `scripts/inicializar.js`, todos los `sql/*.sql` y las migraciones, `app/repositorios.js`, `app/cadenaBd.js` y `app/rutasGestion.js`, sin encontrar errores de sintaxis ni de diseño. No reemplaza ejecutarlos.

## Estructura

- `public/` interfaz (scripts y estilos en archivos propios, sin nada en línea; tipografías propias).
- `app/` API: `rutas*.js`, `servidor.js`, `seguridad.js`, `sesiones.js`, `limites.js`, `seguridadHttp.js`, `errores.js`, `validacion.js`, `router.js`, `evidencia.js`, `cripto.js`, `repositorios.js`, `cadenaPg.js`, `db.js`, `log.js`.
- `src/` núcleo: dominio (State, Builder), servicios (Facade, Strategy, Observer), seguridad (Composite), infra (Singleton).
- `sql/` esquema base (no se modifica nunca) y `sql/migraciones/NNNN_*.sql` (los cambios nuevos van acá).
- `scripts/` migrar, inicializar, resguardo, restaurar, verificar, generar-clave-emisor, generar-sqlserver.
- `docs/openapi.yaml` (una prueba verifica que coincida con las rutas reales).
- Dockerfile, docker-compose.yml y `.github/workflows/ci.yml` (solo validados por sintaxis; nunca se ejecutaron).

## Decisiones que conviene respetar

- **Certificado de evidencia versión 2** (`firmauth-evidencia/2`): la passkey firma un desafío que ata el documento, su título y la identidad declarada del firmante (nombre y email) con un valor único. El verificador exige que la huella de la clave del emisor sea una conocida. La clave privada del emisor vive **fuera** del almacenamiento de documentos (`EMISOR_CLAVE_DIR` o `EMISOR_CLAVE_PEM`); en producción no se genera sola (`npm run emisor:generar`).
- Lo que el certificado prueba: el documento no cambió y una passkey con verificación de usuario firmó ese desafío. La identidad la declara la organización y la confirma el acceso al email. Las fechas las certifica FirmAuth. No dice «verificable sin depender del proveedor» para identidad ni fechas.
- Verificación de usuario (huella, rostro o PIN) obligatoria al registrar, ingresar y firmar.
- Cada operación sobre un documento bloquea su fila (dos firmas simultáneas se registran las dos). Un índice único impide bifurcar la cadena de auditoría.
- Grupos propios de cada organización; la organización no puede quedarse sin quien gestione usuarios y grupos.
- Dos clases de enlace: invitación (firma) y copia (solo lectura).
- Sesiones con vencimiento, renovación al ingresar, `SameSite=Strict`; bloqueo de 15 minutos tras 5 intentos fallidos; límite de pedidos por IP y por email; verificación de origen (CSRF); política de contenido estricta.
- Pruebas siempre en preproducción, con datos sintéticos. No usar datos reales ni de producción.

## Límites conocidos

- Sesiones y contadores de intentos en memoria del proceso: una sola instancia.
- Sin sellado de tiempo de un tercero (RFC 3161).
- Passkeys probadas solo con un autenticador de software, no en dispositivos reales.
- El email no sale en desarrollo: queda en `/buzon.html` (la tabla `buzon` actúa como bandeja de salida).

## Entregables del trabajo

- `FirmAuth_Trabajo_Final_Ingenieria` (v2.1, 80 págs.): formato de la Guía del Trabajo Final de Ingeniería (partes A a D).
- `FirmAuth_Anexo_I_Carpeta_tecnica` (v2.1, 114 págs.): proceso completo con ICONIX.
- `Informe_auditoria_codigo` (Anexo VII, 5 págs.): 20 hallazgos, corrección y prueba de cada uno.
- `Informe_viabilidad_legal` (Anexo II): sin cambios; puntos «a verificar» pendientes con un abogado matriculado.

## Pendientes

1. Correr las 43 pruebas con base en SQL Server (`npm test` con `DATABASE_URL_TEST`) y corregir lo que falle en el código de PostgreSQL, regenerando la variante.
2. Probar las passkeys en un celular real (requiere HTTPS, por ejemplo con un túnel).
3. Revisar la carátula (localización Roca, turno Noche), completar tres celdas de horas reales (tabla 11 de la Carpeta técnica) y la bibliografía (edición y año).
4. Verificar el nombre FirmAuth en el INPI (clases 9 y 42), dominios y repositorios.
5. Validar los requerimientos con clientes reales (las minutas 2 y 3 son simuladas).
6. Si se cambia el código, regenerar los documentos y diagramas (fuentes en `FirmAuth_fuentes_documentos.zip` y `FirmAuth_codigo_y_artefactos.zip`).

## Cómo correrlo (SQL Server, PowerShell, un comando por línea)

```powershell
$env:DATABASE_URL = "Server=localhost,1433;Database=firmauth;User Id=firmauth;Password=<TU_CLAVE>;Encrypt=true;TrustServerCertificate=true"
npm install
npm run inicializar:demo
npm start
```

Después se abre el enlace de `registrar.html?t=...` que muestra `inicializar:demo` para registrar la passkey del administrador (usuario `admin`). Siempre con `localhost`, nunca `127.0.0.1`.
