// INTEGRACIÓN: las columnas de quintales deben guardar 6 decimales (el oro no se redondea a 2).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../setup/db.mjs";

after(() => prisma.$disconnect());

const COLUMNAS_QQ = {
  cierrecontrato: ["totalEntregadoQQ"],
  compra: ["compraCantidadQQ", "compraRetencio"],
  contrato: ["contratoCantidadQQ", "contratoRetencionQQ"],
  deposito: ["depositoCantidadQQ", "depositoRetencionQQ"],
  detallecontrato: ["cantidadQQ"],
  detalleliqdeposito: ["cantidadQQ"],
  inventariocliente: ["cantidadQQ"],
  liqdeposito: ["liqCatidadQQ"],
  movimientoinventario: ["cantidadQQ"],
  detalleliqsalida: ["cantidadQQ"],
  liqsalida: ["liqCantidadQQ"],
  salida: ["salidaCantidadQQ"],
  contratoSalida: ["contratoCantidadQQ", "contratoRetencionQQ"],
  detalleContratoSalida: ["cantidadQQ"],
  secado: ["cantidadEntradaQQ", "cantidadSalidaQQ"],
  cosecha_inventario: ["cantidadQQ"],
  servicio_secado: ["oroEntrada", "oroSalida", "qqVendidos"],
};

test("todas las columnas de quintales oro son decimal(15,6)", async () => {
  const filas = await prisma.$queryRaw`
    SELECT TABLE_NAME t, COLUMN_NAME c, COLUMN_TYPE ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`;
  const malas = [];
  for (const [tabla, cols] of Object.entries(COLUMNAS_QQ)) {
    for (const col of cols) {
      const f = filas.find((x) => x.t === tabla && x.c === col);
      if (!f) malas.push(`${tabla}.${col}: no existe`);
      else if (f.ct !== "decimal(15,6)") malas.push(`${tabla}.${col}: ${f.ct}`);
    }
  }
  assert.deepEqual(malas, []);
});

test("el precio por quintal en Lps sigue en 2 decimales", async () => {
  const [f] = await prisma.$queryRaw`
    SELECT COLUMN_TYPE ct FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'compra' AND COLUMN_NAME = 'compraPrecioQQ'`;
  assert.equal(f.ct, "decimal(15,2)");
});
