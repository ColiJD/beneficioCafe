-- Libras reales en la entrega de contrato (detallecontrato). Ejecutar una sola vez por base (primero en desarrollo B&D).
ALTER TABLE detallecontrato
  ADD COLUMN pesoBrutoLb  DECIMAL(15,2) NULL AFTER observaciones,
  ADD COLUMN pesoEstimado TINYINT(1) NOT NULL DEFAULT 0 AFTER pesoBrutoLb;

-- Entregas anteriores: peso bruto reconstruido desde el oro y marcado como estimado
-- (no se guardó si se aplicó el descuento primero). Los sacos salen del movimiento de inventario de cada entrega.
UPDATE detallecontrato d
JOIN contrato c ON c.contratoID = d.contratoID
JOIN producto p ON p.productID = c.contratoTipoCafe
JOIN movimientoinventario m ON m.referenciaTipo = CONCAT('EntregaContrato #', d.detalleID)
SET d.pesoBrutoLb = ROUND(d.cantidadQQ * p.factorOro / (1 - p.descuento) + m.cantidadSacos * p.tara, 2),
    d.pesoEstimado = 1
WHERE d.tipoMovimiento = 'Entrada' AND p.descuento < 1;
