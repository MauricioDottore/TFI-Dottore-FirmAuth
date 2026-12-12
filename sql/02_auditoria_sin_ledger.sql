-- Alternativa a 02_auditoria.sql si la edición no admite tablas ledger:
-- mismas tablas, con triggers que bloquean modificaciones y borrados.
CREATE TABLE auditoria_cambio (
  id                 BIGINT IDENTITY(1,1) CONSTRAINT pk_auditoria_cambio PRIMARY KEY,
  tabla              VARCHAR(40) NOT NULL,
  registro_id        INT NOT NULL,
  operacion          CHAR(1) NOT NULL CONSTRAINT ck_auditoria_operacion CHECK (operacion IN ('I','U','D')),
  usuario            NVARCHAR(128) NOT NULL,
  fecha              DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_auditoria_fecha DEFAULT SYSDATETIMEOFFSET(),
  valores_anteriores NVARCHAR(MAX) NULL,
  valores_nuevos     NVARCHAR(MAX) NULL
);
GO
CREATE TABLE auditoria_sesion (
  id             BIGINT IDENTITY(1,1) CONSTRAINT pk_auditoria_sesion PRIMARY KEY,
  nombre_usuario NVARCHAR(128) NOT NULL,
  tipo           VARCHAR(6) NOT NULL CONSTRAINT ck_sesion_tipo CHECK (tipo IN ('login','logout')),
  exito          BIT NOT NULL,
  ip             VARCHAR(45) NULL,
  fecha          DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_sesion_fecha DEFAULT SYSDATETIMEOFFSET()
);
GO
CREATE TRIGGER trg_auditoria_cambio_inmutable ON auditoria_cambio INSTEAD OF UPDATE, DELETE AS
BEGIN
  THROW 50002, N'La auditoría es de solo inserción', 1;
END;
GO
CREATE TRIGGER trg_auditoria_sesion_inmutable ON auditoria_sesion INSTEAD OF UPDATE, DELETE AS
BEGIN
  THROW 50002, N'La auditoría es de solo inserción', 1;
END;
GO
