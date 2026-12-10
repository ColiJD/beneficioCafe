import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError } from "@/lib/inventarioMov";

// Compras directas con pago pendiente: lo que falta pagarle al cliente desde la caja chica.
export async function GET(req) {
  const session = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (session instanceof Response) return session;
  try {
    const filas = await prisma.$queryRaw`
      SELECT c.compraId, c.compraFecha, c.compraTotal, c.compraPendiente,
             TRIM(CONCAT(COALESCE(cl.clienteNombre, ''), ' ', COALESCE(cl.clienteApellido, ''))) AS cliente
      FROM compra c LEFT JOIN cliente cl ON cl.clienteID = c.clienteID
      WHERE c.compraMovimiento = 'Entrada' AND c.compraPendiente > 0
      ORDER BY c.compraFecha, c.compraId`;
    return NextResponse.json(filas.map((f) => ({ ...f, compraTotal: Number(f.compraTotal), compraPendiente: Number(f.compraPendiente) })));
  } catch (error) {
    return respuestaError(error, "Error al cargar los pagos pendientes");
  }
}
