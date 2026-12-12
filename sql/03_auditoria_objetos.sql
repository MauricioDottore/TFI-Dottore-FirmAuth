-- Triggers, procedimiento y funciones de la auditoría (comunes a las dos variantes de 02).
-- El usuario de la aplicación llega por SESSION_CONTEXT(N'firmauth.usuario').
CREATE TRIGGER trg_auditar_documento ON documento AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @usuario NVARCHAR(128) = COALESCE(CAST(SESSION_CONTEXT(N'firmauth.usuario') AS NVARCHAR(128)), SUSER_SNAME());
  INSERT INTO auditoria_cambio(tabla, registro_id, operacion, usuario, valores_anteriores, valores_nuevos)
  SELECT 'documento', COALESCE(i.id, d.id),
         CASE WHEN i.id IS NOT NULL AND d.id IS NOT NULL THEN 'U' WHEN i.id IS NOT NULL THEN 'I' ELSE 'D' END,
         @usuario,
         (SELECT x.* FROM deleted x WHERE x.id = d.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.* FROM inserted x WHERE x.id = i.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM inserted i FULL OUTER JOIN deleted d ON d.id = i.id;
END;
GO
CREATE TRIGGER trg_auditar_firmante ON firmante AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @usuario NVARCHAR(128) = COALESCE(CAST(SESSION_CONTEXT(N'firmauth.usuario') AS NVARCHAR(128)), SUSER_SNAME());
  INSERT INTO auditoria_cambio(tabla, registro_id, operacion, usuario, valores_anteriores, valores_nuevos)
  SELECT 'firmante', COALESCE(i.id, d.id),
         CASE WHEN i.id IS NOT NULL AND d.id IS NOT NULL THEN 'U' WHEN i.id IS NOT NULL THEN 'I' ELSE 'D' END,
         @usuario,
         (SELECT x.* FROM deleted x WHERE x.id = d.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.* FROM inserted x WHERE x.id = i.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM inserted i FULL OUTER JOIN deleted d ON d.id = i.id;
END;
GO
CREATE TRIGGER trg_auditar_usuario ON usuario AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @usuario NVARCHAR(128) = COALESCE(CAST(SESSION_CONTEXT(N'firmauth.usuario') AS NVARCHAR(128)), SUSER_SNAME());
  INSERT INTO auditoria_cambio(tabla, registro_id, operacion, usuario, valores_anteriores, valores_nuevos)
  SELECT 'usuario', COALESCE(i.id, d.id),
         CASE WHEN i.id IS NOT NULL AND d.id IS NOT NULL THEN 'U' WHEN i.id IS NOT NULL THEN 'I' ELSE 'D' END,
         @usuario,
         (SELECT x.* FROM deleted x WHERE x.id = d.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.* FROM inserted x WHERE x.id = i.id FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES)
  FROM inserted i FULL OUTER JOIN deleted d ON d.id = i.id;
END;
GO
-- Procedimiento almacenado: registra un inicio o cierre de sesión.
CREATE PROCEDURE sp_registrar_sesion @usuario NVARCHAR(128), @tipo VARCHAR(6), @exito BIT, @ip VARCHAR(45) AS
BEGIN
  SET NOCOUNT ON;
  INSERT INTO auditoria_sesion(nombre_usuario, tipo, exito, ip) VALUES (@usuario, @tipo, @exito, @ip);
END;
GO
-- Reporte de trazabilidad: historia campo por campo de un documento y sus firmantes.
CREATE FUNCTION fn_trazabilidad_documento(@documento_id INT)
RETURNS TABLE AS RETURN
  SELECT a.id AS orden, a.fecha, a.usuario, a.tabla, a.registro_id AS registro, a.operacion,
         k.[key] AS campo, va.valor AS valor_anterior, vn.valor AS valor_nuevo
  FROM auditoria_cambio a
  CROSS APPLY (SELECT [key] FROM OPENJSON(COALESCE(a.valores_nuevos, a.valores_anteriores))) k
  OUTER APPLY (SELECT [value] AS valor FROM OPENJSON(a.valores_anteriores) WHERE [key] = k.[key]) va
  OUTER APPLY (SELECT [value] AS valor FROM OPENJSON(a.valores_nuevos) WHERE [key] = k.[key]) vn
  WHERE ((a.tabla = 'documento' AND a.registro_id = @documento_id)
      OR (a.tabla = 'firmante' AND JSON_VALUE(COALESCE(a.valores_nuevos, a.valores_anteriores), '$.documento_id') = CAST(@documento_id AS NVARCHAR(20))))
    AND (a.operacion <> 'U' OR va.valor IS DISTINCT FROM vn.valor);
GO
-- Reporte de sesiones: actividad por usuario en un período.
CREATE FUNCTION fn_reporte_sesiones(@desde DATETIMEOFFSET(3), @hasta DATETIMEOFFSET(3))
RETURNS TABLE AS RETURN
  SELECT nombre_usuario AS usuario,
         SUM(CASE WHEN tipo = 'login' AND exito = 1 THEN 1 ELSE 0 END) AS logins_exitosos,
         SUM(CASE WHEN tipo = 'login' AND exito = 0 THEN 1 ELSE 0 END) AS logins_fallidos,
         SUM(CASE WHEN tipo = 'logout' THEN 1 ELSE 0 END) AS logouts,
         MAX(CASE WHEN tipo = 'login' AND exito = 1 THEN fecha END) AS ultimo_acceso
  FROM auditoria_sesion
  WHERE fecha BETWEEN @desde AND @hasta
  GROUP BY nombre_usuario;
GO
