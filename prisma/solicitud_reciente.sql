-- Huellas de las últimas solicitudes de escritura: el servidor rechaza la misma solicitud
-- (mismo usuario, ruta y datos) enviada otra vez en menos de 10 segundos. Evita registros duplicados por doble clic.
-- Es seguro aplicarlo más de una vez. Sin esta tabla el sistema funciona igual, solo que sin esta protección.
CREATE TABLE IF NOT EXISTS solicitud_reciente (
  huella CHAR(64) NOT NULL,
  creada DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (huella),
  KEY solicitud_reciente_creada (creada)
);
