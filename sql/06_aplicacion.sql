-- Tablas y columnas que usa la aplicación web.
ALTER TABLE documento ADD motivo_rechazo NVARCHAR(MAX) NULL;
ALTER TABLE firmante ADD nonce VARCHAR(64) NULL, invitado_en DATETIMEOFFSET(3) NULL,
  token_copia_hash CHAR(64) NULL;   -- enlace de solo lectura para descargar la copia firmada
ALTER TABLE credencial ADD transportes NVARCHAR(200) NULL;   -- lista JSON, por ejemplo ["internal","hybrid"]
GO
-- Enlaces de un solo uso: alta de usuario, reseteo y recuperación de la clave (passkey).
CREATE TABLE enlace (
  id         INT IDENTITY(1,1) CONSTRAINT pk_enlace PRIMARY KEY,
  usuario_id INT NOT NULL CONSTRAINT fk_enlace_usuario REFERENCES usuario(id),
  tipo       VARCHAR(12) NOT NULL CONSTRAINT ck_enlace_tipo CHECK (tipo IN ('alta','reseteo','recuperacion')),
  token_hash CHAR(64) NOT NULL CONSTRAINT uq_enlace_token UNIQUE,
  vence_en   DATETIMEOFFSET(3) NOT NULL,
  usado_en   DATETIMEOFFSET(3) NULL,
  creado_en  DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_enlace_creado DEFAULT SYSDATETIMEOFFSET()
);
GO
-- Buzón de correo simulado (entorno de desarrollo): reemplaza al envío real por SMTP.
CREATE TABLE buzon (
  id         INT IDENTITY(1,1) CONSTRAINT pk_buzon PRIMARY KEY,
  para       NVARCHAR(120) NOT NULL,
  asunto     NVARCHAR(200) NOT NULL,
  cuerpo     NVARCHAR(MAX) NOT NULL,
  enlace     NVARCHAR(400) NULL,
  enviado_en DATETIMEOFFSET(3) NOT NULL CONSTRAINT df_buzon_enviado DEFAULT SYSDATETIMEOFFSET()
);
GO
