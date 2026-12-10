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

// 🔴 Eliminar movimiento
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
    await prisma.caja_chica.delete({
      where: { id },
    });

    return NextResponse.json({ message: "Movimiento eliminado" });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error deleting caja chica movement:", error);
    return NextResponse.json(
      { error: "Error deleting movement" },
      { status: 500 },
    );
  }
}
