-- Trazabilidad por lote, fase 4: qué lotes consumió cada venta directa o entrega de contrato de venta.
-- Ejecutar UNA vez en la base de cada cliente (primero en desarrollo). Requiere la tabla lote.
CREATE TABLE IF NOT EXISTS lotemovimiento (
  loteMovID      INT           NOT NULL AUTO_INCREMENT,
  loteID         INT           NOT NULL,
  referenciaTipo VARCHAR(20)   NOT NULL,
  referenciaID   INT           NOT NULL,
  cantidadQQ     DECIMAL(15,2) NOT NULL,
  revertido      TINYINT(1)    NOT NULL DEFAULT 0,
  creadoEn       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (loteMovID),
  KEY lotemov_referencia (referenciaTipo, referenciaID),
  KEY lotemov_lote (loteID),
  CONSTRAINT lotemov_lote_fk FOREIGN KEY (loteID) REFERENCES lote (loteID)
);
