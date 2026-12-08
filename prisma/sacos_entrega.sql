-- Las entregas de contrato guardan también los sacos (antes solo vivían en el movimiento de inventario).
-- Ejecutar a mano, solo en la base de desarrollo (B&D) mientras se prueba.

ALTER TABLE detallecontrato        ADD COLUMN totalSacos DECIMAL(15,2) NULL;
ALTER TABLE detalleContratoSalida  ADD COLUMN totalSacos DECIMAL(15,2) NULL;

-- Entregas de compra anteriores: los sacos están en su movimiento de inventario original
UPDATE detallecontrato d JOIN movimientoinventario m ON m.referenciaTipo = CONCAT('EntregaContrato #', d.detalleID) AND m.tipoMovimiento IN ('Entrada', 'Anulado')
SET d.totalSacos = m.cantidadSacos;
-- Entregas de salida anteriores: los sacos nunca se guardaron; quedan en NULL
