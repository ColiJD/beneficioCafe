-- Imperfecto y exportable del lote (ficha de clasificación). Los llena el usuario a mano; el peso va en la unidad de pesoRecibido.
-- Solo aplicar en B&D (desarrollo) cuando se ordene; en beneficioCafe solo con orden expresa del usuario.
ALTER TABLE lote
  ADD COLUMN imperfectoPct  DECIMAL(5,2)  NULL,
  ADD COLUMN imperfectoPeso DECIMAL(15,2) NULL,
  ADD COLUMN exportablePct  DECIMAL(5,2)  NULL,
  ADD COLUMN exportablePeso DECIMAL(15,2) NULL;

-- Responsable del análisis: quien realiza y valida la clasificación. Nulo en lotes anteriores; obligatorio en la ficha nueva.
ALTER TABLE lote ADD COLUMN responsable VARCHAR(100) NULL;
