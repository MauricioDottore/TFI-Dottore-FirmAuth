-- Reportes de gestión (A02)
-- R1: tiempo promedio desde el envío hasta la última firma, por tipo de documento y mes.
CREATE VIEW v_tiempo_hasta_firma AS
SELECT organizacion_id, tipo, CONVERT(CHAR(7), enviado_en, 126) AS mes, COUNT(*) AS documentos,
       ROUND(AVG(CAST(DATEDIFF_BIG(SECOND, enviado_en, completado_en) AS FLOAT) / 3600.0), 1) AS horas_promedio
FROM documento
WHERE estado = 'Completo' AND enviado_en IS NOT NULL
GROUP BY organizacion_id, tipo, CONVERT(CHAR(7), enviado_en, 126);
GO
-- R2: resultado de los circuitos por usuario operativo y tasa de éxito.
CREATE VIEW v_resultado_por_usuario AS
SELECT d.organizacion_id, u.nombre_usuario AS usuario, COUNT(*) AS total,
       SUM(CASE WHEN d.estado = 'Completo'  THEN 1 ELSE 0 END) AS completados,
       SUM(CASE WHEN d.estado = 'Rechazado' THEN 1 ELSE 0 END) AS rechazados,
       SUM(CASE WHEN d.estado = 'Bloqueado' THEN 1 ELSE 0 END) AS bloqueados,
       SUM(CASE WHEN d.estado = 'EnFirma'   THEN 1 ELSE 0 END) AS en_firma,
       ROUND(100.0 * SUM(CASE WHEN d.estado = 'Completo' THEN 1 ELSE 0 END) / COUNT(*), 1) AS tasa_exito
FROM documento d JOIN usuario u ON u.id = d.creado_por
WHERE d.estado <> 'Borrador'
GROUP BY d.organizacion_id, u.nombre_usuario;
GO
