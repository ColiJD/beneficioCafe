-- Cobro por caja chica (Entrada) y abono a deuda del comprador en venta directa, liquidación de salida y entrega de contrato de salida.
-- liqsalida.liqTotalLps: valor de la liquidación (cantidad liquidada por el precio de cada salida, FIFO).
-- liqsalida.liqPendiente y detalleContratoSalida.pendiente: lo que falta cobrarle al comprador (las ventas usan compra.compraPendiente).
-- movimientos_*_compradores: compraId (venta), liqSalidaID, detalleSalidaID enlazan el abono con la operación que lo hizo.
-- Los movimientos de caja de liquidación/entrega usan caja_chica.referenciaTipo = LIQSALIDA | ENTREGASALIDA; los de venta usan compraId.
-- Requiere antes caja_chica_compras.sql y caja_pagos_cliente.sql. Aplicar solo en B&D (desarrollo) y revisar antes en producción.
ALTER TABLE `liqsalida` ADD COLUMN `liqTotalLps` DECIMAL(15,2) NOT NULL DEFAULT 0.00, ADD COLUMN `liqPendiente` DECIMAL(15,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `detalleContratoSalida` ADD COLUMN `pendiente` DECIMAL(15,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `movimientos_prestamo_compradores` ADD COLUMN `compraId` INT NULL, ADD COLUMN `liqSalidaID` INT NULL, ADD COLUMN `detalleSalidaID` INT NULL;
ALTER TABLE `movimientos_prestamo_compradores` ADD INDEX `fk_movprestcomp_compra` (`compraId`), ADD INDEX `fk_movprestcomp_liq` (`liqSalidaID`), ADD INDEX `fk_movprestcomp_entrega` (`detalleSalidaID`);
ALTER TABLE `movimientos_prestamo_compradores` ADD CONSTRAINT `fk_movprestcomp_compra` FOREIGN KEY (`compraId`) REFERENCES `compra` (`compraId`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_prestamo_compradores` ADD CONSTRAINT `fk_movprestcomp_liq` FOREIGN KEY (`liqSalidaID`) REFERENCES `liqsalida` (`liqSalidaID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_prestamo_compradores` ADD CONSTRAINT `fk_movprestcomp_entrega` FOREIGN KEY (`detalleSalidaID`) REFERENCES `detalleContratoSalida` (`detalleID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_anticipos_compradores` ADD COLUMN `compraId` INT NULL, ADD COLUMN `liqSalidaID` INT NULL, ADD COLUMN `detalleSalidaID` INT NULL;
ALTER TABLE `movimientos_anticipos_compradores` ADD INDEX `fk_movanticomp_compra` (`compraId`), ADD INDEX `fk_movanticomp_liq` (`liqSalidaID`), ADD INDEX `fk_movanticomp_entrega` (`detalleSalidaID`);
ALTER TABLE `movimientos_anticipos_compradores` ADD CONSTRAINT `fk_movanticomp_compra` FOREIGN KEY (`compraId`) REFERENCES `compra` (`compraId`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_anticipos_compradores` ADD CONSTRAINT `fk_movanticomp_liq` FOREIGN KEY (`liqSalidaID`) REFERENCES `liqsalida` (`liqSalidaID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_anticipos_compradores` ADD CONSTRAINT `fk_movanticomp_entrega` FOREIGN KEY (`detalleSalidaID`) REFERENCES `detalleContratoSalida` (`detalleID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
