-- Inventario y movimientos llevan QQ oro y también el peso bruto (libras).
-- Ejecutar a mano, solo en la base de desarrollo (B&D) mientras se prueba.

ALTER TABLE movimientoinventario
  ADD COLUMN pesoBrutoLb  DECIMAL(15,2) NULL,
  ADD COLUMN pesoEstimado TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE inventariocliente
  ADD COLUMN pesoBrutoLb DECIMAL(15,2) NOT NULL DEFAULT 0;

-- 1) Movimientos que vienen de un registro con libras: copian esas libras (y su marca de estimado)
UPDATE movimientoinventario m JOIN compra c ON c.compraId = m.referenciaID
SET m.pesoBrutoLb = c.compraPesoBrutoLb, m.pesoEstimado = c.compraPesoEstimado
WHERE (m.referenciaTipo LIKE 'Compra directa #%' OR m.referenciaTipo LIKE 'Venta directa #%') AND c.compraPesoBrutoLb IS NOT NULL;

UPDATE movimientoinventario m JOIN deposito d ON d.depositoID = m.referenciaID
SET m.pesoBrutoLb = d.depositoPesoBrutoLb, m.pesoEstimado = d.depositoPesoEstimado
WHERE m.referenciaTipo LIKE 'Deposito #%' AND d.depositoPesoBrutoLb IS NOT NULL;

UPDATE movimientoinventario m JOIN detallecontrato d ON d.detalleID = m.referenciaID
SET m.pesoBrutoLb = d.pesoBrutoLb, m.pesoEstimado = d.pesoEstimado
WHERE m.referenciaTipo LIKE 'EntregaContrato #%' AND d.pesoBrutoLb IS NOT NULL;

-- 2) El resto (secado, transferencias, inventario inicial, salidas, ajustes): libras estimadas desde el oro (conversión inversa)
UPDATE movimientoinventario m
JOIN inventariocliente i ON i.inventarioClienteID = m.inventarioClienteID
JOIN producto p ON p.productID = i.productoID
SET m.pesoBrutoLb = ROUND(m.cantidadQQ * p.factorOro / (1 - p.descuento) + m.cantidadSacos * p.tara, 2),
    m.pesoEstimado = 1
WHERE m.pesoBrutoLb IS NULL AND p.descuento < 1;

-- 3) Saldo en libras = entradas - salidas + ajustes (los movimientos anulados ya se compensaron)
UPDATE inventariocliente i
SET i.pesoBrutoLb = COALESCE((
  SELECT SUM(CASE m.tipoMovimiento WHEN 'Entrada' THEN m.pesoBrutoLb WHEN 'Salida' THEN -m.pesoBrutoLb WHEN 'Ajuste' THEN m.pesoBrutoLb ELSE 0 END)
  FROM movimientoinventario m WHERE m.inventarioClienteID = i.inventarioClienteID
), 0);
