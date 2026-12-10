-- Caja chica ligada a la compra directa: cada pago o anulación guarda su compraId,
-- y la compra guarda lo que falta pagarle al cliente (pago pendiente).
-- Aplicar solo en B&D (desarrollo) y revisar antes en producción.
ALTER TABLE `compra` ADD COLUMN `compraPendiente` DECIMAL(15,2) NOT NULL DEFAULT 0.00;
ALTER TABLE `caja_chica` ADD COLUMN `compraId` INT NULL;
ALTER TABLE `caja_chica` ADD INDEX `fk_cajachica_compra` (`compraId`);
ALTER TABLE `caja_chica` ADD CONSTRAINT `fk_cajachica_compra` FOREIGN KEY (`compraId`) REFERENCES `compra` (`compraId`) ON DELETE NO ACTION ON UPDATE NO ACTION;
