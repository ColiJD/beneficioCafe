// INTEGRACIÓN: secado contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";
import { calcularPesoSecado } from "@/lib/calculoCafe";

after(() => prisma.$disconnect());

test("un secado guarda entrada y salida con 6 decimales", async () => {
  const secadora = await prisma.secadora.findFirst();
  const producto = await prisma.producto.findFirst();
  assert.ok(secadora && producto, "se necesita una secadora y un producto en desarrollo");
  const leido = await enRollback(async (tx) => {
    const s = await tx.secado.create({
      data: { secadoraId: secadora.secadoraId, productoId: producto.productID, cantidadEntradaQQ: 10.123456, cantidadSalidaQQ: 5.654321 },
    });
    return tx.secado.findUnique({ where: { secadoId: s.secadoId } });
  });
  assert.equal(Number(leido.cantidadEntradaQQ), 10.123456);
  assert.equal(Number(leido.cantidadSalidaQQ), 5.654321);
});

test("calcularPesoSecado: peso final = inicial x (100-HI)/(100-HF), truncado a 2 decimales", () => {
  assert.equal(calcularPesoSecado(100, 45, 12), "62.50");
  assert.equal(calcularPesoSecado(100, 12, 12), "100.00");
  assert.equal(calcularPesoSecado("x", 45, 12), "0.00");
  assert.equal(calcularPesoSecado(100, 45, 100), "0.00");
});

// Un secado solo puede pesar más de lo que entró si la humedad final es mayor que la inicial (ej. 10 % -> 12 %).
test("REGRESIÓN datos: un secado solo gana peso si subió la humedad", async () => {
  const malos = await prisma.$queryRaw`
    SELECT secadoId FROM secado
    WHERE cantidadSalidaQQ IS NOT NULL AND cantidadSalidaQQ > cantidadEntradaQQ + 0.005
      AND (humedadInicial IS NULL OR humedadFinal IS NULL OR humedadFinal <= humedadInicial)`;
  assert.deepEqual(malos, []);
});
