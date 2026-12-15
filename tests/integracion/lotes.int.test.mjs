// INTEGRACIÓN: trazabilidad por lote contra la base de desarrollo. Todo se revierte (rollback).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, enRollback } from "../setup/db.mjs";
import { ErrorNegocio } from "@/lib/inventarioMov";
import { consumirParaSecado, descontarLotes, devolverLotes, exigirSinClasificar, moverLote, siguienteCodigo, tieneLotes, SQL_PENDIENTES } from "@/lib/lotes";

after(() => prisma.$disconnect());

let n = 0;
// Lote clasificado de prueba (variedad y calidad no hacen falta: basta con que calidadID no sea nulo)
async function crearLote(tx, datos = {}) {
  const [cosecha] = await tx.$queryRaw`SELECT cosechaID FROM cosecha ORDER BY cosechaID DESC LIMIT 1`;
  const calidad = await tx.calidad.findFirst();
  assert.ok(cosecha && calidad, "se necesita una cosecha y una calidad en desarrollo");
  const cantidad = datos.cantidadQQ ?? 10;
  return tx.lote.create({
    data: {
      codigo: `QA_LOTE_${Date.now()}_${n++}`, productoID: datos.productoID, cosechaID: Number(cosecha.cosechaID), fecha: new Date(),
      cantidadQQ: cantidad, saldoQQ: datos.saldoQQ ?? cantidad, calidadID: datos.sinClasificar ? null : calidad.calidadID,
      origen: datos.origen ?? "CLASIFICACION", estado: datos.estado ?? "Disponible", referenciaTipo: datos.referenciaTipo ?? null, referenciaID: datos.referenciaID ?? null,
    },
  });
}
const productos = async () => {
  const p = await prisma.producto.findMany({ take: 2, orderBy: { productID: "asc" } });
  assert.ok(p.length === 2, "se necesitan dos productos en desarrollo");
  return p.map((x) => x.productID);
};
const saldo = async (tx, id) => Number((await tx.lote.findUnique({ where: { loteID: id } })).saldoQQ);

test("descontarLotes baja el saldo, deja el registro y devolverLotes lo restaura", async () => {
  const [prod] = await productos();
  await enRollback(async (tx) => {
    const l = await crearLote(tx, { productoID: prod, cantidadQQ: 10 });
    await descontarLotes(tx, [{ loteID: l.loteID, cantidadQQ: 4 }], prod, 4, "VENTA", 999001);
    assert.equal(await saldo(tx, l.loteID), 6);
    assert.equal(await tieneLotes(tx, "VENTA", 999001), true);

    await devolverLotes(tx, "VENTA", 999001);
    assert.equal(await saldo(tx, l.loteID), 10);
    assert.equal(await tieneLotes(tx, "VENTA", 999001), false, "lo devuelto queda como revertido");
    const [m] = await tx.$queryRaw`SELECT revertido FROM lotemovimiento WHERE loteID = ${l.loteID}`;
    assert.equal(Number(m.revertido), 1);

    // devolver dos veces no suma otra vez
    await devolverLotes(tx, "VENTA", 999001);
    assert.equal(await saldo(tx, l.loteID), 10);
  });
});

test("un lote que se vacía queda Agotado y al devolverlo vuelve a Disponible", async () => {
  const [prod] = await productos();
  await enRollback(async (tx) => {
    const l = await crearLote(tx, { productoID: prod, cantidadQQ: 5 });
    await descontarLotes(tx, [{ loteID: l.loteID, cantidadQQ: 5 }], prod, 5, "LIQSALIDA", 999002);
    assert.equal((await tx.lote.findUnique({ where: { loteID: l.loteID } })).estado, "Agotado");
    await devolverLotes(tx, "LIQSALIDA", 999002);
    assert.equal((await tx.lote.findUnique({ where: { loteID: l.loteID } })).estado, "Disponible");
  });
});

test("una salida puede repartirse en varios lotes y deben sumar la cantidad", async () => {
  const [prod] = await productos();
  await enRollback(async (tx) => {
    const a = await crearLote(tx, { productoID: prod, cantidadQQ: 3 });
    const b = await crearLote(tx, { productoID: prod, cantidadQQ: 5 });
    await descontarLotes(tx, [{ loteID: a.loteID, cantidadQQ: 3 }, { loteID: b.loteID, cantidadQQ: 2 }], prod, 5, "ENTREGA", 999003);
    assert.equal(await saldo(tx, a.loteID), 0);
    assert.equal(await saldo(tx, b.loteID), 3);
    await assert.rejects(() => descontarLotes(tx, [{ loteID: b.loteID, cantidadQQ: 1 }], prod, 2, "ENTREGA", 999004), /suman 1\.00 QQ y la salida es de 2\.00/);
  });
});

test("descontarLotes rechaza: sin lotes, lote de otro café, sin clasificar, saldo anterior, anulado y saldo insuficiente", async () => {
  const [prod, otro] = await productos();
  await enRollback(async (tx) => {
    const ok = await crearLote(tx, { productoID: prod, cantidadQQ: 2 });
    const deOtro = await crearLote(tx, { productoID: otro, cantidadQQ: 2 });
    const sinClasificar = await crearLote(tx, { productoID: prod, cantidadQQ: 2, sinClasificar: true });
    const anterior = await crearLote(tx, { productoID: prod, cantidadQQ: 2, origen: "SALDO_ANTERIOR", sinClasificar: true });
    const anulado = await crearLote(tx, { productoID: prod, cantidadQQ: 2, estado: "Anulado" });
    const intentar = (lotes, qq) => descontarLotes(tx, lotes, prod, qq, "VENTA", 999005);

    await assert.rejects(() => intentar([], 1), /Seleccione el lote/);
    await assert.rejects(() => intentar([{ loteID: deOtro.loteID, cantidadQQ: 1 }], 1), /otro tipo de café/);
    await assert.rejects(() => intentar([{ loteID: sinClasificar.loteID, cantidadQQ: 1 }], 1), /no está clasificado/);
    await assert.rejects(() => intentar([{ loteID: anterior.loteID, cantidadQQ: 1 }], 1), /no está clasificado/);
    await assert.rejects(() => intentar([{ loteID: anulado.loteID, cantidadQQ: 1 }], 1), /anulado/);
    await assert.rejects(() => intentar([{ loteID: ok.loteID, cantidadQQ: 3 }], 3), /solo tiene 2\.00 QQ/);
    await assert.rejects(() => intentar([{ loteID: ok.loteID, cantidadQQ: 0 }], 0), (e) => e instanceof ErrorNegocio);
    assert.equal(await saldo(tx, ok.loteID), 2, "nada se descontó");
  });
});

test("consumirParaSecado y moverLote respetan el producto, la clasificación y el saldo", async () => {
  const [prod, otro] = await productos();
  await enRollback(async (tx) => {
    const l = await crearLote(tx, { productoID: prod, cantidadQQ: 6 });
    await consumirParaSecado(tx, l.loteID, prod, 2);
    assert.equal(await saldo(tx, l.loteID), 4);
    await assert.rejects(() => consumirParaSecado(tx, l.loteID, otro, 1), /otro tipo de café/);
    await assert.rejects(() => moverLote(tx, l.loteID, -5), /solo tiene 4\.00 QQ/);
    const sin = await crearLote(tx, { productoID: prod, sinClasificar: true });
    await assert.rejects(() => consumirParaSecado(tx, sin.loteID, prod, 1), /no está clasificado/);
  });
});

test("exigirSinClasificar bloquea un ingreso clasificado y deja pasar el anulado o el que no tiene lote", async () => {
  const [prod] = await productos();
  await enRollback(async (tx) => {
    await crearLote(tx, { productoID: prod, referenciaTipo: "MOVIMIENTO", referenciaID: 999100 });
    await crearLote(tx, { productoID: prod, referenciaTipo: "MOVIMIENTO", referenciaID: 999101, estado: "Anulado" });
    await assert.rejects(() => exigirSinClasificar(tx, 999100), /ya está clasificado en el lote QA_LOTE_/);
    await exigirSinClasificar(tx, 999101);
    await exigirSinClasificar(tx, 999102);
    await exigirSinClasificar(tx, undefined);
  });
});

test("siguienteCodigo arma CH-<año>-NNN y continúa la numeración de la cosecha", async () => {
  const [prod] = await productos();
  await enRollback(async (tx) => {
    const cosecha = { nombre: "2099 Prueba" };
    assert.equal(await siguienteCodigo(tx, cosecha), "CH-2099-001");
    const l = await crearLote(tx, { productoID: prod });
    await tx.lote.update({ where: { loteID: l.loteID }, data: { codigo: "CH-2099-007" } });
    assert.equal(await siguienteCodigo(tx, cosecha), "CH-2099-008");
  });
});

test("la consulta de ingresos por clasificar se puede ejecutar", async () => {
  const filas = await prisma.$queryRawUnsafe(`${SQL_PENDIENTES} ORDER BY m.movimientoID DESC LIMIT 5`);
  assert.ok(Array.isArray(filas));
  for (const f of filas) assert.ok(Number(f.cantidadQQ) >= 0 && f.clasificadoQQ != null);
});

test("REGRESIÓN datos: ningún lote con saldo negativo ni mayor a su cantidad", async () => {
  const malos = await prisma.$queryRaw`SELECT codigo FROM lote WHERE saldoQQ < 0 OR saldoQQ > cantidadQQ + 0.005`;
  assert.deepEqual(malos, []);
});

test("REGRESIÓN datos: lo consumido sin revertir de cada lote coincide con su saldo", async () => {
  // cantidad - saldo = ventas/entregas/liquidaciones/transferencias vigentes + lo que pasó a secado o a otro lote
  const malos = await prisma.$queryRaw`
    SELECT l.codigo FROM lote l
    WHERE l.origen = 'CLASIFICACION' AND l.estado <> 'Anulado'
      AND l.cantidadQQ - l.saldoQQ + 0.005 < COALESCE((SELECT SUM(m.cantidadQQ) FROM lotemovimiento m WHERE m.loteID = l.loteID AND m.revertido = 0), 0)`;
  assert.deepEqual(malos, []);
});
