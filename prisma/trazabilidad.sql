-- Trazabilidad por lote, fase 1: catálogos (variedad, calidad, finca) y lotes. Ejecutar en la base de cada cliente.
-- No lo ejecuta la aplicación: correrlo a mano (primero en la base de desarrollo). Se puede repetir sin duplicar.
-- Requiere las tablas cosecha, producto, cliente, compradores e inventariocliente.
CREATE TABLE IF NOT EXISTS variedad (
  variedadID INT         NOT NULL AUTO_INCREMENT,
  nombre     VARCHAR(80) NOT NULL,
  activo     TINYINT(1)  NOT NULL DEFAULT 1,
  PRIMARY KEY (variedadID),
  UNIQUE KEY variedad_nombre (nombre)
);
CREATE TABLE IF NOT EXISTS calidad (
  calidadID INT         NOT NULL AUTO_INCREMENT,
  nombre    VARCHAR(80) NOT NULL,
  activo    TINYINT(1)  NOT NULL DEFAULT 1,
  PRIMARY KEY (calidadID),
  UNIQUE KEY calidad_nombre (nombre)
);
-- La finca puede ligarse al productor (cliente) o al comprador que la entrega; ambos son opcionales.
CREATE TABLE IF NOT EXISTS finca (
  fincaID      INT          NOT NULL AUTO_INCREMENT,
  nombre       VARCHAR(120) NOT NULL,
  clienteID    INT          NULL,
  compradorID  INT          NULL,
  municipio    VARCHAR(80)  NULL,
  departamento VARCHAR(80)  NULL,
  activo       TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (fincaID),
  KEY finca_cliente (clienteID),
  KEY finca_comprador (compradorID),
  CONSTRAINT finca_cliente_fk FOREIGN KEY (clienteID) REFERENCES cliente (clienteID),
  CONSTRAINT finca_comprador_fk FOREIGN KEY (compradorID) REFERENCES compradores (compradorId)
);
-- Un lote es la ficha de clasificación de café que ya está en el inventario. saldoQQ baja con secado y entregas.
-- variedad/calidad/finca/humedad se llenan al clasificar; el lote "saldo anterior" nace sin ellos.
CREATE TABLE IF NOT EXISTS lote (
  loteID         INT           NOT NULL AUTO_INCREMENT,
  codigo         VARCHAR(40)   NOT NULL,
  productoID     INT           NOT NULL,
  cosechaID      INT           NOT NULL,
  fecha          DATE          NOT NULL,
  cantidadQQ     DECIMAL(15,2) NOT NULL,
  cantidadSacos  DECIMAL(15,2) NOT NULL DEFAULT 0,
  saldoQQ        DECIMAL(15,2) NOT NULL,
  variedadID     INT           NULL,
  calidadID      INT           NULL,
  fincaID        INT           NULL,
  clienteID      INT           NULL,
  compradorID    INT           NULL,
  humedad        DECIMAL(5,2)  NULL,
  origen         VARCHAR(20)   NOT NULL,
  referenciaTipo VARCHAR(50)   NULL,
  referenciaID   INT           NULL,
  estado         VARCHAR(20)   NOT NULL DEFAULT 'Disponible',
  loteOrigenID   INT           NULL,
  observaciones  VARCHAR(200)  NULL,
  usuarioId      INT           NULL,
  creadoEn       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (loteID),
  UNIQUE KEY lote_codigo (codigo),
  KEY lote_producto (productoID),
  KEY lote_cosecha (cosechaID),
  KEY lote_referencia (referenciaTipo, referenciaID),
  CONSTRAINT lote_producto_fk FOREIGN KEY (productoID) REFERENCES producto (productID),
  CONSTRAINT lote_cosecha_fk FOREIGN KEY (cosechaID) REFERENCES cosecha (cosechaID),
  CONSTRAINT lote_variedad_fk FOREIGN KEY (variedadID) REFERENCES variedad (variedadID),
  CONSTRAINT lote_calidad_fk FOREIGN KEY (calidadID) REFERENCES calidad (calidadID),
  CONSTRAINT lote_finca_fk FOREIGN KEY (fincaID) REFERENCES finca (fincaID),
  CONSTRAINT lote_cliente_fk FOREIGN KEY (clienteID) REFERENCES cliente (clienteID),
  CONSTRAINT lote_comprador_fk FOREIGN KEY (compradorID) REFERENCES compradores (compradorId),
  CONSTRAINT lote_origen_fk FOREIGN KEY (loteOrigenID) REFERENCES lote (loteID)
);

-- Valores iniciales (se editan desde la pantalla de catálogos). Finca no lleva: cada cliente registra las suyas.
INSERT INTO variedad (nombre) SELECT v FROM (
  SELECT 'Catuaí' v UNION SELECT 'Caturra' UNION SELECT 'Bourbon' UNION SELECT 'Pacas' UNION SELECT 'Lempira'
  UNION SELECT 'IHCAFE 90' UNION SELECT 'Parainema' UNION SELECT 'Obatá' UNION SELECT 'Typica' UNION SELECT 'Geisha'
) t WHERE NOT EXISTS (SELECT 1 FROM variedad WHERE nombre = t.v);
INSERT INTO calidad (nombre) SELECT v FROM (
  SELECT 'SHG' v UNION SELECT 'HG' UNION SELECT 'Estándar' UNION SELECT 'Corriente' UNION SELECT 'Pergamino' UNION SELECT 'Especial'
) t WHERE NOT EXISTS (SELECT 1 FROM calidad WHERE nombre = t.v);

-- Saldo anterior (SA): un lote por producto con existencia, en la cosecha abierta, para no frenar la operación mientras se clasifica.
-- El código es consecutivo por cosecha (SA-2026-001...) y no depende del producto: el producto va en productoID.
-- referenciaID = último movimiento de inventario cubierto (corte): solo los ingresos posteriores se clasifican.
-- Se puede repetir: un producto que ya tiene su lote SA en esa cosecha no se duplica.
INSERT INTO lote (codigo, productoID, cosechaID, fecha, cantidadQQ, cantidadSacos, saldoQQ, origen, referenciaTipo, referenciaID, observaciones)
SELECT CONCAT('SA-', SUBSTRING_INDEX(c.nombre, ' ', 1), '-', LPAD(
         (SELECT COUNT(*) FROM lote x WHERE x.origen = 'SALDO_ANTERIOR' AND x.cosechaID = c.cosechaID)
         + (SELECT COUNT(*) FROM inventariocliente i2 WHERE i2.cantidadQQ > 0 AND i2.productoID <= i.productoID
              AND NOT EXISTS (SELECT 1 FROM lote y WHERE y.origen = 'SALDO_ANTERIOR' AND y.cosechaID = c.cosechaID AND y.productoID = i2.productoID)), 3, '0')),
       i.productoID, c.cosechaID, CURDATE(), i.cantidadQQ, i.cantidadSacos, i.cantidadQQ,
       'SALDO_ANTERIOR', 'MOVIMIENTO', (SELECT COALESCE(MAX(movimientoID), 0) FROM movimientoinventario), 'Existencia previa al sistema de lotes'
FROM inventariocliente i
JOIN cosecha c ON c.estado = 'Abierta'
WHERE i.cantidadQQ > 0
  AND NOT EXISTS (SELECT 1 FROM lote l WHERE l.origen = 'SALDO_ANTERIOR' AND l.cosechaID = c.cosechaID AND l.productoID = i.productoID);
