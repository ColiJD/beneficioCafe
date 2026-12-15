import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { Prisma } from "@prisma/client";
import { tieneCaja } from "@/lib/cajaCompra";
import {
  ErrorNegocio,
  esAnulado,
  moverInventario,
  movimientoOriginal,
  redondear,
  pesoMov,
  respuestaError,
} from "@/lib/inventarioMov";
import { tieneLotes } from "@/lib/lotes";

export async function PUT(request, { params }) {
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const ventaId = Number((await params).id);
    if (!ventaId) return Response.json({ error: "ID inválido" }, { status: 400 });

    const {
      compradorID,
      compraTipoCafe,
      compraCantidadQQ,
      compraTotalSacos,
      compraPesoBrutoLb,
      compraPrecioQQ,
      compraTotal,
      compraDescripcion,
    } = await request.json();

    const cantidadQQNueva = parseFloat(compraCantidadQQ);
    const precioQQ = parseFloat(compraPrecioQQ);
    const totalCompra = parseFloat(compraTotal);

    if (!compradorID || !compraTipoCafe || !(cantidadQQNueva > 0) || Number.isNaN(precioQQ)) {
      return Response.json({ error: "Faltan datos obligatorios o son inválidos" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const ventaExistente = await tx.compra.findUnique({ where: { compraId: ventaId } });
      if (!ventaExistente) throw new ErrorNegocio("Venta no encontrada", 404);
      if (esAnulado(ventaExistente.compraMovimiento)) {
        throw new ErrorNegocio("No se puede modificar un registro anulado");
      }
      if (ventaExistente.compraMovimiento !== "Salida") {
        throw new ErrorNegocio("El registro no es una venta");
      }

      // con dinero en la caja chica (cobrado o por cobrar) no se cambia el comprador ni el total
      if (
        (Number(compradorID) !== Number(ventaExistente.compradorID) || totalCompra !== Number(ventaExistente.compraTotal)) &&
        (await tieneCaja(tx, ventaId, "VENTA"))
      ) {
        throw new ErrorNegocio("Esta venta ya tiene movimientos en la caja chica; anúlela y regístrela de nuevo para cambiar el comprador o el total.");
      }

      const qqAnterior = parseFloat(ventaExistente.compraCantidadQQ);
      const sacosAnterior = parseFloat(ventaExistente.compraTotalSacos) || 0;
      const sacosNuevo = parseFloat(compraTotalSacos);
      const cantidadSacosNueva = Number.isNaN(sacosNuevo) ? sacosAnterior : sacosNuevo;
      const productoNuevo = Number(compraTipoCafe);
      const productoAnterior = Number(ventaExistente.compraTipoCafe);
      if ((await tieneLotes(tx, "VENTA", ventaId)) && (productoNuevo !== productoAnterior || redondear(cantidadQQNueva) !== redondear(qqAnterior))) {
        throw new ErrorNegocio("Esta venta salió de lotes: no se puede cambiar la cantidad ni el café. Anúlela y regístrela de nuevo.");
      }

      const ventaActualizada = await tx.compra.update({
        where: { compraId: ventaId },
        data: {
          compradorID: Number(compradorID),
          compraTipoCafe: productoNuevo,
          compraCantidadQQ: new Prisma.Decimal(cantidadQQNueva),
          compraTotalSacos: new Prisma.Decimal(cantidadSacosNueva),
          // si cambia el oro sin libras nuevas, las libras guardadas ya no corresponden: se borran
          ...(Number(compraPesoBrutoLb) > 0
            ? { compraPesoBrutoLb: Number(compraPesoBrutoLb), compraPesoEstimado: false }
            : cantidadQQNueva !== qqAnterior && { compraPesoBrutoLb: null, compraPesoEstimado: false }),
          compraPrecioQQ: new Prisma.Decimal(precioQQ),
          compraTotal: new Prisma.Decimal(totalCompra),
          compraDescripcion: compraDescripcion || "",
        },
      });

      // Libras del movimiento: las anteriores salen del movimiento guardado; las nuevas, de la venta ya actualizada
      const movimiento = await movimientoOriginal(tx, [`Venta directa #${ventaId}`]);
      const lbAnterior = movimiento?.pesoBrutoLb != null
        ? Number(movimiento.pesoBrutoLb)
        : (await pesoMov(tx, productoAnterior, qqAnterior, sacosAnterior, ventaExistente.compraPesoBrutoLb)).pesoBrutoLb;
      const peso = await pesoMov(tx, productoNuevo, cantidadQQNueva, cantidadSacosNueva, ventaActualizada.compraPesoBrutoLb);

      // Una venta resta del inventario: mismo producto = diferencia; otro producto = devolver el anterior y descontar del nuevo
      let inventario;
      if (productoNuevo === productoAnterior) {
        inventario = await moverInventario(
          tx,
          productoNuevo,
          qqAnterior - cantidadQQNueva,
          sacosAnterior - cantidadSacosNueva,
          lbAnterior - peso.pesoBrutoLb,
        );
      } else {
        await moverInventario(tx, productoAnterior, qqAnterior, sacosAnterior, lbAnterior);
        inventario = await moverInventario(tx, productoNuevo, -cantidadQQNueva, -cantidadSacosNueva, -peso.pesoBrutoLb);
      }

      const datosMov = {
        inventarioClienteID: inventario.inventarioClienteID,
        cantidadQQ: new Prisma.Decimal(cantidadQQNueva),
        cantidadSacos: new Prisma.Decimal(cantidadSacosNueva),
        ...peso,
        nota: `Venta actualizada - comprador ${compradorID}`,
      };
      if (movimiento) {
        await tx.movimientoinventario.update({
          where: { movimientoID: movimiento.movimientoID },
          data: datosMov,
        });
      } else {
        await tx.movimientoinventario.create({
          data: {
            ...datosMov,
            tipoMovimiento: "Salida",
            referenciaTipo: `Venta directa #${ventaId}`,
            referenciaID: ventaId,
          },
        });
      }

      return ventaActualizada;
    });

    return Response.json(updated);
  } catch (error) {
    return respuestaError(error, "Error al actualizar venta");
  }
}
