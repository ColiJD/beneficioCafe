import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError } from "@/lib/inventarioMov";
import { listarPendientes } from "@/lib/cajaCompra";

// Lo que falta pagarle a los clientes desde la caja chica: compras directas, liquidaciones de depósito y entregas de contrato.
export async function GET(req) {
  const session = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (session instanceof Response) return session;
  try {
    return NextResponse.json(await listarPendientes(prisma));
  } catch (error) {
    return respuestaError(error, "Error al cargar los pagos pendientes");
  }
}
