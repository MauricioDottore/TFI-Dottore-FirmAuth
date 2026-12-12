-- Seguridad (T02-T03): permisos efectivos de un usuario, recorriendo grupos anidados (Composite).
CREATE FUNCTION fn_permisos_usuario(@usuario VARCHAR(40))
RETURNS TABLE AS RETURN
  WITH grupos_efectivos(grupo_id, origen) AS (
    SELECT ug.grupo_id, g.codigo
    FROM usuario u
    JOIN usuario_grupo ug ON ug.usuario_id = u.id
    JOIN grupo g ON g.id = ug.grupo_id
    WHERE u.nombre_usuario = @usuario AND u.activo = 1
    UNION ALL
    SELECT gg.grupo_hijo_id, ge.origen
    FROM grupos_efectivos ge
    JOIN grupo_grupo gg ON gg.grupo_padre_id = ge.grupo_id
  )
  SELECT DISTINCT p.codigo AS permiso, p.descripcion, g.codigo AS via_grupo
  FROM grupos_efectivos ge
  JOIN grupo g ON g.id = ge.grupo_id
  JOIN grupo_permiso gp ON gp.grupo_id = ge.grupo_id
  JOIN permiso p ON p.id = gp.permiso_id;
GO
