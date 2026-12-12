// Patrón Composite (estructural): un grupo contiene permisos simples u otros grupos.
export class ComponentePermiso {
  constructor(codigo, descripcion) { Object.assign(this, { codigo, descripcion }); }
  tienePermiso() { throw new Error('Clase abstracta'); }
  permisos() { throw new Error('Clase abstracta'); }
}

export class PermisoSimple extends ComponentePermiso {
  tienePermiso(codigo) { return this.codigo === codigo; }
  permisos() { return [this.codigo]; }
}

export class Grupo extends ComponentePermiso {
  constructor(codigo, descripcion) { super(codigo, descripcion); this.hijos = []; }
  agregar(componente) {
    if (componente === this || (componente instanceof Grupo && componente.contiene(this)))
      throw new Error('Un grupo no puede contenerse a sí mismo');
    this.hijos.push(componente);
  }
  quitar(componente) { this.hijos = this.hijos.filter((h) => h !== componente); }
  contiene(componente) { return this.hijos.some((h) => h === componente || (h instanceof Grupo && h.contiene(componente))); }
  tienePermiso(codigo) { return this.hijos.some((h) => h.tienePermiso(codigo)); }
  permisos() { return [...new Set(this.hijos.flatMap((h) => h.permisos()))]; }
}

export class Usuario {
  constructor({ nombreUsuario, email }) {
    Object.assign(this, { nombreUsuario, email });
    this.grupos = [];
    this.activo = true;
    this.credenciales = [];
  }
  asignarGrupo(grupo) { if (!this.grupos.includes(grupo)) this.grupos.push(grupo); }
  quitarGrupo(grupo) { this.grupos = this.grupos.filter((g) => g !== grupo); }
  tienePermiso(codigo) { return this.activo && this.grupos.some((g) => g.tienePermiso(codigo)); }
}
