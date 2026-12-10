import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { pagarPendiente } from "@/lib/cajaCompra";

// Paga lo pendiente de una compra (todo, o el `monto` si es un pago parcial): sale de la caja chica de hoy.
export async function POST(req, { params }) {
  const session = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (session instanceof Response) return session;
  try {
    const compraId = Number((await params).compraId);
    if (!compraId) return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    const { monto, confirmarSinSaldo } = await req.json().catch(() => ({}));
    const mov = await prisma.$transaction((tx) => pagarPendiente(tx, compraId, monto, session.user.id, confirmarSinSaldo === true), TX_ESPERA);
    return NextResponse.json(mov, { status: 201 });
  } catch (error) {
    return respuestaError(error, "Error al registrar el pago");
  }
}
