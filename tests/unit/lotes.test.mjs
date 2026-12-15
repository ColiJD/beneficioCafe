// UNIT: validación de la ficha de clasificación (sin base de datos).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ErrorNegocio } from "@/lib/inventarioMov";
import { validarFicha, validarEdicion } from "@/lib/lotes";

const ficha = { movimientoID: 10, cantidadQQ: 5.559, variedadID: 1, calidadID: 2, fincaID: 3, humedad: 11.239, pesoRecibido: 250.456, unidadPeso: "lb", responsable: "  Ana Pérez " };
const falla = (b, texto) => assert.throws(() => validarFicha(b), (e) => e instanceof ErrorNegocio && texto.test(e.message));

test("validarFicha: acepta un ingreso, corta a 2 decimales y deja opcionales en null", () => {
  const f = validarFicha(ficha);
  assert.equal(f.movimientoID, 10);
  assert.equal(f.loteOrigenID, null);
  assert.equal(f.cantidadQQ, 5.55);
  assert.equal(f.humedad, 11.23);
  assert.equal(f.pesoRecibido, 250.45);
  assert.equal(f.unidadPeso, "lb");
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

test("validarFicha: el peso recibido es obligatorio y la unidad debe ser lb, qq o kg", () => {
  falla({ ...ficha, pesoRecibido: "" }, /peso recibido/);
  falla({ ...ficha, pesoRecibido: 0 }, /peso recibido/);
  falla({ ...ficha, unidadPeso: "ton" }, /unidad/);
  falla({ ...ficha, unidadPeso: undefined }, /unidad/);
  assert.equal(validarFicha({ ...ficha, unidadPeso: "KG" }).unidadPeso, "kg");
});

test("validarFicha: el primer aviso es el primer campo que falta (variedad, calidad, finca, humedad)", () => {
  falla({ ...ficha, variedadID: undefined, calidadID: undefined, fincaID: undefined, humedad: "" }, /la variedad/);
  falla({ ...ficha, calidadID: undefined, fincaID: undefined, humedad: "" }, /la calidad/);
  falla({ ...ficha, fincaID: undefined, humedad: "" }, /la finca/);
});

test("validarFicha: el responsable es obligatorio, se recorta y se limita a 100 caracteres", () => {
  assert.equal(validarFicha(ficha).responsable, "Ana Pérez");
  assert.equal(validarFicha({ ...ficha, responsable: "x".repeat(150) }).responsable.length, 100);
  falla({ ...ficha, responsable: undefined }, /responsable/);
  falla({ ...ficha, responsable: "   " }, /responsable/);
});

test("validarFicha: imperfecto y exportable son manuales y opcionales; % de 0 a 100 y no suman más de 100", () => {
  const sin = validarFicha(ficha);
  assert.deepEqual([sin.imperfectoPct, sin.imperfectoPeso, sin.exportablePct, sin.exportablePeso], [null, null, null, null]);
  const f = validarFicha({ ...ficha, imperfectoPct: "8.126", imperfectoPeso: 20, exportablePct: 90, exportablePeso: "" });
  assert.deepEqual([f.imperfectoPct, f.imperfectoPeso, f.exportablePct, f.exportablePeso], [8.12, 20, 90, null]);
  assert.equal(validarFicha({ ...ficha, imperfectoPct: 0 }).imperfectoPct, 0);
  falla({ ...ficha, imperfectoPct: 101 }, /imperfecto/);
  falla({ ...ficha, exportablePct: -1 }, /exportable/);
  falla({ ...ficha, imperfectoPeso: "abc" }, /imperfecto/);
  falla({ ...ficha, imperfectoPct: 30, exportablePct: 80 }, /más de 100/);
});

test("validarFicha: campos de café seco opcionales; % de 0 a 100 y tazas enteras", () => {
  const f = validarFicha({ ...ficha, rendimiento: "1.256", cerezaSecaPct: 2, cascaraPeso: 5, granoPeladoPct: "", tazaLimpias: 8, tazaDanio: "2", descripcionDanio: "  Moho " });
  assert.deepEqual([f.rendimiento, f.cerezaSecaPct, f.cascaraPeso, f.granoPeladoPct, f.tazaLimpias, f.tazaDanio, f.descripcionDanio], [1.25, 2, 5, null, 8, 2, "Moho"]);
  assert.equal(validarFicha(ficha).tazaLimpias, null);
  falla({ ...ficha, cascaraPct: 101 }, /cáscara/);
  falla({ ...ficha, tazaLimpias: 1.5 }, /tazas limpias/);
  falla({ ...ficha, tazaDanio: -1 }, /tazas con daño/);
  assert.equal(validarFicha({ ...ficha, descripcionDanio: "x".repeat(150) }).descripcionDanio.length, 100);
});

test("validarEdicion: solo la ficha, sin ingreso ni cantidad", () => {
  const f = validarEdicion({ variedadID: 1, calidadID: 2, fincaID: 3, humedad: 12, pesoRecibido: 100, unidadPeso: "qq", clienteID: 9, observaciones: "ok", responsable: "Ana" });
  assert.deepEqual(f, { variedadID: 1, calidadID: 2, fincaID: 3, humedad: 12, pesoRecibido: 100, unidadPeso: "qq", clienteID: 9, observaciones: "ok", responsable: "Ana", imperfectoPct: null, imperfectoPeso: null, exportablePct: null, exportablePeso: null,
    rendimiento: null, cerezaSecaPct: null, cerezaSecaPeso: null, cascaraPct: null, cascaraPeso: null, granoPeladoPct: null, granoPeladoPeso: null, tazaLimpias: null, tazaDanio: null, descripcionDanio: null });
  assert.throws(() => validarEdicion({ variedadID: 1, calidadID: 2, fincaID: 3 }), /humedad/);
  assert.throws(() => validarEdicion({ variedadID: 1, calidadID: 2, fincaID: 3, humedad: 12 }), /peso recibido/);
});

test("validarFicha: las observaciones se recortan a 200 caracteres", () => {
  assert.equal(validarFicha({ ...ficha, observaciones: "x".repeat(300) }).observaciones.length, 200);
});
