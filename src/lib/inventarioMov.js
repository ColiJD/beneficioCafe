// Utilidades comunes para anular/modificar transacciones que mueven inventario.

export class ErrorNegocio extends Error {
  constructor(mensaje, status = 400, extra) {
    super(mensaje);
    this.status = status;
    this.extra = extra; // datos que la pantalla necesita junto al mensaje (p. ej. saldoInsuficiente)
  }
}

// Transacciones que bloquean una fila (contrato, secadora) pueden esperar a otra: más margen que los 5 s de Prisma.
export const TX_ESPERA = { maxWait: 10_000, timeout: 20_000 };

// Trunca a 2 decimales (sin redondear): es lo único que se manda a la base.
export const redondear = (n) => { const x = Number(n); return Math.trunc((x + Math.sign(x) * 1e-9) * 100) / 100; };

export const esAnulado = (v) => String(v ?? "").toUpperCase() === "ANULADO";

// `not` solo no devuelve filas NULL; así se incluyen los registros sin estado.
export const noAnulado = (campo) => ({
  OR: [{ [campo]: null }, { [campo]: { notIn: ["ANULADO", "Anulado", "anulado"] } }],
});

/**
 * Suma o resta (cantidad con signo) al saldo del producto. Si resta QQ o libras, exige que quede saldo
 * suficiente en ambos; así una anulación o edición no deja el inventario en negativo.
 * Devuelve la fila de inventariocliente y `pesoMovido`: las libras (positivas) que movió, para guardarlas en el movimiento.
 */
// dSacos solo sirve para estimar las libras: el inventario no lleva saldo de sacos
export async function moverInventario(tx, productoID, dQQ, dSacos = 0, dLb) {
  const qq = redondear(dQQ);
  const sacos = Number(dSacos) || 0;
  const id = Number(productoID);
  // libras con signo; si no vienen, se estiman desde el oro
  const lb = dLb === undefined ? Math.sign(qq) * (await estimarLibras(tx, id, Math.abs(qq), Math.abs(sacos))) : redondear(dLb);

  if (qq < 0 || lb < 0) {
    const r = await tx.inventariocliente.updateMany({
      where: {
        productoID: id,
        ...(qq < 0 && { cantidadQQ: { gte: -qq } }),
        ...(lb < 0 && { pesoBrutoLb: { gte: -lb } }),
      },
      data: { cantidadQQ: { increment: qq }, pesoBrutoLb: { increment: lb } },
    });
    if (r.count === 0) {
      const actual = await tx.inventariocliente.findUnique({ where: { productoID: id } });
      if (qq < 0 && Number(actual?.cantidadQQ ?? 0) < -qq) {
        throw new ErrorNegocio(
          `Inventario insuficiente para el producto #${id}. Disponible: ${Number(actual?.cantidadQQ ?? 0).toFixed(2)} QQ, Necesario: ${(-qq).toFixed(2)} QQ`,
        );
      }
      throw new ErrorNegocio(
        `Peso bruto insuficiente para el producto #${id}. Disponible: ${Number(actual?.pesoBrutoLb ?? 0).toFixed(2)} lb, Necesario: ${(-lb).toFixed(2)} lb`,
      );
    }
    return { ...(await tx.inventariocliente.findUnique({ where: { productoID: id } })), pesoMovido: Math.abs(lb) };
  }

  const fila = await tx.inventariocliente.upsert({
    where: { productoID: id },
    update: { cantidadQQ: { increment: qq }, pesoBrutoLb: { increment: lb } },
    create: { productoID: id, cantidadQQ: qq, pesoBrutoLb: lb },
  });
  return { ...fila, pesoMovido: Math.abs(lb) };
}

/** Libras brutas estimadas desde el oro (conversión inversa con tara, descuento y factor del producto). */
export async function estimarLibras(tx, productoID, qq, sacos = 0) {
  const p = await tx.producto.findUnique({ where: { productID: Number(productoID) } });
  if (!p || Number(p.descuento) >= 1) return 0;
  return redondear(Number(qq) * Number(p.factorOro) / (1 - Number(p.descuento)) + (Number(sacos) || 0) * Number(p.tara));
}

/** Libras de un movimiento: las reales si vienen; si no, estimadas. Para guardar en movimientoinventario junto a cantidadQQ. */
export async function pesoMov(tx, productoID, qq, sacos, lbReal) {
  const real = Number(lbReal) > 0;
  return {
    pesoBrutoLb: real ? redondear(lbReal) : await estimarLibras(tx, productoID, qq, sacos),
    pesoEstimado: !real,
  };
}

/**
 * Bloquea el contrato (SELECT ... FOR UPDATE) hasta que termine la transacción y devuelve lo entregado.
 * Dos entregas o ediciones simultáneas del mismo contrato se atienden una tras otra, así la segunda
 * ve lo que ya entregó la primera y no se pasa de lo pactado.
 * `tabla` = "contratoSalida" | "contrato"; `excluirDetalleID` = la entrega que se está editando.
 */
export async function bloquearContrato(tx, tabla, contratoID, excluirDetalleID) {
  const id = Number(contratoID);
  if (tabla === "contratoSalida") await tx.$queryRaw`SELECT contratoID FROM contratoSalida WHERE contratoID = ${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT contratoID FROM contrato WHERE contratoID = ${id} FOR UPDATE`;
  const modelo = tabla === "contratoSalida" ? tx.detalleContratoSalida : tx.detallecontrato;
  const r = await modelo.aggregate({
    _sum: { cantidadQQ: true },
    where: {
      contratoID: id,
      // tipoMovimiento admite NULL solo en detalleContratoSalida
      ...(tabla === "contratoSalida" ? noAnulado("tipoMovimiento") : { tipoMovimiento: { notIn: ["ANULADO", "Anulado", "anulado"] } }),
      ...(excluirDetalleID ? { detalleID: { not: Number(excluirDetalleID) } } : {}),
    },
  });
  return Number(r._sum.cantidadQQ ?? 0);
}

/** Movimiento original (Entrada/Salida) de una transacción, buscando la referencia exacta ("#3" no coincide con "#30"). */
export function movimientoOriginal(tx, referencias) {
  return tx.movimientoinventario.findFirst({
    where: { referenciaTipo: { in: referencias }, tipoMovimiento: { in: ["Entrada", "Salida"] } },
    orderBy: { movimientoID: "asc" },
  });
}

export function respuestaError(error, mensaje) {
  if (error instanceof ErrorNegocio) {
    return Response.json({ error: error.message, ...error.extra }, { status: error.status });
  }
  // P2034: conflicto o deadlock; P2028: la transacción esperó demasiado. En ambos casos no se guardó nada.
  if (error?.code === "P2034" || error?.code === "P2028") {
    return Response.json({ error: "Otra operación se registró al mismo tiempo. Intente de nuevo." }, { status: 409 });
  }
  console.error(mensaje, error);
  return Response.json({ error: mensaje }, { status: 500 });
}
