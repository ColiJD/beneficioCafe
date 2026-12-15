import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { redondear, respuestaError } from "@/lib/inventarioMov";
import { SQL_PENDIENTES, SQL_SECADO_SIN_LOTE } from "@/lib/lotes";

// Cuadre por producto: el inventario debe ser igual a lo que está en lotes clasificados + saldo anterior + ingresos por clasificar.
// Una diferencia distinta de 0 es un movimiento de inventario que no pasó por los lotes (se revisa a mano).
export async function GET(req) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const inv = await prisma.$queryRaw`SELECT ic.productoID, p.productName AS producto, ic.cantidadQQ FROM inventariocliente ic JOIN producto p ON p.productID = ic.productoID`;
    const lotes = await prisma.$queryRaw`
      SELECT productoID, SUM(CASE WHEN origen = 'SALDO_ANTERIOR' THEN 0 ELSE saldoQQ END) AS clasificado, SUM(CASE WHEN origen = 'SALDO_ANTERIOR' THEN saldoQQ ELSE 0 END) AS saldoAnterior
      FROM lote WHERE estado <> 'Anulado' GROUP BY productoID`;
    const pendientes = await prisma.$queryRawUnsafe(`SELECT t.productoID, SUM(t.cantidadQQ - t.clasificadoQQ) AS porClasificar FROM (${SQL_PENDIENTES}) t GROUP BY t.productoID`);
    const secando = await prisma.$queryRawUnsafe(SQL_SECADO_SIN_LOTE);
    const porProducto = (filas, campo) => new Map(filas.map((f) => [Number(f.productoID), Number(f[campo] ?? 0)]));
    const clasificado = porProducto(lotes, "clasificado");
    const anterior = porProducto(lotes, "saldoAnterior");
    const porClasificar = porProducto(pendientes, "porClasificar");
    const enSecado = porProducto(secando, "qq");
    const filas = inv
      .map((i) => {
        const id = Number(i.productoID);
        const inventarioQQ = Number(i.cantidadQQ);
        const enLotes = redondear(clasificado.get(id) ?? 0);
        const saldoAnterior = redondear(anterior.get(id) ?? 0);
        const sinClasificar = redondear((porClasificar.get(id) ?? 0) - (enSecado.get(id) ?? 0));
        return { productoID: id, producto: i.producto, inventarioQQ: redondear(inventarioQQ), enLotes, saldoAnterior, porClasificar: sinClasificar, diferencia: redondear(inventarioQQ - enLotes - saldoAnterior - sinClasificar) };
      })
      .filter((f) => f.inventarioQQ || f.enLotes || f.saldoAnterior || f.porClasificar);
    return Response.json(filas);
  } catch (e) {
    return respuestaError(e, "Error al calcular el cuadre");
  }
}
