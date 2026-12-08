-- Libras reales en la compra. Ejecutar una sola vez en la base de cada cliente (primero en desarrollo B&D).
ALTER TABLE compra
  ADD COLUMN compraPesoBrutoLb  DECIMAL(15,2) NULL AFTER compraFlete,
  ADD COLUMN compraPesoEstimado TINYINT(1) NOT NULL DEFAULT 0 AFTER compraPesoBrutoLb;

-- Compras anteriores: se reconstruye el peso bruto desde el oro (la inversa de calcularCafeDesdeProducto)
-- y se marca como estimado, porque no se guardó el descuento primero ni el % de daño de cada compra.
UPDATE compra c JOIN producto p ON p.productID = c.compraTipoCafe
SET c.compraPesoBrutoLb = ROUND(c.compraCantidadQQ * p.factorOro / (1 - p.descuento) + c.compraTotalSacos * p.tara, 2),
    c.compraPesoEstimado = 1
WHERE c.compraMovimiento IN ('Entrada', 'Salida') AND c.compraEn IN ('Compra Directa', 'Venta Directa')
  AND c.compraCantidadQQ IS NOT NULL AND p.descuento < 1;
