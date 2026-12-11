-- Pago por caja chica y abono a deuda también en la liquidación de depósito y la entrega de contrato.
-- liqdeposito.liqPendiente y detallecontrato.pendiente: lo que falta pagarle al cliente.
-- caja_chica.referenciaTipo/referenciaID: de qué liquidación o entrega salió el movimiento (las compras siguen usando compraId).
-- movimientos_prestamo / movimientos_anticipos: liqID y detalleID enlazan el abono con la liquidación o entrega que lo hizo.
-- Aplicar solo en B&D (desarrollo) y revisar antes en producción. Requiere antes prisma/caja_chica_compras.sql.
ALTER TABLE `liqdeposito` ADD COLUMN `liqPendiente` DECIMAL(15,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `detallecontrato` ADD COLUMN `pendiente` DECIMAL(15,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `caja_chica` ADD COLUMN `referenciaTipo` VARCHAR(20) NULL, ADD COLUMN `referenciaID` INT NULL;
ALTER TABLE `caja_chica` ADD INDEX `idx_cajachica_ref` (`referenciaTipo`, `referenciaID`);
ALTER TABLE `movimientos_prestamo` ADD COLUMN `liqID` INT NULL, ADD COLUMN `detalleID` INT NULL;
ALTER TABLE `movimientos_prestamo` ADD INDEX `fk_movprestamo_liq` (`liqID`), ADD INDEX `fk_movprestamo_entrega` (`detalleID`);
ALTER TABLE `movimientos_prestamo` ADD CONSTRAINT `fk_movprestamo_liq` FOREIGN KEY (`liqID`) REFERENCES `liqdeposito` (`liqID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_prestamo` ADD CONSTRAINT `fk_movprestamo_entrega` FOREIGN KEY (`detalleID`) REFERENCES `detallecontrato` (`detalleID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_anticipos` ADD COLUMN `liqID` INT NULL, ADD COLUMN `detalleID` INT NULL;
ALTER TABLE `movimientos_anticipos` ADD INDEX `fk_movanticipo_liq` (`liqID`), ADD INDEX `fk_movanticipo_entrega` (`detalleID`);
ALTER TABLE `movimientos_anticipos` ADD CONSTRAINT `fk_movanticipo_liq` FOREIGN KEY (`liqID`) REFERENCES `liqdeposito` (`liqID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `movimientos_anticipos` ADD CONSTRAINT `fk_movanticipo_entrega` FOREIGN KEY (`detalleID`) REFERENCES `detallecontrato` (`detalleID`) ON DELETE NO ACTION ON UPDATE NO ACTION;
