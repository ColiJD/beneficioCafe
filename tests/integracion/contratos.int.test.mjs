// INTEGRACIÓN: contratos de entrada y de salida contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";

after(() => prisma.$disconnect());

test("un contrato y su entrega guardan oro con 6 decimales", async () => {
  const cliente = await prisma.cliente.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(cliente && producto);
  const r = await enRollback(async (tx) => {
    const c = await tx.contrato.create({
      data: {
        contratoclienteID: cliente.clienteID, contratoFecha: new Date(), contratoMovimiento: "Entrada",
        contratoTipoCafe: producto.productID, contratoPrecio: 7000, contratoCantidadQQ: 10.123456,
        contratoRetencionQQ: 9.718518, contratoTotalLps: 70864.19, contratoEn: "Contrato",
      },
    });
    const d = await tx.detallecontrato.create({ data: { contratoID: c.contratoID, cantidadQQ: 3.141593, precioQQ: 7000 } });
    return { c: await tx.contrato.findUnique({ where: { contratoID: c.contratoID } }), d };
  });
  assert.equal(Number(r.c.contratoCantidadQQ), 10.123456);
  assert.equal(Number(r.c.contratoRetencionQQ), 9.718518);
  assert.equal(Number(r.d.cantidadQQ), 3.141593);
});

test("un contrato de salida y su entrega guardan oro con 6 decimales", async () => {
  const comprador = await prisma.compradores.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(comprador && producto);
  const r = await enRollback(async (tx) => {
    const c = await tx.contratoSalida.create({
      data: {
        compradorID: comprador.compradorId, contratoFecha: new Date(), contratoMovimiento: "Salida",
        contratoTipoCafe: producto.productID, contratoPrecio: 7000, contratoCantidadQQ: 5.555555,
        contratoRetencionQQ: 5.333333, contratoTotalLps: 38888.89, contratoEn: "Contrato",
      },
    });
    const d = await tx.detalleContratoSalida.create({ data: { contratoID: c.contratoID, cantidadQQ: 1.000001, precioQQ: 7000 } });
    return { c: await tx.contratoSalida.findUnique({ where: { contratoID: c.contratoID } }), d };
  });
  assert.equal(Number(r.c.contratoCantidadQQ), 5.555555);
  assert.equal(Number(r.d.cantidadQQ), 1.000001);
});

test("REGRESIÓN datos: lo entregado de un contrato no supera su cantidad", async () => {
  const entrada = await prisma.$queryRaw`
    SELECT c.contratoID FROM contrato c JOIN detallecontrato d ON d.contratoID = c.contratoID
    WHERE c.contratoMovimiento NOT IN ('ANULADO','Anulado','anulado')
      AND d.tipoMovimiento NOT IN ('ANULADO','Anulado','anulado')
    GROUP BY c.contratoID, c.contratoCantidadQQ HAVING SUM(d.cantidadQQ) > c.contratoCantidadQQ + 0.005`;
  assert.deepEqual(entrada, []);
  const salida = await prisma.$queryRaw`
    SELECT c.contratoID FROM contratoSalida c JOIN detalleContratoSalida d ON d.contratoID = c.contratoID
    WHERE c.contratoMovimiento NOT IN ('ANULADO','Anulado','anulado')
      AND (d.tipoMovimiento IS NULL OR d.tipoMovimiento NOT IN ('ANULADO','Anulado','anulado'))
    GROUP BY c.contratoID, c.contratoCantidadQQ HAVING SUM(d.cantidadQQ) > c.contratoCantidadQQ + 0.005`;
  assert.deepEqual(salida, []);
});
