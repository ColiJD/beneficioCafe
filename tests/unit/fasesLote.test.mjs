// UNIT: avance por fases de un lote (sin base de datos).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fasesLote } from "@/lib/fasesLote";

const completo = { origen: "CLASIFICACION", estado: "Disponible", producto: "Cafe Humedo", pesoRecibido: 253, fincaID: 1, humedad: 12, cliente: "Ana", variedadID: 1, calidadID: 2, responsable: "Jose", imperfectoPct: 3, exportablePeso: 90, defectosTotal: 14 };
const est = (l) => fasesLote(l).map((f) => f.estado);

test("lote con todo lleno: las tres fases completas", () => {
  assert.deepEqual(est(completo), ["completa", "completa", "completa"]);
});

test("campos en blanco dejan la fase incompleta y dicen qué falta", () => {
  const f = fasesLote({ ...completo, humedad: null, cliente: "", imperfectoPct: null, exportablePeso: null });
  assert.equal(f[0].estado, "parcial");
  assert.deepEqual(f[0].faltan, ["Humedad", "Proveedor"]);
  assert.equal(f[1].estado, "parcial");
  assert.deepEqual(f[1].faltan, ["Imperfecto", "Exportable"]);
  assert.equal(f[1].llenos, 3);
});

test("sin ningún campo, pendiente; sin análisis, la fase 3 queda pendiente", () => {
  assert.deepEqual(est({ origen: "CLASIFICACION", estado: "Disponible", producto: "Cafe Humedo" }), ["pendiente", "pendiente", "pendiente"]);
  assert.equal(fasesLote({ ...completo, defectosTotal: null })[2].estado, "pendiente");
  assert.equal(fasesLote({ ...completo, defectosTotal: 0 })[2].estado, "completa"); // 0 defectos es un resultado válido
});

test("el café seco exige además los campos de la tabla 2.2", () => {
  const seco = { ...completo, producto: "Cafe Seco" };
  assert.equal(fasesLote(seco)[1].estado, "parcial");
  assert.ok(fasesLote(seco)[1].faltan.includes("Rendimiento"));
  assert.equal(fasesLote(completo)[1].total, 5);
});

test("saldo anterior y lotes anulados no tienen fases", () => {
  assert.equal(fasesLote({ ...completo, origen: "SALDO_ANTERIOR" }), null);
  assert.equal(fasesLote({ ...completo, estado: "Anulado" }), null);
});
