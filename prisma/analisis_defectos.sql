-- Trazabilidad, fase 2: análisis de defectos del lote (sección 2.4, SCAA / SCA). Un lote puede tener varios análisis.
-- No lo ejecuta la aplicación: correrlo a mano (primero en B&D). Se puede repetir sin duplicar.
-- Requiere la tabla lote. En beneficioCafe y chumecas solo con orden expresa.
CREATE TABLE IF NOT EXISTS analisis_defecto (
  analisisID      INT          NOT NULL AUTO_INCREMENT,
  loteID          INT          NOT NULL,
  fecha           DATE         NOT NULL,
  muestraG        SMALLINT     NOT NULL,            -- 100 | 150 | 300 (se valida en el servidor)
  responsable     VARCHAR(100) NOT NULL,
  totalPrimarios  INT          NOT NULL DEFAULT 0,
  totalSecundarios INT         NOT NULL DEFAULT 0,
  totalDefectos   INT          NOT NULL DEFAULT 0,
  observaciones   VARCHAR(200) NULL,
  estado          VARCHAR(20)  NOT NULL DEFAULT 'Activo',
  usuarioId       INT          NULL,
  creadoEn        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (analisisID),
  KEY analisis_defecto_lote (loteID, estado),
  CONSTRAINT analisis_defecto_lote_fk FOREIGN KEY (loteID) REFERENCES lote (loteID)
);
CREATE TABLE IF NOT EXISTS analisis_defecto_detalle (
  detalleID   INT         NOT NULL AUTO_INCREMENT,
  analisisID  INT         NOT NULL,
  defecto     VARCHAR(40) NOT NULL,                 -- clave de la lista fija (src/lib/defectos.js)
  grupo       CHAR(1)     NOT NULL,                 -- P primario | S secundario
  cantidad    INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (detalleID),
  UNIQUE KEY analisis_defecto_unico (analisisID, defecto),
  CONSTRAINT analisis_detalle_fk FOREIGN KEY (analisisID) REFERENCES analisis_defecto (analisisID)
);
