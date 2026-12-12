// La documentación de la API (docs/openapi.yaml) tiene que describir exactamente las rutas que existen.
// No necesita base de datos: solo arma la aplicación y recorre sus rutas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.NODE_ENV = 'test';
const { crearApp } = await import('../app/servidor.js');

function rutasDeLaAplicacion() {
  const rutas = new Set();
  const normalizar = (p) => p.replace(/\(.*?\)/g, '').replace(/:(\w+)/g, '{$1}');
  const recorrer = (pila, prefijo) => {
    for (const capa of pila) {
      if (capa.route) {
        for (const metodo of Object.keys(capa.route.methods)) rutas.add(`${metodo} ${normalizar(prefijo + capa.route.path)}`);
      } else if (capa.name === 'router' && capa.handle.stack) {
        const montaje = capa.regexp.source.includes('\\/api') ? '/api' : '';
        recorrer(capa.handle.stack, prefijo + montaje);
      }
    }
  };
  recorrer(crearApp()._router.stack, '');
  return rutas;
}

function rutasDocumentadas() {
  const rutas = new Set();
  let actual = null;
  for (const linea of fs.readFileSync('docs/openapi.yaml', 'utf8').split('\n')) {
    const p = /^ {2}(\/\S*):$/.exec(linea);
    if (p) { actual = p[1]; continue; }
    const m = /^ {4}(get|post|put|patch|delete):$/.exec(linea);
    if (m && actual) rutas.add(`${m[1]} ${actual}`);
  }
  return rutas;
}

test('API-01 la documentación OpenAPI describe exactamente las rutas de la aplicación', () => {
  const real = rutasDeLaAplicacion();
  const doc = rutasDocumentadas();
  // Las rutas de la aplicación que no son de la API pública del negocio (estáticos) no figuran como rutas de Express.
  const sinDocumentar = [...real].filter((r) => !doc.has(r));
  const sobrantes = [...doc].filter((r) => !real.has(r));
  assert.deepEqual(sinDocumentar, [], `rutas sin documentar: ${sinDocumentar.join(', ')}`);
  assert.deepEqual(sobrantes, [], `rutas documentadas que no existen: ${sobrantes.join(', ')}`);
  assert.ok(real.size >= 40, `se encontraron ${real.size} rutas`);
});
