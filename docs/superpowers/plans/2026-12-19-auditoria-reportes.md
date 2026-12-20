# Auditoría y Reportes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auditoría legible sin scroll lateral y exportable a .xlsx; Reportes con KPIs, gráficos útiles y exportación .xlsx.

**Architecture:** La lógica nueva vive en funciones puras (`src/auditoria/presentacion.js`, `src/servicios/tablero.js`) con pruebas unitarias; `app/rutasGestion.js` solo consulta SQL, llama a esas funciones y responde JSON o Excel (`app/excel.js`, con exceljs). Las pantallas siguen siendo HTML + módulos ES con SVG propio.

**Tech Stack:** Node ≥ 22 (ESM), Express 4, mssql / SQL Server 2022, `node:test`, exceljs (nueva).

**Spec:** `docs/superpowers/specs/2026-12-19-auditoria-reportes-design.md`

## Global Constraints

- No tocar otras pantallas (panel, nuevo, detalle, firmar, verificar, usuarios, grupos, cuenta, index, registrar) ni `public/comun.js`.
- No cambiar el esquema de tablas ni las vistas/funciones SQL existentes. Los endpoints existentes (`/api/reportes/tiempos`, `/api/reportes/resultados`, `/api/auditoria/documentos/:id`, `/api/auditoria/sesiones`) mantienen sus campos actuales (las pruebas IT-13/IT-14 los usan); solo se les agregan campos.
- Permisos: auditoría `AUD_VER`, reportes `REP_VER`. Siempre filtrar por `req.usuario.organizacionId`.
- Única dependencia nueva: `exceljs`. Gráficos con SVG propio.
- Textos de interfaz en castellano rioplatense, como el resto de la app. Meta de firma: **48 horas**.
- El proyecto no es un repositorio git: los pasos "Commit" se reemplazan por `npm run lint` + `npm test` en verde.

## Review Focus

- Organización sin datos en el período → KPIs muestran "—" (no `NaN`, no división por cero) y los gráficos muestran un texto vacío. (Task 2)
- Documento cuyos firmantes ya no existen en la tabla `firmante` (borrados) → "Sobre qué" usa nombre/orden del JSON del valor anterior, o "Firmante #id". (Task 1)
- Valores con `null`, booleanos o texto muy largo en la trazabilidad → celda con ellipsis y `title` con el valor completo; nada desborda la tabla. (Task 4)
- Exportar sin filtros / con fecha inválida → mismo 400 que el endpoint JSON (`fecha()` de `app/validacion.js`). (Task 3)
- Título de documento con caracteres especiales en el nombre del archivo Excel → nombre saneado (`[^\w.-]` → `_`). (Task 3)

---

### Task 1: Presentación de la trazabilidad (función pura)

**Files:**
- Create: `src/auditoria/presentacion.js`
- Test: `tests/presentacion.test.js`

**Interfaces:**
- Produces: `presentarTrazabilidad(filas, firmantes) -> FilaPresentada[]`
  - `filas`: salida actual de `fn_trazabilidad_documento` (`{fecha, usuario, tabla, registro, operacion, campo, valor_anterior, valor_nuevo}`).
  - `firmantes`: `[{id, nombre, email, orden}]` del documento.
  - `FilaPresentada` = la fila original + `{ sujeto: string, campoNombre: string, operacionNombre: 'Alta'|'Modificación'|'Baja', automatico: boolean }`.
- Produces: `ETIQUETAS_CAMPO` (objeto exportado) y `etiquetaCampo(campo) -> string` (devuelve la clave si no hay etiqueta).

Reglas:
- Excluir altas (`operacion === 'I'`) con `valor_nuevo === null` o campo en `['id','documento_id','creado_en']` (mismo filtro que hoy hace `public/js/auditoria.js`).
- `sujeto`: `'Documento'` para tabla documento; `'Firmante: <nombre> (orden N)'` para firmante, buscando por `registro` en `firmantes`; si no está, tomar `nombre`/`orden` de las filas del mismo registro; si tampoco, `'Firmante #<registro>'`.
- `automatico`: `tabla === 'firmante'` y `usuario` empieza con `'firmante:'` y es distinto de `'firmante:' + email` de ese firmante.
- Etiquetas: titulo→Título, tipo→Tipo, estado→Estado, hash_sha256→Huella SHA-256, ubicacion_archivo→Ubicación del archivo, orden_secuencial→Orden secuencial, creado_por→Creado por (id), organizacion_id→Organización (id), enviado_en→Enviado, completado_en→Completado, motivo_rechazo→Motivo de rechazo, nombre→Nombre, email→Email, orden→Orden de firma, vence_en→Vence, desafio→Desafío, nonce→Nonce, invitado_en→Invitado, token_invitacion_hash→Token de invitación (hash), token_copia_hash→Token de copia (hash).

- [ ] **Step 1: Write the failing tests** en `tests/presentacion.test.js`:
  - `UT-P1 filtra altas sin valor y campos internos`: entrada con alta `id`, alta `estado` con `valor_nuevo: null`, alta `titulo:'X'` → queda 1 fila, `campoNombre === 'Título'`, `operacionNombre === 'Alta'`.
  - `UT-P2 el firmante se nombra por nombre y orden`: firmantes `[{id:7,nombre:'Juan Pérez',email:'juan@mail.test',orden:1}]`, fila firmante registro 7 → `sujeto === 'Firmante: Juan Pérez (orden 1)'`.
  - `UT-P3 firmante borrado usa el JSON o el id`: sin firmantes, fila registro 9 sin nombre → `'Firmante #9'`.
  - `UT-P4 marca como automático el cambio hecho por otro firmante`: usuario `'firmante:juan@mail.test'` sobre firmante de carla → `automatico === true`; sobre el propio juan → `false`; usuario `'admin'` → `false`.
  - `UT-P5 campo desconocido conserva la clave`: `etiquetaCampo('xyz') === 'xyz'`.
- [ ] **Step 2:** `node --test tests/presentacion.test.js` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar `src/auditoria/presentacion.js`.
- [ ] **Step 4:** `node --test tests/presentacion.test.js` → PASS.
- [ ] **Step 5:** `npm run lint` sin errores.

### Task 2: Tablero de reportes (función pura)

**Files:**
- Create: `src/servicios/tablero.js`
- Test: `tests/tablero.test.js`

**Interfaces:**
- Produces: `PERIODOS = { '30': 30, '90': 90, '365': 365 }` y `periodoDesde(periodo: string, ahora: Date) -> Date` (lanza `Error` con `estado = 400` si el período no es una clave de `PERIODOS`; por defecto `'90'` si es `undefined`).
- Produces: `armarTablero({ documentos, firmas, desde, ahora }) -> Tablero`
  - `documentos`: `[{id, titulo, tipo, estado, usuario, enviado_en: Date|null, completado_en: Date|null, pendientes: number, proximo_vencimiento: Date|null}]`
  - `firmas`: `[{firmado_en: Date}]` (ya filtradas por organización y período)
  - `Tablero` = `{ kpis, firmasPorSemana, embudo, tiempoPorTipo, porUsuario, demorados }`:
    - `kpis`: `{ enviados, firmas, tasaExito: number|null, medianaHoras: number|null, dentro48: number|null, enFirma, porVencer }`
    - `firmasPorSemana`: `[{ semana: 'YYYY-MM-DD' (lunes, hora local del servidor), firmas }]`, todas las semanas desde `desde` hasta `ahora`, con 0 donde no hay.
    - `embudo`: `{ enviados, completados, enFirma, rechazados, bloqueados }` (documentos enviados en el período, según estado actual).
    - `tiempoPorTipo`: `[{ tipo, documentos, medianaHoras, promedioHoras, dentro48 }]` ordenado por `medianaHoras` desc.
    - `porUsuario`: `[{ usuario, total, completados, enFirma, rechazados, bloqueados, tasaExito: number|null }]` ordenado por `total` desc.
    - `demorados`: hasta 20 `[{ id, titulo, tipo, usuario, enviado_en, horas, pendientes, proximo_vencimiento }]`, ordenado por `horas` desc.

Definiciones (copiar tal cual):
- "Enviado en el período": `enviado_en >= desde`. "Completado en el período": `estado === 'Completo' && completado_en >= desde`.
- `tasaExito` = completados / (completados + rechazados + bloqueados) × 100, 1 decimal; `null` si el denominador es 0. Los "EnFirma" no cuentan.
- `medianaHoras`, `dentro48` (% ≤ 48 h, 1 decimal), `promedioHoras` sobre completados en el período; horas = `(completado_en − enviado_en)/3.6e6`, 1 decimal.
- `enFirma` = documentos con estado `EnFirma` hoy (sin importar período); `porVencer` = de esos, los que tienen `proximo_vencimiento` entre `ahora` y `ahora + 48 h`.
- `demorados` = `EnFirma` con `ahora − enviado_en > 48 h`.

- [ ] **Step 1: Write the failing tests** en `tests/tablero.test.js` con un `ahora` fijo (`2026-12-19T12:00:00-03:00`):
  - `UT-T1 sin datos no hay NaN`: `armarTablero({documentos:[],firmas:[],desde,ahora})` → `kpis.tasaExito === null`, `kpis.medianaHoras === null`, `kpis.enviados === 0`, `firmasPorSemana.every(s => s.firmas === 0)`.
  - `UT-T2 la tasa de éxito ignora los que están en firma`: 2 Completo, 1 Rechazado, 5 EnFirma → `kpis.tasaExito === 66.7`.
  - `UT-T3 mediana y dentro de 48 h`: completados en 10 h, 30 h, 100 h → `medianaHoras === 30`, `dentro48 === 66.7`.
  - `UT-T4 firmas por semana agrupa por lunes y rellena con ceros`: firmas el martes 2026-12-15 y el jueves 2026-12-17, `desde` 2026-12-01 → la semana `'2026-12-14'` tiene 2 y la `'2026-12-07'` tiene 0.
  - `UT-T5 demorados y por vencer`: EnFirma enviado hace 72 h con vencimiento en 24 h → aparece en `demorados` con `horas === 72` y `kpis.porVencer === 1`; EnFirma enviado hace 10 h → no está en `demorados`.
  - `UT-T6 período inválido`: `assert.throws(() => periodoDesde('7', ahora), (e) => e.estado === 400)`; `periodoDesde(undefined, ahora)` = 90 días antes.
- [ ] **Step 2:** `node --test tests/tablero.test.js` → FAIL.
- [ ] **Step 3:** Implementar `src/servicios/tablero.js`.
- [ ] **Step 4:** `node --test tests/tablero.test.js` → PASS.
- [ ] **Step 5:** `npm run lint` sin errores.

### Task 3: Exportación a Excel y endpoints nuevos

**Files:**
- Create: `app/excel.js`
- Modify: `app/rutasGestion.js`, `package.json` (+ `package-lock.json` por `npm install exceljs`), `docs/openapi.yaml`
- Test: `tests/excel.test.js`

**Interfaces:**
- Consumes: `presentarTrazabilidad` (Task 1), `armarTablero`, `periodoDesde` (Task 2).
- Produces: `libroExcel(hojas) -> Promise<Buffer>` con `hojas = [{ nombre: string, columnas: [{ titulo, clave, ancho?, formato? }], filas: object[] }]`; encabezado en negrita con fondo `#EFEAF7`, fila 1 congelada, autofiltro, celdas `Date` con formato `dd/mm/yyyy hh:mm`, `formato` opcional como `numFmt` (p. ej. `'0.0'`, `'0.0"%"'`).
- Produces: `enviarExcel(res, nombreArchivo, hojas)`: `content-type` `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `content-disposition: attachment; filename="<nombre saneado>.xlsx"`.
- Endpoints (todos con su permiso y organización):
  - `GET /api/auditoria/documentos/:id` → igual que hoy, pero `trazabilidad` pasa por `presentarTrazabilidad` (se conservan los campos actuales y se agregan los nuevos). Los firmantes: `SELECT id, nombre, email, orden FROM firmante WHERE documento_id = $1`.
  - `GET /api/auditoria/documentos/:id/excel` → hoja "Trazabilidad" (Fecha, Usuario, Automático Sí/No, Sobre qué, Operación, Campo, Valor anterior, Valor nuevo) + hoja "Eventos" (Fecha, Tipo, Hash). Archivo `auditoria_documento_<id>`.
  - `GET /api/auditoria/sesiones` → `TOP (500)` en vez de 100 y agrega `truncado: boolean` (pedir 501 filas y recortar).
  - `GET /api/auditoria/sesiones/excel?desde&hasta` → hojas "Resumen" y "Detalle" (sin tope). Archivo `auditoria_sesiones_<desde>_<hasta>` (fechas `YYYY-MM-DD`).
  - `GET /api/reportes/tablero?periodo=30|90|365` → `{ periodo, desde, ...armarTablero(...) }`.
  - `GET /api/reportes/tablero/excel?periodo=` → hojas "Indicadores" (Indicador, Valor), "Firmas por semana", "Embudo", "Tiempo por tipo", "Por usuario", "Demorados". Archivo `reportes_<periodo>d`.
- Consultas para el tablero (documentos de la organización):
  `documentos`: `SELECT d.id, d.titulo, d.tipo, d.estado, u.nombre_usuario AS usuario, d.enviado_en, d.completado_en, (SELECT COUNT(*) FROM firmante f WHERE f.documento_id = d.id AND f.estado = 'pendiente') AS pendientes, (SELECT MIN(f.vence_en) FROM firmante f WHERE f.documento_id = d.id AND f.estado = 'pendiente') AS proximo_vencimiento FROM documento d JOIN usuario u ON u.id = d.creado_por WHERE d.organizacion_id = $1 AND d.estado <> 'Borrador' AND (d.enviado_en >= $2 OR d.completado_en >= $2 OR d.estado = 'EnFirma')`
  `firmas`: `SELECT fi.firmado_en FROM firma fi JOIN firmante f ON f.id = fi.firmante_id JOIN documento d ON d.id = f.documento_id WHERE d.organizacion_id = $1 AND fi.firmado_en >= $2`

- [ ] **Step 1:** `npm install exceljs`.
- [ ] **Step 2: Write the failing tests** en `tests/excel.test.js`:
  - `UT-X1 arma un libro con una hoja por bloque`: `libroExcel([{nombre:'A',columnas:[{titulo:'Fecha',clave:'f'},{titulo:'N',clave:'n'}],filas:[{f:new Date('2026-12-01T10:00:00Z'),n:3}]},{nombre:'B',columnas:[{titulo:'X',clave:'x'}],filas:[]}])`, releer con `new ExcelJS.Workbook().xlsx.load(buf)` → hojas `['A','B']`, `A1 === 'Fecha'` en negrita, `B2 === 3`, `A2` es `Date`.
  - `UT-X2 nombre de archivo saneado`: `enviarExcel` con un `res` falso y nombre `'a/b c'` → `content-disposition` contiene `filename="a_b_c.xlsx"`.
- [ ] **Step 3:** `node --test tests/excel.test.js` → FAIL.
- [ ] **Step 4:** Implementar `app/excel.js` y los endpoints en `app/rutasGestion.js` (helper interno `datosTrazabilidad(id, organizacionId)` compartido entre JSON y Excel; errores de fecha/período siguen el manejo existente del router). Agregar los endpoints nuevos a `docs/openapi.yaml`.
- [ ] **Step 5:** `node --test tests/excel.test.js` → PASS; `npm run lint` y `npm test` en verde (las integraciones se omiten sin `DATABASE_URL_TEST`).

### Task 4: Pantalla de Auditoría

**Files:**
- Modify: `public/auditoria.html`, `public/js/auditoria.js`, `public/estilos.css` (solo clases nuevas: `.tabla-fija`, `.recorte`, `.barra-acciones`, `.etiqueta-auto`)

**Interfaces:**
- Consumes: `GET /api/auditoria/documentos/:id` (campos `sujeto`, `campoNombre`, `operacionNombre`, `automatico`), `GET /api/auditoria/sesiones` (`truncado`), los dos endpoints `/excel` de Task 3.

- [ ] **Step 1:** Trazabilidad en 5 columnas sin `.desplazable`: Fecha · Quién (usuario + `<span class="etiqueta-auto">automático</span>` si corresponde) · Sobre qué · Cambio (`<strong>campoNombre</strong>: anterior → nuevo`; en altas solo el valor nuevo) · Tipo. Tabla `.tabla-fija` (`table-layout: fixed`, anchos 14% / 18% / 18% / 38% / 12%). Valores en `.recorte` (una línea, `text-overflow: ellipsis`) con `title` = valor completo. Valores que matchean `/^\d{4}-\d{2}-\d{2}T/` se muestran con `fecha()` de `comun.js`; `true`/`false` → Sí/No.
- [ ] **Step 2:** Tablas de sesiones también `.tabla-fija` sin scroll lateral; si `truncado`, debajo del detalle: "Se muestran los últimos 500 eventos. Exportá a Excel para ver todos."
- [ ] **Step 3:** Botón "Exportar a Excel" junto a cada formulario (`.barra-acciones`): es un `<a class="boton" download>` cuyo `href` se actualiza con el documento elegido / el rango de fechas.
- [ ] **Step 4:** Verificar con la app levantada (`npm start`), como administrador: a 1280 px y a 1024 px no hay scroll horizontal; el documento 181 de las capturas muestra "Firmante: Carla … (orden 2)" con "automático" en los cambios hechos por juan; los dos botones bajan un .xlsx que abre en Excel.

### Task 5: Pantalla de Reportes

**Files:**
- Modify: `public/reportes.html`, `public/js/reportes.js`, `public/estilos.css` (solo clases nuevas: `.kpis`, `.kpi`, `.kpi-valor`, `.kpi-nota`, `.grilla-2`, `.periodos`)

**Interfaces:**
- Consumes: `GET /api/reportes/tablero?periodo=` y `/api/reportes/tablero/excel?periodo=` (Task 3).

- [ ] **Step 1:** Encabezado con selector de período (30 días / 90 días / 12 meses, por defecto 90, se refleja en `?periodo=` de la URL) y botón "Exportar a Excel".
- [ ] **Step 2:** Fila de 6 tarjetas KPI: Documentos enviados · Firmas realizadas · Tasa de éxito (nota: "sobre circuitos terminados") · Tiempo mediano hasta completar (h) · Completados en ≤ 48 h (%) · En firma ahora (nota: "N vencen en 48 h", en rojo si N > 0). `null` → "—".
- [ ] **Step 3:** Gráficos SVG (reutilizar el helper `svg()` y la paleta actual de `reportes.js`), cada uno con `<title>` en las marcas y texto "Sin datos en el período" si está vacío:
  - Firmas por semana: barras verticales, etiqueta de fecha cada N semanas para que no se encimen.
  - Embudo: barras horizontales Enviados / Completados / En firma / Rechazados / Bloqueados con cantidad y %.
  - Tiempo hasta completar por tipo: barras horizontales de la mediana, línea punteada de meta 48 h, barras sobre la meta en rojo, `n = documentos` al lado.
  - Resultado por usuario: barras apiladas como hoy (completados / en firma / rechazados / bloqueados) con la tasa corregida.
  - Embudo y tiempo por tipo lado a lado en `.grilla-2` (una columna por debajo de 900 px).
- [ ] **Step 4:** Tabla "Documentos demorados (más de 48 h en firma)": Documento (link a `detalle.html?id=`), Tipo, Usuario, Enviado, Horas, Firmantes pendientes, Próximo vencimiento. Vacía → "No hay documentos demorados."
- [ ] **Step 5:** Verificar con la app levantada: cambiar de período actualiza todo; los números cuadran con la tabla y con el Excel exportado; con la base demo la tasa de ana_demo es completados/(completados+rechazados+bloqueados).

### Task 6: Verificación final

- [ ] `npm run lint` y `npm test` en verde.
- [ ] Si hay `DATABASE_URL_TEST`, IT-13 e IT-14 siguen pasando.
- [ ] Revisar que no cambió ningún archivo fuera de: `src/auditoria/presentacion.js`, `src/servicios/tablero.js`, `app/excel.js`, `app/rutasGestion.js`, `public/auditoria.html`, `public/reportes.html`, `public/js/auditoria.js`, `public/js/reportes.js`, `public/estilos.css` (solo agregados), `package*.json`, `docs/openapi.yaml`, tests nuevos y `docs/superpowers/`.
