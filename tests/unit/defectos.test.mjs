// UNIT: validación y totales del análisis de defectos (sin base de datos).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ErrorNegocio } from "@/lib/inventarioMov";
import { validarAnalisis, DEFECTOS } from "@/lib/defectos";

const base = { muestraG: 300, responsable: " Ana ", defectos: { grano_negro: 3, grano_agrio: 2, pergamino: 5, flotador: "4" } };
const falla = (b, texto) => assert.throws(() => validarAnalisis(b), (e) => e instanceof ErrorNegocio && texto.test(e.message));

test("suma primarios, secundarios y total; lo no enviado cuenta 0", () => {
  const a = validarAnalisis(base);
  assert.equal(a.totalPrimarios, 5);
  assert.equal(a.totalSecundarios, 9);
  assert.equal(a.totalDefectos, 14);
  assert.equal(a.responsable, "Ana");
  assert.equal(Object.keys(a.valores).length, DEFECTOS.P.length + DEFECTOS.S.length);
  assert.equal(a.valores.cereza_seca, 0);
});

test("solo acepta muestras de 100, 150 o 300 g", () => {
  falla({ ...base, muestraG: 200 }, /muestra/i);
  falla({ ...base, muestraG: undefined }, /muestra/i);
  for (const g of [100, 150, 300]) assert.equal(validarAnalisis({ ...base, muestraG: g }).muestraG, g);
});

test("rechaza cantidades negativas, decimales y texto, y exige responsable", () => {
  falla({ ...base, defectos: { grano_negro: -1 } }, /entero/i);
  falla({ ...base, defectos: { grano_negro: 1.5 } }, /entero/i);
  falla({ ...base, defectos: { grano_negro: "abc" } }, /entero/i);
  falla({ ...base, responsable: "  " }, /responsable/i);
});

test("ignora claves que no están en la lista y no las suma", () => {
  const a = validarAnalisis({ ...base, defectos: { grano_negro: 1, inventado: 99 } });
  assert.equal(a.totalDefectos, 1);
  assert.equal("inventado" in a.valores, false);
});
