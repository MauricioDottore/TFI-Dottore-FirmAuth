-- FirmAuth: modelo de datos implementado (SQL Server 2022, T-SQL)
CREATE TABLE organizacion (
  id            INT IDENTITY(1,1) CONSTRAINT pk_organizacion PRIMARY KEY,
  razon_social  NVARCHAR(120) NOT NULL,
  cuit          CHAR(11) NOT NULL CONSTRAINT uq_organizacion_cuit UNIQUE,
  [plan]        VARCHAR(20) NOT NULL CONSTRAINT ck_organizacion_plan CHECK ([plan] IN ('Inicial','Profesional','Estudio')),
  estado        VARCHAR(10) NOT NULL CONSTRAINT df_organizacion_estado DEFAULT 'activa',
  creado_en     DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_organizacion_creado DEFAULT SYSDATETIMEOFFSET()
);
GO
CREATE TABLE usuario (
  id              INT IDENTITY(1,1) CONSTRAINT pk_usuario PRIMARY KEY,
  organizacion_id INT NOT NULL CONSTRAINT fk_usuario_organizacion REFERENCES organizacion(id),
  nombre_usuario  VARCHAR(40) NOT NULL CONSTRAINT uq_usuario_nombre UNIQUE,
  email           NVARCHAR(120) NOT NULL,
  activo          BIT NOT NULL CONSTRAINT df_usuario_activo DEFAULT 1,
  creado_en       DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_usuario_creado DEFAULT SYSDATETIMEOFFSET()
);
GO
CREATE TABLE grupo (
  id          INT IDENTITY(1,1) CONSTRAINT pk_grupo PRIMARY KEY,
  codigo      VARCHAR(30) NOT NULL CONSTRAINT uq_grupo_codigo UNIQUE,
  descripcion NVARCHAR(120) NOT NULL
);
GO
CREATE TABLE permiso (
  id          INT IDENTITY(1,1) CONSTRAINT pk_permiso PRIMARY KEY,
  codigo      VARCHAR(30) NOT NULL CONSTRAINT uq_permiso_codigo UNIQUE,
  descripcion NVARCHAR(120) NOT NULL
);
GO
CREATE TABLE grupo_permiso (
  grupo_id   INT NOT NULL CONSTRAINT fk_gp_grupo REFERENCES grupo(id) ON DELETE CASCADE,
  permiso_id INT NOT NULL CONSTRAINT fk_gp_permiso REFERENCES permiso(id),
  CONSTRAINT pk_grupo_permiso PRIMARY KEY (grupo_id, permiso_id)
);
GO
-- Composite: un grupo puede contener otros grupos
CREATE TABLE grupo_grupo (
  grupo_padre_id INT NOT NULL CONSTRAINT fk_gg_padre REFERENCES grupo(id) ON DELETE CASCADE,
  grupo_hijo_id  INT NOT NULL CONSTRAINT fk_gg_hijo REFERENCES grupo(id),
  CONSTRAINT pk_grupo_grupo PRIMARY KEY (grupo_padre_id, grupo_hijo_id),
  CONSTRAINT ck_grupo_grupo_distintos CHECK (grupo_padre_id <> grupo_hijo_id)
);
GO
CREATE TABLE usuario_grupo (
  usuario_id INT NOT NULL CONSTRAINT fk_ug_usuario REFERENCES usuario(id) ON DELETE CASCADE,
  grupo_id   INT NOT NULL CONSTRAINT fk_ug_grupo REFERENCES grupo(id),
  CONSTRAINT pk_usuario_grupo PRIMARY KEY (usuario_id, grupo_id)
);
GO
CREATE TABLE documento (
  id                INT IDENTITY(1,1) CONSTRAINT pk_documento PRIMARY KEY,
  organizacion_id   INT NOT NULL CONSTRAINT fk_documento_organizacion REFERENCES organizacion(id),
  titulo            NVARCHAR(160) NOT NULL,
  tipo              NVARCHAR(30) NOT NULL,
  hash_sha256       CHAR(64) NOT NULL,
  ubicacion_archivo NVARCHAR(255) NOT NULL,
  estado            VARCHAR(10) NOT NULL CONSTRAINT df_documento_estado DEFAULT 'Borrador'
                    CONSTRAINT ck_documento_estado CHECK (estado IN ('Borrador','EnFirma','Completo','Rechazado','Bloqueado')),
  orden_secuencial  BIT NOT NULL CONSTRAINT df_documento_orden DEFAULT 1,
  creado_por        INT NOT NULL CONSTRAINT fk_documento_usuario REFERENCES usuario(id),
  creado_en         DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_documento_creado DEFAULT SYSDATETIMEOFFSET(),
  enviado_en        DATETIMEOFFSET(3) NULL,
  completado_en     DATETIMEOFFSET(3) NULL
);
GO
CREATE TABLE firmante (
  id                    INT IDENTITY(1,1) CONSTRAINT pk_firmante PRIMARY KEY,
  documento_id          INT NOT NULL CONSTRAINT fk_firmante_documento REFERENCES documento(id) ON DELETE CASCADE,
  nombre                NVARCHAR(120) NOT NULL,
  email                 NVARCHAR(120) NOT NULL,
  orden                 SMALLINT NOT NULL CONSTRAINT ck_firmante_orden CHECK (orden BETWEEN 1 AND 10),
  estado                VARCHAR(10) NOT NULL CONSTRAINT df_firmante_estado DEFAULT 'pendiente'
                        CONSTRAINT ck_firmante_estado CHECK (estado IN ('pendiente','firmado','rechazado','vencido')),
  token_invitacion_hash CHAR(64) NULL,
  vence_en              DATETIMEOFFSET(3) NOT NULL,
  desafio               VARCHAR(100) NULL,
  CONSTRAINT uq_firmante_orden UNIQUE (documento_id, orden)
);
GO
CREATE TABLE credencial (
  id               VARCHAR(255) NOT NULL CONSTRAINT pk_credencial PRIMARY KEY,
  usuario_id       INT NULL CONSTRAINT fk_credencial_usuario REFERENCES usuario(id),
  firmante_id      INT NULL CONSTRAINT fk_credencial_firmante REFERENCES firmante(id),
  clave_publica    VARBINARY(MAX) NOT NULL,
  contador         BIGINT NOT NULL CONSTRAINT df_credencial_contador DEFAULT 0,
  tipo_dispositivo VARCHAR(20) NULL,
  respaldada       BIT NOT NULL CONSTRAINT df_credencial_respaldada DEFAULT 0,
  revocada         BIT NOT NULL CONSTRAINT df_credencial_revocada DEFAULT 0,
  creado_en        DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_credencial_creado DEFAULT SYSDATETIMEOFFSET(),
  -- pertenece a un usuario o a un firmante, nunca a los dos
  CONSTRAINT ck_credencial_duenio CHECK ((usuario_id IS NULL AND firmante_id IS NOT NULL) OR (usuario_id IS NOT NULL AND firmante_id IS NULL))
);
GO
CREATE TABLE firma (
  id                 INT IDENTITY(1,1) CONSTRAINT pk_firma PRIMARY KEY,
  firmante_id        INT NOT NULL CONSTRAINT fk_firma_firmante REFERENCES firmante(id)
                     CONSTRAINT uq_firma_firmante UNIQUE,   -- un firmante produce como máximo una firma
  credencial_id      VARCHAR(255) NOT NULL CONSTRAINT fk_firma_credencial REFERENCES credencial(id),
  hash_vinculo       CHAR(64) NOT NULL,
  firma              VARBINARY(MAX) NOT NULL,
  datos_autenticador VARBINARY(MAX) NOT NULL,
  datos_cliente      NVARCHAR(MAX) NOT NULL CONSTRAINT ck_firma_json CHECK (ISJSON(datos_cliente) = 1),
  firmado_en         DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_firma_firmado DEFAULT SYSDATETIMEOFFSET()
);
GO
CREATE TABLE dossier (
  id                INT IDENTITY(1,1) CONSTRAINT pk_dossier PRIMARY KEY,
  documento_id      INT NOT NULL CONSTRAINT fk_dossier_documento REFERENCES documento(id),
  hash_dossier      CHAR(64) NOT NULL,
  ubicacion_archivo NVARCHAR(255) NOT NULL,
  emitido_por       INT NOT NULL CONSTRAINT fk_dossier_usuario REFERENCES usuario(id),
  emitido_en        DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_dossier_emitido DEFAULT SYSDATETIMEOFFSET()
);
GO
-- Cadena de eventos por documento, con hash encadenado
CREATE TABLE evento_cadena (
  id           BIGINT IDENTITY(1,1) CONSTRAINT pk_evento_cadena PRIMARY KEY,
  documento_id INT NULL CONSTRAINT fk_evento_documento REFERENCES documento(id),
  tipo         VARCHAR(30) NOT NULL,
  detalle      NVARCHAR(MAX) NULL CONSTRAINT ck_evento_json CHECK (detalle IS NULL OR ISJSON(detalle) = 1),
  hash_previo  CHAR(64) NOT NULL,
  hash         CHAR(64) NOT NULL CONSTRAINT uq_evento_hash UNIQUE,
  fecha        DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_evento_fecha DEFAULT SYSDATETIMEOFFSET()
);
GO
CREATE INDEX ix_firmante_documento ON firmante(documento_id);
CREATE INDEX ix_documento_org_estado ON documento(organizacion_id, estado);
CREATE INDEX ix_evento_documento ON evento_cadena(documento_id, id);
GO
-- La cadena de eventos no se modifica ni se borra
CREATE TRIGGER trg_evento_cadena_inmutable ON evento_cadena INSTEAD OF UPDATE, DELETE AS
BEGIN
  THROW 50001, N'La cadena de eventos es de solo inserción', 1;
END;
GO
