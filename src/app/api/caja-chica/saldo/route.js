import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError } from "@/lib/inventarioMov";
import { saldoCaja } from "@/lib/cajaCompra";

// Efectivo que hay hoy en la caja chica: las pantallas lo consultan para avisar antes de un pago que no alcanza.
export async function GET(req) {
  const session = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES", "AUDITORES"]);
  if (session instanceof Response) return session;
  try {
    return NextResponse.json({ saldo: await saldoCaja(prisma) });
  } catch (error) {
    return respuestaError(error, "Error al consultar el saldo de la caja chica");
  }
}
