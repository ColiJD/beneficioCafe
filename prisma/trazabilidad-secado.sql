-- Trazabilidad por lote, fase 3: el secado consume un lote y el café seco nace como lote derivado.
-- Ejecutar UNA vez en la base de cada cliente (primero en desarrollo). Los secados anteriores quedan sin lote y siguen funcionando.
ALTER TABLE secado ADD COLUMN loteID INT NULL, ADD COLUMN loteSalidaID INT NULL;
