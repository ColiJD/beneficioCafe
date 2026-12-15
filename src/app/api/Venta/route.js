import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { Prisma } from "@prisma/client";
import { descontarLotes, trazabilidadActiva } from "@/lib/lotes";
import { moverInventario, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { bloquearDeudasComprador } from "@/lib/abonoDeuda";
import { registrarCobro, revisarCobro } from "@/lib/cobroSalida";
async function crearRegistro(request) {
  // 1️⃣ Verificar roles
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    // 2️⃣ Obtener datos del body
    const body = await request.json();
    const {
      compradorID,
      compraTipoCafe,
      compraCantidadQQ,
      compraTotalSacos,
      compraPesoBrutoLb,
      compraPrecioQQ,
      compraTotal,
      compraDescripcion,
      compraMovimiento,
      lotes,
    } = body;

    // 3️⃣ Validar campos obligatorios y convertir a números
    const cantidadQQ = parseFloat(compraCantidadQQ);
    const precioQQ = parseFloat(compraPrecioQQ);
    const totalCompra = compraTotal ? parseFloat(compraTotal) : 0;
    const totalSacos = compraTotalSacos ? parseFloat(compraTotalSacos) : 0; // Solo para guardar en compra

    if (
      !compradorID ||
      !compraTipoCafe ||
      Number.isNaN(cantidadQQ) ||
      Number.isNaN(precioQQ)
    ) {
      return new Response(
        JSON.stringify({ error: "Faltan datos obligatorios o son inválidos" }),
        { status: 400 },
      );
    }

    // 4️⃣ Obtener inventario global
    const inventario = await prisma.inventariocliente.findUnique({
      where: { productoID: Number(compraTipoCafe) },
    });

    const totalQQ = inventario
      ? parseFloat(inventario.cantidadQQ.toString())
      : 0;

    if (totalQQ < cantidadQQ) {
      return new Response(
        JSON.stringify({ error: "Inventario insuficiente" }),
        { status: 400 },
      );
    }

    const conLote = await trazabilidadActiva();
    // Abono a la deuda del comprador y cobro por caja chica (opcionales): permisos y opción de la empresa
    const hayAbono = await revisarCobro(sessionOrResponse.user.id, body);

    // 5️⃣ Ejecutar todo dentro de una transacción
    const resultado = await prisma.$transaction(async (tx) => {
      if (hayAbono) await bloquearDeudasComprador(tx, [compradorID]); // lo primero: dos abonos simultáneos no pueden pasarse del capital
      // 5a️⃣ Registrar la venta
      const registro = await tx.compra.create({
        data: {
          compradorID: Number(compradorID),
          compraFecha: new Date(),
          compraTipoCafe: Number(compraTipoCafe),
          compraCantidadQQ: new Prisma.Decimal(cantidadQQ),
          compraTotalSacos: new Prisma.Decimal(totalSacos),
          compraPesoBrutoLb: Number(compraPesoBrutoLb) > 0 ? Number(compraPesoBrutoLb) : null,
          compraPrecioQQ: new Prisma.Decimal(precioQQ),
          compraTotal: new Prisma.Decimal(totalCompra),
          compraDescripcion: compraDescripcion || "",
          compraEn: "Venta Directa",
          compraMovimiento: compraMovimiento || "",
        },
      });

      // Con trazabilidad, el café sale de lotes clasificados
      if (conLote) await descontarLotes(tx, lotes, compraTipoCafe, cantidadQQ, "VENTA", registro.compraId);

      // 5b️⃣ Descontar del inventario solo si sigue alcanzando (otra venta pudo entrar en paralelo)
      const peso = await pesoMov(tx, compraTipoCafe, cantidadQQ, totalSacos, registro.compraPesoBrutoLb);
      await moverInventario(tx, compraTipoCafe, -cantidadQQ, 0, -peso.pesoBrutoLb);

      // 5c️⃣ Registrar movimiento de inventario
      await tx.movimientoinventario.create({
        data: {
          inventarioClienteID: inventario.inventarioClienteID,
          tipoMovimiento: "Salida",
          referenciaTipo: `Venta directa #${registro.compraId}`,
          referenciaID: registro.compraId,
          cantidadQQ: new Prisma.Decimal(cantidadQQ),
          ...peso,
          nota: `Salida de café por venta a comprador ${compradorID}`,
        },
      });

      // 5d️⃣ Abono a la deuda (no mueve efectivo) y cobro por caja chica de lo que paga el comprador
      const cobro = await registrarCobro(tx, { tipo: "VENTA", id: registro.compraId, compradorID: Number(compradorID), total: totalCompra, body, userId: sessionOrResponse.user.id });
      return { ...registro, ...cobro };
    }, TX_ESPERA);

    return new Response(JSON.stringify(resultado), { status: 201 });
  } catch (error) {
    return respuestaError(error, "Error al registrar la venta");
  }
}

export const POST = unaSolaVez(crearRegistro);
