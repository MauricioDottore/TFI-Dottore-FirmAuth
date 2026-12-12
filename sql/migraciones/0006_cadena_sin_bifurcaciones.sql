-- La cadena de auditoría de un documento no puede bifurcarse: dos eventos no pueden apuntar al mismo evento previo.
-- Antes dependía de un bloqueo; ahora la base lo garantiza.
CREATE UNIQUE INDEX evento_cadena_previo_uq ON evento_cadena (documento_id, hash_previo) WHERE documento_id IS NOT NULL;
GO
