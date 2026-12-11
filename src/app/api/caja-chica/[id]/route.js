import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, respuestaError } from "@/lib/inventarioMov";

// 🟡 Actualizar movimiento
export async function PUT(request, { params }) {
  // 🔹 Validar roles
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  const session = sessionOrResponse;

  try {
    const { id: paramId } = await params;
    const id = parseInt(paramId);
    if (!id) {
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    }

    const [ligado] = await prisma.$queryRaw`SELECT compraId FROM caja_chica WHERE id = ${id}`;
    if (ligado?.compraId) throw new ErrorNegocio(`No se puede modificar ni eliminar: este movimiento pertenece a la compra directa #${ligado.compraId}. Si se registró mal, anule la compra #${ligado.compraId} en Registros > Compras (la caja recupera lo pagado) y vuelva a registrarla.`);
    const [{ estado }] = await prisma.$queryRaw`SELECT estado FROM caja_chica WHERE id = ${id}`;
    if (estado === "Anulado") throw new ErrorNegocio("Un movimiento anulado no se puede modificar");
    const data = await request.json();
    const { descripcion, monto, tipo } = data;

    const updated = await prisma.caja_chica.update({
      where: { id },
      data: {
        descripcion,
        monto,
        tipo,
        usuarioId: session.user.id, // 🔹 Registrar quién actualizó
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error updating caja chica movement:", error);
    return NextResponse.json(
      { error: "Error updating movement" },
      { status: 500 },
    );
  }
}

// 🔴 Anular movimiento: no se borra, queda en la tabla con estado Anulado (y en la bitácora) y deja de contar en el saldo
export async function DELETE(request, { params }) {
  // 🔹 Validar roles
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const { id: paramId } = await params;
    const id = parseInt(paramId);
    if (!id) {
      return NextResponse.json({ error: "ID inválido" }, { status: 400 });
    }

    const [ligado] = await prisma.$queryRaw`SELECT compraId FROM caja_chica WHERE id = ${id}`;
    if (ligado?.compraId) throw new ErrorNegocio(`No se puede modificar ni eliminar: este movimiento pertenece a la compra directa #${ligado.compraId}. Si se registró mal, anule la compra #${ligado.compraId} en Registros > Compras (la caja recupera lo pagado) y vuelva a registrarla.`);
    const mov = await prisma.caja_chica.findUnique({ where: { id }, select: { tipo: true, estado: true } });
    if (!mov) throw new ErrorNegocio("Movimiento no encontrado", 404);
    if (mov.estado === "Anulado") throw new ErrorNegocio("Este movimiento ya está anulado");
    if (mov.tipo === "Saldo Inicial") throw new ErrorNegocio("El saldo inicial lo calcula el sistema con el cierre del día anterior: no se anula. Si el saldo está mal, corrija o anule los movimientos del día que lo originó.");
    await prisma.caja_chica.update({ where: { id }, data: { estado: "Anulado" } });

    return NextResponse.json({ message: "Movimiento anulado" });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error annulling caja chica movement:", error);
    return NextResponse.json(
      { error: "Error al anular el movimiento" },
      { status: 500 },
    );
  }
}
