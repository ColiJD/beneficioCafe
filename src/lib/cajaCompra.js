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

/**
 * Efectivo que hay en la caja chica (misma regla que la pantalla): todos los saldos iniciales del día del último saldo
 * inicial, más las entradas y salidas desde el comienzo de ese día (el día de caja empieza a las 6:00 UTC); sin anulados.
 */
export async function saldoCaja(tx) {
  const [r] = await tx.$queryRaw`
    SELECT COALESCE(SUM(CASE
             WHEN c.tipo = 'Saldo Inicial' THEN IF(c.fecha < DATE_ADD(i.ini, INTERVAL 1 DAY), c.monto, 0)
             WHEN c.tipo = 'Entrada' THEN c.monto
             WHEN c.tipo = 'Salida' THEN -c.monto
             ELSE 0 END), 0) AS saldo
    FROM caja_chica c
    JOIN (SELECT COALESCE(DATE_ADD(DATE(DATE_SUB(MAX(fecha), INTERVAL 6 HOUR)), INTERVAL 6 HOUR), '1970-01-01') AS ini
          FROM caja_chica WHERE tipo = 'Saldo Inicial' AND estado <> 'Anulado') i
    WHERE c.estado <> 'Anulado' AND c.fecha >= i.ini`;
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

// Movimientos de la caja chica con un cliente o comprador. Se PAGA al cliente en compras directas, liquidaciones de depósito y
// entregas de contrato (sale dinero); se COBRA al comprador en ventas, liquidaciones de salida y entregas de contrato de salida (entra).
// El movimiento de caja guarda compraId (compras y ventas) o referenciaTipo + referenciaID (las demás); lo que falta pagar o cobrar
// vive en la propia operación.
export const ETIQUETA_PAGO = {
  COMPRA: "compra directa",
  LIQDEPOSITO: "liquidación de depósito",
  ENTREGA: "entrega de contrato",
  VENTA: "venta directa",
  LIQSALIDA: "liquidación de salida",
  ENTREGASALIDA: "entrega de contrato de salida",
};
const CONCEPTO = {
  COMPRA: "Compra directa",
  LIQDEPOSITO: "Liquidación de depósito",
  ENTREGA: "Entrega de contrato",
  VENTA: "Venta directa",
  LIQSALIDA: "Liquidación de salida",
  ENTREGASALIDA: "Entrega de contrato de salida",
};
const COBROS = ["VENTA", "LIQSALIDA", "ENTREGASALIDA"];
/** ¿Es un cobro a un comprador (entra dinero) y no un pago a un cliente (sale)? */
export const esCobro = (tipo) => COBROS.includes(tipo);
const refCaja = (tipo, id) => (tipo === "COMPRA" || tipo === "VENTA" ? { compraId: Number(id) } : { referenciaTipo: tipo, referenciaID: Number(id) });
const tipoValido = (tipo) => {
  if (!ETIQUETA_PAGO[tipo]) throw new ErrorNegocio("Tipo de pago no válido");
  return tipo;
};

async function nombreComprador(tx, compradorID) {
  const c = await tx.compradores.findUnique({ where: { compradorId: Number(compradorID) }, select: { compradorNombre: true } });
  return c?.compradorNombre ?? "";
}

/**
 * Movimiento de caja chica por lo que se le paga al cliente (Salida) o se le cobra al comprador (Entrada) de esa operación.
 * `ref` = { tipo, id, clienteID } para pagos o { tipo, id, compradorID } para cobros.
 */
export async function salidaPorReferencia(tx, ref, monto, usuarioId, concepto = CONCEPTO[ref.tipo]) {
  if (!(monto > 0)) return null;
  const nombre = esCobro(ref.tipo) ? await nombreComprador(tx, ref.compradorID) : await nombreCliente(tx, ref.clienteID);
  return tx.caja_chica.create({
    data: {
      descripcion: `${concepto} #${ref.id} - ${nombre}`.slice(0, 255),
      monto,
      tipo: esCobro(ref.tipo) ? "Entrada" : "Salida",
      usuarioId,
      ...refCaja(ref.tipo, ref.id),
    },
  });
}

/** Salida de caja chica por lo que se le paga al cliente de esta compra. */
export const salidaPorCompra = (tx, compra, monto, usuarioId, concepto = "Compra directa") =>
  salidaPorReferencia(tx, { tipo: "COMPRA", id: compra.compraId, clienteID: compra.clienteID }, monto, usuarioId, concepto);

/** Deja el pendiente de la operación en ese monto. */
async function fijarPendiente(tx, tipo, id, monto) {
  const n = Number(id);
  if (tipo === "COMPRA" || tipo === "VENTA") await tx.$executeRaw`UPDATE compra SET compraPendiente = ${monto} WHERE compraId = ${n}`;
  else if (tipo === "LIQDEPOSITO") await tx.$executeRaw`UPDATE liqdeposito SET liqPendiente = ${monto} WHERE liqID = ${n}`;
  else if (tipo === "ENTREGA") await tx.$executeRaw`UPDATE detallecontrato SET pendiente = ${monto} WHERE detalleID = ${n}`;
  else if (tipo === "LIQSALIDA") await tx.$executeRaw`UPDATE liqsalida SET liqPendiente = ${monto} WHERE liqSalidaID = ${n}`;
  else await tx.$executeRaw`UPDATE detalleContratoSalida SET pendiente = ${monto} WHERE detalleID = ${n}`;
}

/** Guarda lo que falta pagar o cobrar de una operación recién creada (la compra ya lo recibe al crearse). */
export const guardarPendiente = (tx, tipo, id, monto) => (monto > 0 ? fijarPendiente(tx, tipo, id, monto) : null);

// Bloquea la operación y devuelve { id, clienteID | compradorID, pendiente, vigente }.
async function operacionPendiente(tx, tipo, id) {
  const n = Number(id);
  let q;
  if (tipo === "COMPRA") q = tx.$queryRaw`SELECT compraId AS id, clienteID, compraPendiente AS pendiente, compraMovimiento = 'Entrada' AS vigente FROM compra WHERE compraId = ${n} FOR UPDATE`;
  else if (tipo === "VENTA") q = tx.$queryRaw`SELECT compraId AS id, compradorID, compraPendiente AS pendiente, compraMovimiento = 'Salida' AS vigente FROM compra WHERE compraId = ${n} FOR UPDATE`;
  else if (tipo === "LIQDEPOSITO") q = tx.$queryRaw`SELECT liqID AS id, liqclienteID AS clienteID, liqPendiente AS pendiente, liqMovimiento = 'Entrada' AS vigente FROM liqdeposito WHERE liqID = ${n} FOR UPDATE`;
  else if (tipo === "ENTREGA") q = tx.$queryRaw`SELECT d.detalleID AS id, c.contratoclienteID AS clienteID, d.pendiente, d.tipoMovimiento = 'Entrada' AS vigente FROM detallecontrato d JOIN contrato c ON c.contratoID = d.contratoID WHERE d.detalleID = ${n} FOR UPDATE`;
  else if (tipo === "LIQSALIDA") q = tx.$queryRaw`SELECT liqSalidaID AS id, compradorID, liqPendiente AS pendiente, liqMovimiento = 'Salida' AS vigente FROM liqsalida WHERE liqSalidaID = ${n} FOR UPDATE`;
  else q = tx.$queryRaw`SELECT d.detalleID AS id, c.compradorID, d.pendiente, d.tipoMovimiento = 'Salida' AS vigente FROM detalleContratoSalida d JOIN contratoSalida c ON c.contratoID = d.contratoID WHERE d.detalleID = ${n} FOR UPDATE`;
  return (await q)[0];
}

/** Paga al cliente (sale de caja) o cobra al comprador (entra a caja) todo o una parte de lo pendiente, y baja el pendiente. */
export async function pagarPendiente(tx, tipo, id, monto, usuarioId, confirmarSinSaldo = false) {
  tipoValido(tipo);
  const fila = await operacionPendiente(tx, tipo, id);
  if (!fila) throw new ErrorNegocio("Registro no encontrado", 404);
  const pendiente = redondear(fila.pendiente);
  if (!Number(fila.vigente) || !(pendiente > 0)) throw new ErrorNegocio(`Esta ${ETIQUETA_PAGO[tipo]} no tiene ${esCobro(tipo) ? "cobro" : "pago"} pendiente`);
  const pagar = monto === undefined || monto === null || monto === "" ? pendiente : redondear(monto);
  if (!(pagar > 0) || pagar > pendiente) throw new ErrorNegocio(`El monto debe ser mayor que 0 y no pasar de L. ${pendiente.toFixed(2)}`);
  if (!esCobro(tipo)) await avisarSaldo(tx, pagar, confirmarSinSaldo); // al cobrar entra dinero: no hay saldo que cuidar
  const ref = { tipo, id: fila.id, clienteID: fila.clienteID, compradorID: fila.compradorID };
  const mov = await salidaPorReferencia(tx, ref, pagar, usuarioId, `${esCobro(tipo) ? "Cobro" : "Pago"} pendiente de ${ETIQUETA_PAGO[tipo]}`);
  await fijarPendiente(tx, tipo, id, redondear(pendiente - pagar));
  return mov;
}

/** Al anular la operación: lo que ya movió la caja se devuelve con el movimiento contrario (queda el historial) y el pendiente se cancela. */
export async function revertirCaja(tx, tipo, id, usuarioId) {
  tipoValido(tipo);
  const n = Number(id);
  const original = esCobro(tipo) ? "Entrada" : "Salida";
  const [{ movido }] =
    tipo === "COMPRA" || tipo === "VENTA"
      ? await tx.$queryRaw`SELECT COALESCE(SUM(monto), 0) movido FROM caja_chica WHERE compraId = ${n} AND tipo = ${original} AND estado <> 'Anulado'`
      : await tx.$queryRaw`SELECT COALESCE(SUM(monto), 0) movido FROM caja_chica WHERE referenciaTipo = ${tipo} AND referenciaID = ${n} AND tipo = ${original} AND estado <> 'Anulado'`;
  const monto = redondear(movido);
  if (monto > 0) {
    await tx.caja_chica.create({
      data: { descripcion: `Anulación de ${ETIQUETA_PAGO[tipo]} #${n}`, monto, tipo: esCobro(tipo) ? "Salida" : "Entrada", usuarioId, ...refCaja(tipo, n) },
    });
  }
  await fijarPendiente(tx, tipo, n, 0);
}
/** Anula una compra o una venta (comparten tabla); `movimiento` es el que tenía antes de anularse: Entrada = compra, Salida = venta. */
export const revertirCajaDeCompra = (tx, compraId, usuarioId, movimiento) =>
  revertirCaja(tx, movimiento === "Salida" ? "VENTA" : "COMPRA", compraId, usuarioId);

/** ¿La operación ya tiene dinero de caja chica (movido o pendiente)? Entonces no se cambian su total, abono ni cliente. */
export async function tieneCaja(tx, id, tipo = "COMPRA") {
  tipoValido(tipo);
  const n = Number(id);
  let q;
  if (tipo === "COMPRA" || tipo === "VENTA") q = tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE compraId = ${n}) + (SELECT COUNT(*) FROM compra WHERE compraId = ${n} AND compraPendiente > 0) n`;
  else if (tipo === "LIQDEPOSITO") q = tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'LIQDEPOSITO' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM liqdeposito WHERE liqID = ${n} AND liqPendiente > 0) n`;
  else if (tipo === "ENTREGA") q = tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'ENTREGA' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM detallecontrato WHERE detalleID = ${n} AND pendiente > 0) n`;
  else if (tipo === "LIQSALIDA") q = tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'LIQSALIDA' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM liqsalida WHERE liqSalidaID = ${n} AND liqPendiente > 0) n`;
  else q = tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'ENTREGASALIDA' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM detalleContratoSalida WHERE detalleID = ${n} AND pendiente > 0) n`;
  return Number((await q)[0].n) > 0;
}

/** Todo lo que falta pagar o cobrar desde la caja chica, de lo más antiguo a lo más nuevo. `cobrar` marca los cobros a compradores. */
export async function listarPendientes(db) {
  const compras = await db.$queryRaw`
    SELECT c.compraId AS id, c.compraFecha AS fecha, c.compraTotal AS total, c.compraPendiente AS pendiente,
           TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente
    FROM compra c LEFT JOIN cliente cl ON cl.clienteID = c.clienteID
    WHERE c.compraMovimiento = 'Entrada' AND c.compraPendiente > 0`;
  const liqs = await db.$queryRaw`
    SELECT l.liqID AS id, l.liqFecha AS fecha, l.liqTotalLps AS total, l.liqPendiente AS pendiente,
           TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente
    FROM liqdeposito l LEFT JOIN cliente cl ON cl.clienteID = l.liqclienteID
    WHERE l.liqMovimiento = 'Entrada' AND l.liqPendiente > 0`;
  const entregas = await db.$queryRaw`
    SELECT d.detalleID AS id, d.fecha AS fecha, ROUND(d.cantidadQQ * d.precioQQ, 2) AS total, d.pendiente AS pendiente,
           TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente
    FROM detallecontrato d JOIN contrato c ON c.contratoID = d.contratoID LEFT JOIN cliente cl ON cl.clienteID = c.contratoclienteID
    WHERE d.tipoMovimiento = 'Entrada' AND d.pendiente > 0`;
  const ventas = await db.$queryRaw`
    SELECT c.compraId AS id, c.compraFecha AS fecha, c.compraTotal AS total, c.compraPendiente AS pendiente, co.compradorNombre AS cliente
    FROM compra c LEFT JOIN compradores co ON co.compradorId = c.compradorID
    WHERE c.compraMovimiento = 'Salida' AND c.compraPendiente > 0`;
  const liqsSalida = await db.$queryRaw`
    SELECT l.liqSalidaID AS id, l.liqFecha AS fecha, l.liqTotalLps AS total, l.liqPendiente AS pendiente, co.compradorNombre AS cliente
    FROM liqsalida l LEFT JOIN compradores co ON co.compradorId = l.compradorID
    WHERE l.liqMovimiento = 'Salida' AND l.liqPendiente > 0`;
  const entregasSalida = await db.$queryRaw`
    SELECT d.detalleID AS id, d.fecha AS fecha, ROUND(d.cantidadQQ * d.precioQQ, 2) AS total, d.pendiente AS pendiente, co.compradorNombre AS cliente
    FROM detalleContratoSalida d JOIN contratoSalida c ON c.contratoID = d.contratoID LEFT JOIN compradores co ON co.compradorId = c.compradorID
    WHERE d.tipoMovimiento = 'Salida' AND d.pendiente > 0`;
  const con = (tipo) => (f) => ({ tipo, cobrar: esCobro(tipo), id: Number(f.id), fecha: f.fecha, total: Number(f.total), pendiente: Number(f.pendiente), cliente: f.cliente });
  return [
    ...compras.map(con("COMPRA")),
    ...liqs.map(con("LIQDEPOSITO")),
    ...entregas.map(con("ENTREGA")),
    ...ventas.map(con("VENTA")),
    ...liqsSalida.map(con("LIQSALIDA")),
    ...entregasSalida.map(con("ENTREGASALIDA")),
  ].sort((a, b) => new Date(a.fecha) - new Date(b.fecha) || a.id - b.id);
}
