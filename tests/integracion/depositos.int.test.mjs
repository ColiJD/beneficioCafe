// INTEGRACIÓN: depósitos y su liquidación contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";

after(() => prisma.$disconnect());

test("un depósito guarda cantidad y retención con 6 decimales", async () => {
  const cliente = await prisma.cliente.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(cliente && producto);
  const leido = await enRollback(async (tx) => {
    const d = await tx.deposito.create({
      data: {
        clienteID: cliente.clienteID, depositoTipoCafe: producto.productID, depositoFecha: new Date(),
        depositoMovimiento: "Entrada", depositoCantidadQQ: 2.123456, depositoRetencionQQ: 2.038518,
        depositoTotalSacos: 1, depositoEn: "Depósito",
      },
    });
    return tx.deposito.findUnique({ where: { depositoID: d.depositoID } });
  });
  assert.equal(Number(leido.depositoCantidadQQ), 2.123456);
  assert.equal(Number(leido.depositoRetencionQQ), 2.038518);
});

test("REGRESIÓN datos: lo liquidado de un depósito nunca supera lo depositado", async () => {
  const excedidos = await prisma.$queryRaw`
    SELECT d.depositoID FROM deposito d JOIN detalleliqdeposito l ON l.depositoID = d.depositoID
    WHERE d.depositoMovimiento NOT IN ('ANULADO','Anulado','anulado')
      AND (l.movimiento IS NULL OR l.movimiento NOT IN ('ANULADO','Anulado','anulado'))
    GROUP BY d.depositoID, d.depositoCantidadQQ
    HAVING SUM(l.cantidadQQ) > d.depositoCantidadQQ + 0.005`;
  assert.deepEqual(excedidos, []);
});

test("REGRESIÓN datos: ningún depósito tiene cantidad negativa", async () => {
  assert.equal(await prisma.deposito.count({ where: { depositoCantidadQQ: { lt: 0 } } }), 0);
});
