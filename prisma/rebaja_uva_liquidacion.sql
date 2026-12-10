-- La liquidación de depósito guarda la rebaja del Café Uva (despulpado) en Lps; liqTotalLps ya viene con ella descontada.
-- Ejecutar una sola vez por base (primero en desarrollo B&D). Las liquidaciones anteriores quedan en 0: no tuvieron rebaja.
ALTER TABLE liqdeposito
  ADD COLUMN liqRebajaUva DECIMAL(15,2) NOT NULL DEFAULT 0 AFTER liqTotalLps;
