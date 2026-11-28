import { ErrorNegocio, redondear } from "@/lib/inventarioMov";
import { getEmpresa } from "@/lib/empresa";
import { OPCION_TRAZABILIDAD, opcionActiva } from "@/lib/empresa-cliente";

// shortcut: prefijo fijo; subirlo a un campo de empresa cuando otro cliente use otra sigla.
export const PREFIJO_LOTE = "CH";

/** Siguiente código de lote de la cosecha: CH-2026-001 (año = primer año del nombre de la cosecha). Llamar con la fila de la cosecha bloqueada. */
export async function siguienteCodigo(tx, cosecha) {
  const anio = String(cosecha.nombre).trim().split(/\s+/)[0];
  const base = `${PREFIJO_LOTE}-${anio}-`;
  const [{ n }] = await tx.$queryRaw`SELECT COALESCE(MAX(CAST(SUBSTRING(codigo, ${base.length + 1}) AS UNSIGNED)), 0) n FROM lote WHERE codigo LIKE ${base + "%"}`;
  return base + String(Number(n) + 1).padStart(3, "0");
}

/** Valida la ficha de clasificación; devuelve los datos limpios o lanza ErrorNegocio. */
export function validarFicha(b) {
  const id = (v, nombre) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new ErrorNegocio(`Seleccione ${nombre}`);
    return n;
  };
  // Se clasifica un ingreso nuevo (movimientoID) o una parte del saldo anterior (loteOrigenID).
  const movimientoID = b.movimientoID ? id(b.movimientoID, "el ingreso a clasificar") : null;
  const loteOrigenID = b.loteOrigenID ? id(b.loteOrigenID, "el lote de saldo anterior") : null;
  if (!movimientoID && !loteOrigenID) throw new ErrorNegocio("Seleccione el ingreso o el saldo a clasificar");
  const cantidadQQ = redondear(b.cantidadQQ);
  if (!(cantidadQQ > 0)) throw new ErrorNegocio("La cantidad debe ser mayor a cero");
  // Mismo orden que el formulario: así el primer aviso es el primer campo que falta.
  const variedadID = id(b.variedadID, "la variedad");
  const calidadID = id(b.calidadID, "la calidad");
  const fincaID = id(b.fincaID, "la finca");
  const humedad = Number(b.humedad);
  if (b.humedad === "" || b.humedad == null || !(humedad >= 0 && humedad <= 100)) throw new ErrorNegocio("La humedad debe estar entre 0 y 100 %");
  // Proveedor (productor): opcional; solo cuenta cuando el ingreso no trae uno (saldo anterior).
  const clienteID = b.clienteID ? id(b.clienteID, "el proveedor") : null;
  return {
    movimientoID, loteOrigenID, cantidadQQ, variedadID, calidadID, fincaID, clienteID,
    humedad: redondear(humedad),
    observaciones: String(b.observaciones ?? "").trim().slice(0, 200) || null,
  };
}

/** Valida la edición de un lote: mismos campos de la ficha, sin ingreso ni cantidad. */
export function validarEdicion(b) {
  // shortcut: reutiliza validarFicha con un ingreso y cantidad de relleno; separar si la ficha crece.
  const { variedadID, calidadID, fincaID, humedad, clienteID, observaciones } = validarFicha({ ...b, movimientoID: 1, cantidadQQ: 1 });
  return { variedadID, calidadID, fincaID, humedad, clienteID, observaciones };
}

/** ¿La empresa usa trazabilidad por lote? Con ella encendida, secar exige un lote clasificado. */
export async function trazabilidadActiva() {
  return opcionActiva((await getEmpresa()).funciones, OPCION_TRAZABILIDAD);
}

/** Bloquea el lote y lo devuelve; error si no existe. */
async function lotear(tx, loteID) {
  await tx.$queryRaw`SELECT loteID FROM lote WHERE loteID = ${Number(loteID)} FOR UPDATE`;
  const l = await tx.lote.findUnique({ where: { loteID: Number(loteID) } });
  if (!l) throw new ErrorNegocio("El lote no existe", 404);
  return l;
}

/** Suma (o resta, con cantidad negativa) saldo al lote y ajusta su estado. Lanza si no alcanza. */
export async function moverLote(tx, loteID, cantidadQQ) {
  const l = await lotear(tx, loteID);
  const nuevo = redondear(Number(l.saldoQQ) + cantidadQQ);
  if (nuevo < 0) throw new ErrorNegocio(`El lote ${l.codigo} solo tiene ${Number(l.saldoQQ).toFixed(2)} QQ disponibles`);
  await tx.lote.update({ where: { loteID: l.loteID }, data: { saldoQQ: nuevo, estado: nuevo > 0 ? "Disponible" : "Agotado" } });
  return l;
}

/** Descuenta del lote lo que entra a secar: debe estar clasificado y ser del mismo producto. */
export async function consumirParaSecado(tx, loteID, productoID, cantidadQQ) {
  const l = await lotear(tx, loteID);
  if (l.origen === "SALDO_ANTERIOR" || !l.calidadID) throw new ErrorNegocio(`El lote ${l.codigo} no está clasificado: clasifíquelo antes de secarlo`);
  if (l.productoID !== Number(productoID)) throw new ErrorNegocio(`El lote ${l.codigo} es de otro tipo de café`);
  await moverLote(tx, loteID, -cantidadQQ);
  return l;
}

/** Al finalizar el secado nace el lote del café seco: mismo origen (variedad, calidad, finca), código <lote>-S<n>. */
export async function crearLoteSeco(tx, loteID, productoID, cantidadQQ, humedad, usuarioId) {
  const l = await lotear(tx, loteID);
  const n = (await tx.lote.count({ where: { loteOrigenID: l.loteID, origen: "SECADO" } })) + 1;
  return tx.lote.create({
    data: {
      codigo: `${l.codigo}-S${n}`, productoID: Number(productoID), cosechaID: l.cosechaID, fecha: new Date(),
      cantidadQQ, cantidadSacos: 0, saldoQQ: cantidadQQ, variedadID: l.variedadID, calidadID: l.calidadID, fincaID: l.fincaID,
      clienteID: l.clienteID, compradorID: l.compradorID, humedad, origen: "SECADO", referenciaTipo: "LOTE", referenciaID: l.loteID,
      loteOrigenID: l.loteID, usuarioId: usuarioId || null,
    },
  });
}

/** Anula el lote del café seco; solo si nadie lo ha usado todavía. */
export async function anularLoteSeco(tx, loteSalidaID) {
  const l = await lotear(tx, loteSalidaID);
  if (Number(l.saldoQQ) !== Number(l.cantidadQQ)) throw new ErrorNegocio(`El café seco del lote ${l.codigo} ya se usó: no se puede anular el secado`);
  await tx.lote.update({ where: { loteID: l.loteID }, data: { saldoQQ: 0, estado: "Anulado" } });
}
