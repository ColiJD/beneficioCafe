import { ErrorNegocio, redondear } from "@/lib/inventarioMov";

// Qué se hace en la caja chica al registrar una compra directa (el usuario lo decide en el formulario).
export const PAGOS_CAJA = ["TODO", "PARCIAL", "PENDIENTE", "NINGUNO"];

/**
 * Reparte lo que se le paga al cliente (total de la compra menos el abono a su deuda, que no mueve efectivo).
 * Sin `pagoCaja` no se toca la caja (compatibilidad con quien no lo manda).
 */
export function validarPagoCaja(pagoCaja, pagoMonto, total, abono) {
  const modo = pagoCaja ?? "NINGUNO";
  if (!PAGOS_CAJA.includes(modo)) throw new ErrorNegocio("Forma de pago en caja chica no válida");
  const neto = redondear(Number(total) - Number(abono || 0));
  if (modo === "NINGUNO") return { modo, pagado: 0, pendiente: 0 };
  if (modo === "TODO") return { modo, pagado: neto, pendiente: 0 };
  if (modo === "PENDIENTE") return { modo, pagado: 0, pendiente: neto };
  const monto = redondear(pagoMonto);
  if (!(monto > 0) || monto >= neto) throw new ErrorNegocio(`El pago parcial debe ser mayor que 0 y menor que L. ${neto.toFixed(2)}`);
  return { modo, pagado: monto, pendiente: redondear(neto - monto) };
}

async function nombreCliente(tx, clienteID) {
  const c = await tx.cliente.findUnique({ where: { clienteID: Number(clienteID) }, select: { clienteNombre: true, clienteApellido: true } });
  return [c?.clienteNombre, c?.clienteApellido].filter(Boolean).join(" ");
}

/** Efectivo que hay en la caja chica: último saldo inicial más las entradas y salidas desde entonces (igual que el saldo que muestra la pantalla). */
export async function saldoCaja(tx) {
  const [r] = await tx.$queryRaw`
    SELECT COALESCE((SELECT monto FROM caja_chica WHERE tipo = 'Saldo Inicial' AND estado <> 'Anulado' ORDER BY fecha DESC, id DESC LIMIT 1), 0)
         + COALESCE((SELECT SUM(CASE tipo WHEN 'Entrada' THEN monto WHEN 'Salida' THEN -monto ELSE 0 END) FROM caja_chica
                     WHERE tipo <> 'Saldo Inicial' AND estado <> 'Anulado' AND fecha >= COALESCE((SELECT fecha FROM caja_chica WHERE tipo = 'Saldo Inicial' AND estado <> 'Anulado' ORDER BY fecha DESC, id DESC LIMIT 1), '1970-01-01')), 0) AS saldo`;
  return redondear(r.saldo);
}

/** Si el pago es mayor que el efectivo de la caja, avisa (409 + saldoInsuficiente); con `confirmado` el usuario decidió seguir. */
export async function avisarSaldo(tx, monto, confirmado) {
  if (confirmado || !(monto > 0)) return;
  const saldo = await saldoCaja(tx);
  if (monto > saldo) {
    throw new ErrorNegocio(`La caja chica tiene L. ${saldo.toFixed(2)} y el pago es de L. ${monto.toFixed(2)}.`, 409, { saldoInsuficiente: true, saldo, monto });
  }
}

/** Salida de caja chica por lo que se le paga al cliente de esta compra. */
export async function salidaPorCompra(tx, compra, monto, usuarioId, concepto = "Compra directa") {
  if (!(monto > 0)) return null;
  return tx.caja_chica.create({
    data: {
      descripcion: `${concepto} #${compra.compraId} - ${await nombreCliente(tx, compra.clienteID)}`.slice(0, 255),
      monto,
      tipo: "Salida",
      usuarioId,
      compraId: compra.compraId,
    },
  });
}

/** Paga (todo o una parte) lo que quedó pendiente de una compra: genera la salida de caja y baja el pendiente. */
export async function pagarPendiente(tx, compraId, monto, usuarioId, confirmarSinSaldo = false) {
  const [fila] = await tx.$queryRaw`SELECT compraId, clienteID, compraMovimiento, compraPendiente FROM compra WHERE compraId = ${Number(compraId)} FOR UPDATE`;
  if (!fila) throw new ErrorNegocio("Compra no encontrada", 404);
  const pendiente = redondear(fila.compraPendiente);
  if (fila.compraMovimiento !== "Entrada" || !(pendiente > 0)) throw new ErrorNegocio("Esta compra no tiene pago pendiente");
  const pagar = monto === undefined || monto === null || monto === "" ? pendiente : redondear(monto);
  if (!(pagar > 0) || pagar > pendiente) throw new ErrorNegocio(`El pago debe ser mayor que 0 y no pasar de L. ${pendiente.toFixed(2)}`);
  await avisarSaldo(tx, pagar, confirmarSinSaldo);
  const mov = await salidaPorCompra(tx, fila, pagar, usuarioId, "Pago pendiente de compra directa");
  await tx.$executeRaw`UPDATE compra SET compraPendiente = ${redondear(pendiente - pagar)} WHERE compraId = ${Number(compraId)}`;
  return mov;
}

/** Al anular una compra: lo que ya salió de caja vuelve como Entrada (queda el historial) y el pendiente se cancela. */
export async function revertirCajaDeCompra(tx, compraId, usuarioId) {
  const [{ pagado }] = await tx.$queryRaw`SELECT COALESCE(SUM(monto), 0) pagado FROM caja_chica WHERE compraId = ${Number(compraId)} AND tipo = 'Salida' AND estado <> 'Anulado'`;
  const monto = redondear(pagado);
  if (monto > 0) {
    await tx.caja_chica.create({
      data: { descripcion: `Anulación de compra directa #${compraId}`, monto, tipo: "Entrada", usuarioId, compraId: Number(compraId) },
    });
  }
  await tx.$executeRaw`UPDATE compra SET compraPendiente = 0 WHERE compraId = ${Number(compraId)}`;
}

/** ¿La compra ya tiene dinero de caja chica (pagado o pendiente)? Entonces no se cambian su total, abono ni cliente. */
export async function tieneCaja(tx, compraId) {
  const [{ n }] = await tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE compraId = ${Number(compraId)}) + (SELECT COUNT(*) FROM compra WHERE compraId = ${Number(compraId)} AND compraPendiente > 0) n`;
  return Number(n) > 0;
}
