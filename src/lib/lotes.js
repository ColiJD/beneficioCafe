import { ErrorNegocio, redondear } from "@/lib/inventarioMov";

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
  return {
    movimientoID, loteOrigenID, cantidadQQ, variedadID, calidadID, fincaID,
    humedad: redondear(humedad),
    observaciones: String(b.observaciones ?? "").trim().slice(0, 200) || null,
  };
}
