import { ErrorNegocio } from "@/lib/inventarioMov";

const RUTA = "/private/page/transacciones";
// A qué operación pertenece un movimiento de caja chica y en qué registro se anula
const POR_REFERENCIA = {
  LIQDEPOSITO: { nombre: "liquidación de depósito", donde: "Registros > Liquidaciones de depósito", ruta: `${RUTA}/deposito/lipdedeposito` },
  ENTREGA: { nombre: "entrega de contrato", donde: "Registros > Entregas de contrato", ruta: `${RUTA}/contrato/detallecontrato` },
  LIQSALIDA: { nombre: "liquidación de salida", donde: "Registros > Liquidaciones de salida", ruta: `${RUTA}/salidas/registroliq` },
  ENTREGASALIDA: { nombre: "entrega de contrato de salida", donde: "Registros > Entregas de contrato de salida", ruta: `${RUTA}/contratoSalida/detallecontrato` },
};
const COMPRA = { nombre: "compra directa", donde: "Registros > Compras", ruta: `${RUTA}/compra/vista` };
const VENTA = { nombre: "venta directa", donde: "Registros > Ventas", ruta: `${RUTA}/venta/vista` };

/**
 * Si el movimiento nace de una operación (compra, venta, liquidación, entrega) no se toca desde caja chica:
 * rechaza con el aviso y el destino (ruta + id) para que la pantalla lleve al registro donde se anula.
 */
export async function exigirMovimientoLibre(db, id) {
  const [m] = await db.$queryRaw`SELECT k.compraId, k.referenciaTipo, k.referenciaID, c.compraMovimiento FROM caja_chica k LEFT JOIN compra c ON c.compraId = k.compraId WHERE k.id = ${id}`;
  if (!m) return;
  const operacion = m.compraId
    ? { ...(m.compraMovimiento === "Salida" ? VENTA : COMPRA), id: Number(m.compraId) }
    : POR_REFERENCIA[m.referenciaTipo] && m.referenciaID ? { ...POR_REFERENCIA[m.referenciaTipo], id: Number(m.referenciaID) } : null;
  if (!operacion) return;
  throw new ErrorNegocio(
    `No se puede modificar ni eliminar: este movimiento pertenece a la ${operacion.nombre} #${operacion.id}. Si se registró mal, anule la ${operacion.nombre} #${operacion.id} en ${operacion.donde} (la caja recupera lo pagado) y vuelva a registrarla.`,
    400,
    { destino: { ruta: operacion.ruta, id: operacion.id, nombre: operacion.nombre } },
  );
}
