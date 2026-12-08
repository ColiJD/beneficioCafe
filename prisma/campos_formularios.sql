-- Lo que se digita en compra y depósito y no se guardaba: % de daño, descuento primero y rebaja del Café Uva.
-- Ejecutar una sola vez por base (primero en desarrollo B&D). Los registros anteriores quedan en 0 / falso: no se sabe qué se usó.
ALTER TABLE compra
  ADD COLUMN compraPorcDano         DECIMAL(5,2)  NOT NULL DEFAULT 0 AFTER compraPesoEstimado,
  ADD COLUMN compraDescuentoPrimero TINYINT(1)    NOT NULL DEFAULT 0 AFTER compraPorcDano,
  ADD COLUMN compraRebajaUva        DECIMAL(15,2) NOT NULL DEFAULT 0 AFTER compraDescuentoPrimero;
ALTER TABLE deposito
  ADD COLUMN depositoDescuentoPrimero TINYINT(1) NOT NULL DEFAULT 0 AFTER depositoPesoEstimado;
