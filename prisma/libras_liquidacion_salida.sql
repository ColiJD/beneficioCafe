-- La liquidación de salida (cuando el café sale del inventario hacia el comprador) guarda peso bruto y sacos.
-- Ejecutar a mano, solo en la base de desarrollo (B&D) mientras se prueba.

ALTER TABLE liqsalida
  ADD COLUMN pesoBrutoLb  DECIMAL(15,2) NULL,
  ADD COLUMN totalSacos   DECIMAL(15,2) NULL,
  ADD COLUMN pesoEstimado TINYINT(1) NOT NULL DEFAULT 0;

-- Liquidaciones anteriores: libras tomadas de su movimiento de inventario (ya estimadas), marcadas como estimadas
UPDATE liqsalida l JOIN movimientoinventario m ON m.referenciaTipo = 'Liquidación Salida' AND m.referenciaID = l.liqSalidaID
SET l.pesoBrutoLb = m.pesoBrutoLb, l.pesoEstimado = 1;
