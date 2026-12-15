-- Peso físico recibido del lote (dato de la ficha de clasificación). El saldo del lote sigue en QQ oro.
ALTER TABLE lote
  ADD COLUMN pesoRecibido DECIMAL(15,2) NULL,
  ADD COLUMN unidadPeso   VARCHAR(2)    NULL;
