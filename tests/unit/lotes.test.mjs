// UNIT: validación de la ficha de clasificación (sin base de datos).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ErrorNegocio } from "@/lib/inventarioMov";
import { validarFicha, validarEdicion } from "@/lib/lotes";

const ficha = { movimientoID: 10, cantidadQQ: 5.559, variedadID: 1, calidadID: 2, fincaID: 3, humedad: 11.239 };
const falla = (b, texto) => assert.throws(() => validarFicha(b), (e) => e instanceof ErrorNegocio && texto.test(e.message));

test("validarFicha: acepta un ingreso, corta a 2 decimales y deja opcionales en null", () => {
  const f = validarFicha(ficha);
  assert.equal(f.movimientoID, 10);
  assert.equal(f.loteOrigenID, null);
  assert.equal(f.cantidadQQ, 5.55);
  assert.equal(f.humedad, 11.23);
  assert.equal(f.clienteID, null);
  assert.equal(f.observaciones, null);
});

test("validarFicha: acepta una parte del saldo anterior en lugar de un ingreso", () => {
  const f = validarFicha({ ...ficha, movimientoID: undefined, loteOrigenID: 4, clienteID: 7, observaciones: "  nota  " });
  assert.equal(f.movimientoID, null);
  assert.equal(f.loteOrigenID, 4);
  assert.equal(f.clienteID, 7);
  assert.equal(f.observaciones, "nota");
});

test("validarFicha: exige ingreso o saldo, cantidad mayor a cero y los campos de la ficha", () => {
  falla({ ...ficha, movimientoID: undefined }, /ingreso o el saldo/);
  falla({ ...ficha, cantidadQQ: 0 }, /mayor a cero/);
  falla({ ...ficha, cantidadQQ: "abc" }, /mayor a cero/);
  falla({ ...ficha, variedadID: undefined }, /la variedad/);
  falla({ ...ficha, calidadID: 0 }, /la calidad/);
  falla({ ...ficha, fincaID: "x" }, /la finca/);
});

test("validarFicha: la humedad es obligatoria y va de 0 a 100", () => {
  falla({ ...ficha, humedad: "" }, /humedad/);
  falla({ ...ficha, humedad: null }, /humedad/);
  falla({ ...ficha, humedad: 101 }, /humedad/);
  falla({ ...ficha, humedad: -1 }, /humedad/);
  assert.equal(validarFicha({ ...ficha, humedad: 0 }).humedad, 0);
  assert.equal(validarFicha({ ...ficha, humedad: 100 }).humedad, 100);
});

test("validarFicha: el primer aviso es el primer campo que falta (variedad, calidad, finca, humedad)", () => {
  falla({ ...ficha, variedadID: undefined, calidadID: undefined, fincaID: undefined, humedad: "" }, /la variedad/);
  falla({ ...ficha, calidadID: undefined, fincaID: undefined, humedad: "" }, /la calidad/);
  falla({ ...ficha, fincaID: undefined, humedad: "" }, /la finca/);
});

test("validarEdicion: solo la ficha, sin ingreso ni cantidad", () => {
  const f = validarEdicion({ variedadID: 1, calidadID: 2, fincaID: 3, humedad: 12, clienteID: 9, observaciones: "ok" });
  assert.deepEqual(f, { variedadID: 1, calidadID: 2, fincaID: 3, humedad: 12, clienteID: 9, observaciones: "ok" });
  assert.throws(() => validarEdicion({ variedadID: 1, calidadID: 2, fincaID: 3 }), /humedad/);
});

test("validarFicha: las observaciones se recortan a 200 caracteres", () => {
  assert.equal(validarFicha({ ...ficha, observaciones: "x".repeat(300) }).observaciones.length, 200);
});
