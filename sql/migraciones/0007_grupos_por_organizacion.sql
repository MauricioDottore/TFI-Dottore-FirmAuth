-- Los grupos pasan a pertenecer a una organización: antes eran globales y cualquier administrador podía modificar
-- los de otra organización. Los permisos siguen siendo un catálogo común del sistema.
ALTER TABLE grupo DROP CONSTRAINT uq_grupo_codigo;
GO
ALTER TABLE grupo ADD organizacion_id INT NULL;
GO
DECLARE @base INT = (SELECT MIN(id) FROM organizacion);
IF @base IS NULL
  DELETE FROM grupo;                       -- sin organizaciones no puede haber grupos en uso
ELSE
BEGIN
  UPDATE grupo SET organizacion_id = @base;
  -- Cada organización adicional recibe su propia copia de los grupos, con sus permisos, su jerarquía y sus usuarios.
  DECLARE @o INT;
  DECLARE @mapa TABLE (viejo INT, nuevo INT);
  DECLARE orgs CURSOR LOCAL FAST_FORWARD FOR SELECT id FROM organizacion WHERE id <> @base ORDER BY id;
  OPEN orgs;
  FETCH NEXT FROM orgs INTO @o;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    DELETE FROM @mapa;
    MERGE grupo AS destino
      USING (SELECT id, codigo, descripcion FROM grupo WHERE organizacion_id = @base) AS origen ON 1 = 0
      WHEN NOT MATCHED THEN INSERT (codigo, descripcion, organizacion_id) VALUES (origen.codigo, origen.descripcion, @o)
      OUTPUT origen.id, inserted.id INTO @mapa (viejo, nuevo);
    INSERT INTO grupo_permiso (grupo_id, permiso_id)
      SELECT m.nuevo, gp.permiso_id FROM grupo_permiso gp JOIN @mapa m ON m.viejo = gp.grupo_id;
    INSERT INTO grupo_grupo (grupo_padre_id, grupo_hijo_id)
      SELECT mp.nuevo, mh.nuevo FROM grupo_grupo gg JOIN @mapa mp ON mp.viejo = gg.grupo_padre_id JOIN @mapa mh ON mh.viejo = gg.grupo_hijo_id;
    UPDATE ug SET ug.grupo_id = m.nuevo
      FROM usuario_grupo ug JOIN @mapa m ON m.viejo = ug.grupo_id JOIN usuario u ON u.id = ug.usuario_id
      WHERE u.organizacion_id = @o;
    FETCH NEXT FROM orgs INTO @o;
  END;
  CLOSE orgs;
  DEALLOCATE orgs;
END;
GO
ALTER TABLE grupo ALTER COLUMN organizacion_id INT NOT NULL;
GO
ALTER TABLE grupo ADD CONSTRAINT fk_grupo_organizacion FOREIGN KEY (organizacion_id) REFERENCES organizacion(id);
CREATE UNIQUE INDEX uq_grupo_organizacion_codigo ON grupo (organizacion_id, codigo);
GO
