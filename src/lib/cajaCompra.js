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

// A quién se le paga desde la caja chica: la compra directa, la liquidación de un depósito o la entrega de un contrato.
// El movimiento de caja guarda compraId (compras) o referenciaTipo + referenciaID (las otras); lo que falta pagar vive en la propia operación.
export const ETIQUETA_PAGO = { COMPRA: "compra directa", LIQDEPOSITO: "liquidación de depósito", ENTREGA: "entrega de contrato" };
const CONCEPTO = { COMPRA: "Compra directa", LIQDEPOSITO: "Liquidación de depósito", ENTREGA: "Entrega de contrato" };
const refCaja = (tipo, id) => (tipo === "COMPRA" ? { compraId: Number(id) } : { referenciaTipo: tipo, referenciaID: Number(id) });
const tipoValido = (tipo) => {
  if (!ETIQUETA_PAGO[tipo]) throw new ErrorNegocio("Tipo de pago no válido");
  return tipo;
};

/** Salida de caja chica por lo que se le paga al cliente de esa operación. `ref` = { tipo, id, clienteID }. */
export async function salidaPorReferencia(tx, ref, monto, usuarioId, concepto = CONCEPTO[ref.tipo]) {
  if (!(monto > 0)) return null;
  return tx.caja_chica.create({
    data: {
      descripcion: `${concepto} #${ref.id} - ${await nombreCliente(tx, ref.clienteID)}`.slice(0, 255),
      monto,
      tipo: "Salida",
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
  if (tipo === "COMPRA") await tx.$executeRaw`UPDATE compra SET compraPendiente = ${monto} WHERE compraId = ${Number(id)}`;
  else if (tipo === "LIQDEPOSITO") await tx.$executeRaw`UPDATE liqdeposito SET liqPendiente = ${monto} WHERE liqID = ${Number(id)}`;
  else await tx.$executeRaw`UPDATE detallecontrato SET pendiente = ${monto} WHERE detalleID = ${Number(id)}`;
}

/** Guarda lo que falta pagar de una operación recién creada (la compra ya lo recibe al crearse). */
export const guardarPendiente = (tx, tipo, id, monto) => (monto > 0 ? fijarPendiente(tx, tipo, id, monto) : null);

// Bloquea la operación y devuelve { id, clienteID, pendiente, vigente }.
async function operacionPendiente(tx, tipo, id) {
  const n = Number(id);
  const [f] =
    tipo === "COMPRA"
      ? await tx.$queryRaw`SELECT compraId AS id, clienteID, compraPendiente AS pendiente, compraMovimiento = 'Entrada' AS vigente FROM compra WHERE compraId = ${n} FOR UPDATE`
      : tipo === "LIQDEPOSITO"
        ? await tx.$queryRaw`SELECT liqID AS id, liqclienteID AS clienteID, liqPendiente AS pendiente, liqMovimiento = 'Entrada' AS vigente FROM liqdeposito WHERE liqID = ${n} FOR UPDATE`
        : await tx.$queryRaw`SELECT d.detalleID AS id, c.contratoclienteID AS clienteID, d.pendiente, d.tipoMovimiento = 'Entrada' AS vigente FROM detallecontrato d JOIN contrato c ON c.contratoID = d.contratoID WHERE d.detalleID = ${n} FOR UPDATE`;
  return f;
}

/** Paga (todo o una parte) lo que quedó pendiente: genera la salida de caja y baja el pendiente. */
export async function pagarPendiente(tx, tipo, id, monto, usuarioId, confirmarSinSaldo = false) {
  tipoValido(tipo);
  const fila = await operacionPendiente(tx, tipo, id);
  if (!fila) throw new ErrorNegocio("Registro no encontrado", 404);
  const pendiente = redondear(fila.pendiente);
  if (!Number(fila.vigente) || !(pendiente > 0)) throw new ErrorNegocio(`Esta ${ETIQUETA_PAGO[tipo]} no tiene pago pendiente`);
  const pagar = monto === undefined || monto === null || monto === "" ? pendiente : redondear(monto);
  if (!(pagar > 0) || pagar > pendiente) throw new ErrorNegocio(`El pago debe ser mayor que 0 y no pasar de L. ${pendiente.toFixed(2)}`);
  await avisarSaldo(tx, pagar, confirmarSinSaldo);
  const mov = await salidaPorReferencia(tx, { tipo, id: fila.id, clienteID: fila.clienteID }, pagar, usuarioId, `Pago pendiente de ${ETIQUETA_PAGO[tipo]}`);
  await fijarPendiente(tx, tipo, id, redondear(pendiente - pagar));
  return mov;
}

/** Al anular la operación: lo que ya salió de caja vuelve como Entrada (queda el historial) y el pendiente se cancela. */
export async function revertirCaja(tx, tipo, id, usuarioId) {
  tipoValido(tipo);
  const n = Number(id);
  const [{ pagado }] =
    tipo === "COMPRA"
      ? await tx.$queryRaw`SELECT COALESCE(SUM(monto), 0) pagado FROM caja_chica WHERE compraId = ${n} AND tipo = 'Salida' AND estado <> 'Anulado'`
      : await tx.$queryRaw`SELECT COALESCE(SUM(monto), 0) pagado FROM caja_chica WHERE referenciaTipo = ${tipo} AND referenciaID = ${n} AND tipo = 'Salida' AND estado <> 'Anulado'`;
  const monto = redondear(pagado);
  if (monto > 0) {
    await tx.caja_chica.create({
      data: { descripcion: `Anulación de ${ETIQUETA_PAGO[tipo]} #${n}`, monto, tipo: "Entrada", usuarioId, ...refCaja(tipo, n) },
    });
  }
  await fijarPendiente(tx, tipo, n, 0);
}
export const revertirCajaDeCompra = (tx, compraId, usuarioId) => revertirCaja(tx, "COMPRA", compraId, usuarioId);

/** ¿La operación ya tiene dinero de caja chica (pagado o pendiente)? Entonces no se cambian su total, abono ni cliente. */
export async function tieneCaja(tx, id, tipo = "COMPRA") {
  tipoValido(tipo);
  const n = Number(id);
  const [{ n: c }] =
    tipo === "COMPRA"
      ? await tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE compraId = ${n}) + (SELECT COUNT(*) FROM compra WHERE compraId = ${n} AND compraPendiente > 0) n`
      : tipo === "LIQDEPOSITO"
        ? await tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'LIQDEPOSITO' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM liqdeposito WHERE liqID = ${n} AND liqPendiente > 0) n`
        : await tx.$queryRaw`SELECT (SELECT COUNT(*) FROM caja_chica WHERE referenciaTipo = 'ENTREGA' AND referenciaID = ${n}) + (SELECT COUNT(*) FROM detallecontrato WHERE detalleID = ${n} AND pendiente > 0) n`;
  return Number(c) > 0;
}

/** Todo lo que falta pagar desde la caja chica: compras, liquidaciones y entregas, de la más antigua a la más nueva. */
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
  const con = (tipo) => (f) => ({ tipo, id: Number(f.id), fecha: f.fecha, total: Number(f.total), pendiente: Number(f.pendiente), cliente: f.cliente });
  return [...compras.map(con("COMPRA")), ...liqs.map(con("LIQDEPOSITO")), ...entregas.map(con("ENTREGA"))].sort(
    (a, b) => new Date(a.fecha) - new Date(b.fecha) || a.id - b.id,
  );
}
