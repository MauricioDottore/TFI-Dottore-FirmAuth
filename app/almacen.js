// Almacenamiento de archivos (documentos y certificados). En producción es un almacenamiento de
// objetos cifrado; en desarrollo, una carpeta local.
import fs from 'node:fs/promises';
import path from 'node:path';

const RAIZ = process.env.ALMACEN_DIR ?? path.resolve('almacen');

export async function guardar(relativa, datos) {
  const destino = path.join(RAIZ, relativa);
  await fs.mkdir(path.dirname(destino), { recursive: true });
  await fs.writeFile(destino, datos);
  return `almacen://${relativa}`;
}
export async function leer(ubicacion) {
  return fs.readFile(path.join(RAIZ, ubicacion.replace('almacen://', '')));
}
export const raiz = () => RAIZ;
