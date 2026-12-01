// INTEGRACIÓN: compras directas contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";
import { calcularCafeDesdeProducto } from "@/lib/calculoCafe";
import { redondear } from "@/lib/inventarioMov";

after(() => prisma.$disconnect());

test("una compra guarda y devuelve el oro y la retención con 6 decimales", async () => {
  const cliente = await prisma.cliente.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(cliente && producto, "se necesita al menos un cliente y un producto en desarrollo");
  const leida = await enRollback(async (tx) => {
    const c = await tx.compra.create({
      data: {
        clienteID: cliente.clienteID, compraFecha: new Date(), compraMovimiento: "Entrada",
        compraTipoCafe: producto.productID, compraPrecioQQ: 7200, compraCantidadQQ: 1.037,
        compraRetencio: 0.99552, compraTotal: 7466.4, compraTotalSacos: 1, compraEn: "Compra Directa",
      },
    });
    return tx.compra.findUnique({ where: { compraId: c.compraId } });
  });
  assert.equal(Number(leida.compraCantidadQQ), 1.037);
  assert.equal(Number(leida.compraRetencio), 0.99552);
});

test("el cálculo de oro no redondea y la retención es el 96 %", () => {
  const prod = { data: { tara: 5, descuento: 0, factorOro: 250 } };
  const r = calcularCafeDesdeProducto(256, 1, prod, 7200);
  assert.equal(r.oro, (256 - 5) / 250);
  assert.equal(r.retencion, r.oro * 0.96);
  assert.equal(r.total, 7200 * r.oro);
});

test("redondear del servidor conserva 6 decimales", () => {
  assert.equal(redondear(1.037), 1.037);
  assert.equal(redondear(0.9955199999999), 0.99552);
});

test("REGRESIÓN datos: la retención de cada compra no supera su cantidad ni es negativa", async () => {
  const malas = await prisma.$queryRaw`
    SELECT compraId FROM compra
    WHERE compraCantidadQQ < 0 OR compraRetencio < 0 OR compraRetencio > compraCantidadQQ + 0.000001`;
  assert.deepEqual(malas, []);
});
