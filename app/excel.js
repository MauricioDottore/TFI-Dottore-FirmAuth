// Arma libros de Excel (.xlsx) a partir de tablas simples: una hoja por bloque.
import ExcelJS from 'exceljs';

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Excel no guarda zona horaria y exceljs escribe las fechas en UTC: se corren a la hora local del servidor
// para que la planilla muestre la misma hora que la pantalla.
const horaLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000);

// Valor auditado (texto de OPENJSON) → celda legible: Sí/No, números como números, fechas ISO como fechas.
const ES_FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ES_NUMERO = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;
export function valorCelda(v) {
  if (v === null || v === undefined) return '';
  if (v === 'true' || v === true) return 'Sí';
  if (v === 'false' || v === false) return 'No';
  if (typeof v === 'string' && ES_NUMERO.test(v)) return Number(v);
  if (typeof v === 'string' && ES_FECHA_ISO.test(v) && !Number.isNaN(Date.parse(v))) return new Date(v);
  return v;
}

export async function libroExcel(hojas) {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'FirmAuth';
  for (const { nombre, columnas, filas } of hojas) {
    const hoja = libro.addWorksheet(nombre.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    hoja.columns = columnas.map((c) => ({ header: c.titulo, key: c.clave, width: c.ancho ?? Math.max(12, c.titulo.length + 4) }));
    for (const f of filas) hoja.addRow(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v instanceof Date ? horaLocal(v) : v])));
    const encabezado = hoja.getRow(1);
    encabezado.font = { bold: true };
    encabezado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEAF7' } };
    columnas.forEach((c, i) => {
      const col = hoja.getColumn(i + 1);
      col.eachCell({ includeEmpty: false }, (celda, n) => {
        if (n === 1) return;
        if (celda.value instanceof Date) celda.numFmt = 'dd/mm/yyyy hh:mm';
        else if (c.formato) celda.numFmt = c.formato;
      });
    });
    if (columnas.length) hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

export async function enviarExcel(res, nombreArchivo, hojas) {
  const buf = await libroExcel(hojas);
  const nombre = String(nombreArchivo).replace(/[^\w.-]/g, '_');
  res.setHeader('Content-Type', TIPO_XLSX);
  res.setHeader('Content-Disposition', `attachment; filename="${nombre}.xlsx"`);
  res.send(buf);
}
