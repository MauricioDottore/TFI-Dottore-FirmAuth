// Arma el servicio de firma del núcleo con las implementaciones de la aplicación (por pedido y por transacción).
import { ServicioFirma } from '../src/servicios/servicioFirma.js';
import { PublicadorEventos } from '../src/servicios/eventos.js';
import { RepositorioDocumentos } from './repositorios.js';
import { VerificadorApp } from './verificadorApp.js';
import { Notificador } from './correo.js';
import { CadenaAuditoriaBd } from './cadenaBd.js';
import { sha256hex } from './cripto.js';
import * as almacen from './almacen.js';

export function servicioFirma(c, actor, contexto = {}) {
  const cadena = new CadenaAuditoriaBd(c, actor);
  const eventos = new PublicadorEventos();
  eventos.suscribir(cadena);
  const verificador = new VerificadorApp();
  contexto.verificador = verificador;
  const repo = new RepositorioDocumentos(c, contexto);
  const notificador = new Notificador(c);
  const servicio = new ServicioFirma({
    repo, verificador, eventos, notificador, hash: sha256hex,
    almacen: { leer: (doc) => almacen.leer(doc.ubicacion) },
  });
  return { servicio, repo, cadena, eventos, notificador };
}
