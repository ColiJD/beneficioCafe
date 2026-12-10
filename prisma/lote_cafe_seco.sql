-- Campos de la ficha de clasificación que solo aplican a lotes de Café Seco (tabla 2.2 Pergamino Seco). Todos manuales y opcionales.
-- Los pesos van en la unidad de pesoRecibido. Solo aplicar en B&D (desarrollo) cuando se ordene.
ALTER TABLE lote
  ADD COLUMN rendimiento      DECIMAL(7,2)  NULL,  -- factor o % de conversión a café oro
  ADD COLUMN cerezaSecaPct    DECIMAL(5,2)  NULL,
  ADD COLUMN cerezaSecaPeso   DECIMAL(15,2) NULL,
  ADD COLUMN cascaraPct       DECIMAL(5,2)  NULL,
  ADD COLUMN cascaraPeso      DECIMAL(15,2) NULL,
  ADD COLUMN granoPeladoPct   DECIMAL(5,2)  NULL,
  ADD COLUMN granoPeladoPeso  DECIMAL(15,2) NULL,
  ADD COLUMN tazaLimpias      INT           NULL,  -- calidad de taza: tazas limpias de la muestra
  ADD COLUMN tazaDanio        INT           NULL,  -- tazas con daño de la muestra
  ADD COLUMN descripcionDanio VARCHAR(100)  NULL;  -- fermento, fenol, moho, taza áspera...
