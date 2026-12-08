-- Libras reales en el depósito. Ejecutar una sola vez por base (primero en desarrollo B&D).
ALTER TABLE deposito
  ADD COLUMN depositoPesoBrutoLb  DECIMAL(15,2) NULL AFTER depositoRetencionQQ,
  ADD COLUMN depositoPesoEstimado TINYINT(1) NOT NULL DEFAULT 0 AFTER depositoPesoBrutoLb;

-- Depósitos anteriores: peso bruto reconstruido desde el oro y marcado como estimado
-- (no se guardó si se aplicó el descuento primero).
UPDATE deposito d JOIN producto p ON p.productID = d.depositoTipoCafe
SET d.depositoPesoBrutoLb = ROUND(d.depositoCantidadQQ * p.factorOro / (1 - p.descuento) + d.depositoTotalSacos * p.tara, 2),
    d.depositoPesoEstimado = 1
WHERE d.depositoMovimiento = 'Deposito' AND d.depositoCantidadQQ IS NOT NULL AND p.descuento < 1;
