# Auditoría y Reportes — diseño (2026-12-19)

## Intención
Auditoría (solo administradores) legible sin scroll lateral, con datos correctos y exportable a Excel.
Reportes con KPIs y gráficos útiles para el negocio. No se tocan otras secciones.

## Auditoría
- Tabla de trazabilidad en 5 columnas: Fecha · Quién · Sobre qué · Cambio (Campo: anterior → nuevo) · Tipo (Alta/Modificación/Baja).
- "Sobre qué": "Documento" o "Firmante: <nombre> (orden N)" en vez del id interno.
- Todos los campos se muestran (es para administradores), con nombre en castellano; valores largos cortados con ellipsis y valor completo en tooltip.
- Fechas ISO dentro de los valores se muestran en hora local.
- Cambios de un firmante hechos por otro firmante se marcan "(automático)".
- Sesiones: aviso cuando el detalle llega al tope de filas.
- Botón "Exportar a Excel" (.xlsx, exceljs en el servidor) para trazabilidad y sesiones.

## Reportes
- Filtro de período: 30 días / 90 días / 12 meses.
- KPIs: documentos enviados, firmas realizadas, tasa de éxito (completados / circuitos terminados),
  tiempo mediano hasta completar, % completados en ≤ 48 h, en firma ahora (y por vencer en 48 h).
- Gráficos SVG propios: firmas por semana, embudo de resultados, tiempo hasta firmar por tipo (barras + meta 48 h),
  resultado por usuario con tasa corregida; tabla de documentos demorados (> 48 h en firma).
- Botón "Exportar a Excel" con una hoja por bloque.

## Enfoques considerados
- Excel: .xlsx con exceljs (elegido por el usuario) vs CSV.
- Gráficos: SVG propio (elegido, sin dependencias) vs librería de gráficos.

## Restricciones
- Sin cambios en otras pantallas ni en el esquema de tablas; cálculos de reportes en consultas nuevas, permisos REP_VER / AUD_VER existentes.
