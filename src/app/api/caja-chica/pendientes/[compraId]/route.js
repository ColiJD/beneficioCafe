import { unaSolaVez } from "@/lib/unaSolaVez";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { pagarPendiente } from "@/lib/cajaCompra";

// Paga lo pendiente de una operación (todo, o el `monto` si es un pago parcial): sale de la caja chica de hoy.
// El segmento de la ruta es el id de la operación; `tipo` (COMPRA | LIQDEPOSITO | ENTREGA) va en el cuerpo y por defecto es COMPRA.
async function crearRegistro(req, { params }) {
  const session = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (session instanceof Response) return session;
  try {
    const id = Number((await params).compraId);
    if (!id) return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    const { tipo = "COMPRA", monto, confirmarSinSaldo, enCaja } = await req.json().catch(() => ({}));
    const mov = await prisma.$transaction((tx) => pagarPendiente(tx, tipo, id, monto, session.user.id, confirmarSinSaldo === true, enCaja !== false), TX_ESPERA);
    return NextResponse.json(mov, { status: 201 });
  } catch (error) {
    return respuestaError(error, "Error al registrar el pago");
  }
}

export const POST = unaSolaVez(crearRegistro);
