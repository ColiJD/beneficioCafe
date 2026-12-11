// INTEGRACIÓN: salidas (ventas) y su liquidación contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";
import { calcularPendientes, redondear } from "@/lib/pendientesSalida";

after(() => prisma.$disconnect());

test("una salida guarda la cantidad con 6 decimales y calcularPendientes la corta a 2", async () => {
  const comprador = await prisma.compradores.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(comprador && producto);
  const r = await enRollback(async (tx) => {
    const s = await tx.salida.create({
      data: {
        compradorID: comprador.compradorId, productoID: producto.productID, salidaFecha: new Date(),
        salidaMovimiento: "Salida", salidaCantidadQQ: 4.000123, salidaPrecio: 7000,
      },
    });
    const pend = await calcularPendientes(tx, comprador.compradorId, producto.productID);
    return { s: await tx.salida.findUnique({ where: { salidaID: s.salidaID } }), pend: pend.find((p) => p.salidaID === s.salidaID) };
  });
  assert.equal(Number(r.s.salidaCantidadQQ), 4.000123);
  assert.equal(r.pend.pendiente, 4); // lo pendiente se corta a 2 decimales (sin redondear)
});

test("redondear de salidas corta a 2 decimales sin redondear", () => {
  assert.equal(redondear(4.0199), 4.01);
});

test("REGRESIÓN datos: lo liquidado de una salida no supera su cantidad", async () => {
  const excedidas = await prisma.$queryRaw`
    SELECT s.salidaID FROM salida s JOIN detalleliqsalida d ON d.salidaID = s.salidaID
    WHERE s.salidaMovimiento NOT IN ('ANULADO','Anulado','anulado')
      AND (d.movimiento IS NULL OR d.movimiento NOT IN ('ANULADO','Anulado','anulado'))
    GROUP BY s.salidaID, s.salidaCantidadQQ HAVING SUM(d.cantidadQQ) > s.salidaCantidadQQ + 0.005`;
  assert.deepEqual(excedidas, []);
});
