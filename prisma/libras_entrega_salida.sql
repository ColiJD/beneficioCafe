-- Libras reales en la entrega de contrato de salida (detalleContratoSalida). Ejecutar una sola vez por base (primero en B&D).
-- Las entregas anteriores quedan en NULL: no se guardaron los sacos de cada entrega, así que el peso bruto no se puede reconstruir.
ALTER TABLE detalleContratoSalida
  ADD COLUMN pesoBrutoLb DECIMAL(15,2) NULL AFTER observaciones;
