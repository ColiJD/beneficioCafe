-- Quintales oro con 6 decimales (antes 2). Mismo cambio que ya está aplicado en la base de desarrollo B&D.
-- Ejecutar a mano, UNA base a la vez, después de un respaldo (mysqldump) y verificando con SELECT DATABASE().
-- No toca precios ni totales en Lps. Ampliar la escala no cambia los datos existentes.

SELECT DATABASE() AS base_actual;  -- confirmar que es la base correcta antes de seguir

ALTER TABLE `cierrecontrato`        MODIFY `totalEntregadoQQ`   DECIMAL(15,6) NOT NULL;
ALTER TABLE `compra`                MODIFY `compraCantidadQQ`   DECIMAL(15,6) NULL;
ALTER TABLE `compra`                MODIFY `compraRetencio`     DECIMAL(15,6) NULL;
ALTER TABLE `contrato`              MODIFY `contratoCantidadQQ` DECIMAL(15,6) NULL;
ALTER TABLE `contrato`              MODIFY `contratoRetencionQQ` DECIMAL(15,6) NULL;
ALTER TABLE `deposito`              MODIFY `depositoCantidadQQ` DECIMAL(15,6) NULL;
ALTER TABLE `deposito`              MODIFY `depositoRetencionQQ` DECIMAL(15,6) NULL;
ALTER TABLE `detallecontrato`       MODIFY `cantidadQQ`         DECIMAL(15,6) NOT NULL;
ALTER TABLE `detalleliqdeposito`    MODIFY `cantidadQQ`         DECIMAL(15,6) NULL;
ALTER TABLE `inventariocliente`     MODIFY `cantidadQQ`         DECIMAL(15,6) NOT NULL DEFAULT 0.000000;
ALTER TABLE `liqdeposito`           MODIFY `liqCatidadQQ`       DECIMAL(15,6) NULL;
ALTER TABLE `movimientoinventario`  MODIFY `cantidadQQ`         DECIMAL(15,6) NOT NULL;
ALTER TABLE `detalleliqsalida`      MODIFY `cantidadQQ`         DECIMAL(15,6) NULL;
ALTER TABLE `liqsalida`             MODIFY `liqCantidadQQ`      DECIMAL(15,6) NULL;
ALTER TABLE `salida`                MODIFY `salidaCantidadQQ`   DECIMAL(15,6) NULL;
ALTER TABLE `contratoSalida`        MODIFY `contratoCantidadQQ` DECIMAL(15,6) NULL;
ALTER TABLE `contratoSalida`        MODIFY `contratoRetencionQQ` DECIMAL(15,6) NULL;
ALTER TABLE `detalleContratoSalida` MODIFY `cantidadQQ`         DECIMAL(15,6) NOT NULL;
ALTER TABLE `secado`                MODIFY `cantidadEntradaQQ`  DECIMAL(15,6) NOT NULL;
ALTER TABLE `secado`                MODIFY `cantidadSalidaQQ`   DECIMAL(15,6) NULL;
ALTER TABLE `cosecha_inventario`    MODIFY `cantidadQQ`         DECIMAL(15,6) NOT NULL;
ALTER TABLE `servicio_secado`       MODIFY `oroEntrada`         DECIMAL(15,6) NOT NULL;
ALTER TABLE `servicio_secado`       MODIFY `oroSalida`          DECIMAL(15,6) NULL;
ALTER TABLE `servicio_secado`       MODIFY `qqVendidos`         DECIMAL(15,6) NULL;

-- Verificación: debe devolver 0 filas.
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND ((TABLE_NAME, COLUMN_NAME) IN (
        ('cierrecontrato','totalEntregadoQQ'),('compra','compraCantidadQQ'),('compra','compraRetencio'),
        ('contrato','contratoCantidadQQ'),('contrato','contratoRetencionQQ'),('deposito','depositoCantidadQQ'),
        ('deposito','depositoRetencionQQ'),('detallecontrato','cantidadQQ'),('detalleliqdeposito','cantidadQQ'),
        ('inventariocliente','cantidadQQ'),('liqdeposito','liqCatidadQQ'),('movimientoinventario','cantidadQQ'),
        ('detalleliqsalida','cantidadQQ'),('liqsalida','liqCantidadQQ'),('salida','salidaCantidadQQ'),
        ('contratoSalida','contratoCantidadQQ'),('contratoSalida','contratoRetencionQQ'),
        ('detalleContratoSalida','cantidadQQ'),('secado','cantidadEntradaQQ'),('secado','cantidadSalidaQQ'),
        ('cosecha_inventario','cantidadQQ'),('servicio_secado','oroEntrada'),('servicio_secado','oroSalida'),
        ('servicio_secado','qqVendidos')))
  AND COLUMN_TYPE <> 'decimal(15,6)';
