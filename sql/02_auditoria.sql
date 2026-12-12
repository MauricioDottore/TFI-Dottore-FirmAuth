-- Auditoría (T06) en SQL Server 2022: tablas ledger de solo inserción (append-only).
-- La base garantiza que los registros no se modifican ni se borran, y permite verificarlo
-- con sys.sp_verify_database_ledger.
CREATE TABLE auditoria_cambio (
  id                 BIGINT IDENTITY(1,1) CONSTRAINT pk_auditoria_cambio PRIMARY KEY,
  tabla              VARCHAR(40) NOT NULL,
  registro_id        INT NOT NULL,
  operacion          CHAR(1) NOT NULL CONSTRAINT ck_auditoria_operacion CHECK (operacion IN ('I','U','D')),
  usuario            NVARCHAR(128) NOT NULL,
  fecha              DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_auditoria_fecha DEFAULT SYSDATETIMEOFFSET(),
  valores_anteriores NVARCHAR(MAX) NULL,
  valores_nuevos     NVARCHAR(MAX) NULL
) WITH (LEDGER = ON (APPEND_ONLY = ON));
GO
CREATE TABLE auditoria_sesion (
  id             BIGINT IDENTITY(1,1) CONSTRAINT pk_auditoria_sesion PRIMARY KEY,
  nombre_usuario NVARCHAR(128) NOT NULL,
  tipo           VARCHAR(6) NOT NULL CONSTRAINT ck_sesion_tipo CHECK (tipo IN ('login','logout')),
  exito          BIT NOT NULL,
  ip             VARCHAR(45) NULL,
  fecha          DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_sesion_fecha DEFAULT SYSDATETIMEOFFSET()
) WITH (LEDGER = ON (APPEND_ONLY = ON));
GO
