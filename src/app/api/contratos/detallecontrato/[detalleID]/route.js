import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { NextResponse } from "next/server";
import { oroDesdeLibras } from "@/lib/calculoCafe";
import { exigirSinClasificar } from "@/lib/lotes";
import { anularAbonos } from "@/lib/abonoDeuda";
import { revertirCaja, tieneCaja } from "@/lib/cajaCompra";
import {
  ErrorNegocio,
  bloquearContrato,
  esAnulado,
  moverInventario,
  movimientoOriginal,
  pesoMov,
  redondear,
  respuestaError, TX_ESPERA } from "@/lib/inventarioMov";

export async function DELETE(req, { params }) {
  const sessionOrResponse = await checkRole(req, ["ADMIN", "GERENCIA"]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const detalleID = Number((await params).detalleID);
    if (!detalleID) {
      return Response.json({ error: "ID inválido" }, { status: 400 });
    }

    const esEntrada = await prisma.$transaction(async (tx) => {
      const registro = await tx.detallecontrato.findUnique({
        where: { detalleID },
        include: { contrato: { select: { contratoTipoCafe: true } } },
      });
      if (!registro) throw new ErrorNegocio("Registro no encontrado", 404);
      if (esAnulado(registro.tipoMovimiento)) throw new ErrorNegocio("La entrega ya está anulada");

      const ref = `EntregaContrato #${detalleID}`;
      const movimiento = await movimientoOriginal(tx, [ref]);
      if (!movimiento) throw new ErrorNegocio("Movimiento de inventario no encontrado", 404);

      // Las modificaciones de la entrega dejaron movimientos "Ajuste": se anulan junto al original
      const ajustes = await tx.movimientoinventario.findMany({
        where: { referenciaTipo: ref, tipoMovimiento: "Ajuste" },
      });
      const entrada = movimiento.tipoMovimiento === "Entrada";
      if (entrada) await exigirSinClasificar(tx, movimiento.movimientoID);
      const total = redondear(
        Number(movimiento.cantidadQQ) + ajustes.reduce((a, m) => a + Number(m.cantidadQQ), 0),
      );

      // Anular una entrada resta del inventario; anular una salida lo devuelve
      const lbTotal = movimiento.pesoBrutoLb != null
        ? redondear(Number(movimiento.pesoBrutoLb) + ajustes.reduce((a, m) => a + Number(m.pesoBrutoLb ?? 0), 0))
        : undefined;
      await moverInventario(
        tx,
        registro.contrato.contratoTipoCafe,
        entrada ? -total : total,
        0,
        lbTotal === undefined ? undefined : entrada ? -lbTotal : lbTotal,
      );

      await tx.movimientoinventario.updateMany({
        where: { movimientoID: { in: [movimiento.movimientoID, ...ajustes.map((a) => a.movimientoID)] } },
        data: {
          tipoMovimiento: "Anulado",
          nota: `${entrada ? "EntregaContrato" : "Contrato"} anulada #${detalleID}`,
        },
      });
      await tx.detallecontrato.update({ where: { detalleID }, data: { tipoMovimiento: "Anulado" } });
      // los abonos a deuda se anulan y lo que salió de caja vuelve como Entrada
      await anularAbonos(tx, { detalleID });
      await revertirCaja(tx, "ENTREGA", detalleID, sessionOrResponse.user.id);

      // Si el contrato estaba Liquidado y con esta anulación vuelve a tener saldo, queda Pendiente
      const contrato = await tx.contrato.findUnique({ where: { contratoID: registro.contratoID } });
      if (contrato && contrato.estado === "Liquidado") {
        const agregado = await tx.detallecontrato.aggregate({
          _sum: { cantidadQQ: true },
          where: { contratoID: registro.contratoID, tipoMovimiento: { notIn: ["ANULADO", "Anulado", "anulado"] } }, // campo sin NULL: noAnulado no aplica
        });
        if (Number(agregado._sum.cantidadQQ ?? 0) < Number(contrato.contratoCantidadQQ)) {
          await tx.contrato.update({ where: { contratoID: registro.contratoID }, data: { estado: "Pendiente" } });
        }
      }
      return entrada;
    }, TX_ESPERA);

    return Response.json({ message: `${esEntrada ? "Entrega" : "Contrato"} anulada correctamente` });
  } catch (error) {
    return respuestaError(error, "Error interno al anular el registro");
  }
}

export async function GET(req, context) {
  const sessionOrResponse = await checkRole(req, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);

  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const { detalleID } = await context.params;

    const detalle = await prisma.detallecontrato.findUnique({
      where: { detalleID: parseInt(detalleID) },
      include: {
        contrato: {
          include: {
            cliente: {
              select: {
                clienteID: true,
                clienteNombre: true,
                clienteApellido: true,
              },
            },
            producto: {
              select: {
                productID: true,
                productName: true,
                tara: true,
                descuento: true,
                factorOro: true,
              },
            },
          },
        },
      },
    });

    if (!detalle) {
      return NextResponse.json(
        { error: "Detalle no encontrado" },
        { status: 404 },
      );
    }

    // Estructura plana para el frontend
    const response = {
      detalleID: detalle.detalleID,
      cantidadQQ: detalle.cantidadQQ,
      precioQQ: detalle.precioQQ,
      observaciones: detalle.observaciones,
      pesoBrutoLb: detalle.pesoEstimado ? null : detalle.pesoBrutoLb, // las libras estimadas no se muestran: hay que digitar las reales
      totalSacos: detalle.totalSacos,
      contratoID: detalle.contrato.contratoID,
      contratoTipoCafe: detalle.contrato.contratoTipoCafe,
      cliente:
        detalle.contrato.cliente.clienteNombre +
          " " +
          detalle.contrato.cliente.clienteApellido || null,
      producto: detalle.contrato.producto || null,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error(
      "Error en GET /api/contratos/detallecontrato/[detalleID]:",
      error,
    );
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}

export async function PUT(request, { params }) {
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const detalleID = Number((await params).detalleID);
    if (!detalleID) {
      return Response.json({ error: "ID de entrega inválido" }, { status: 400 });
    }

    // El oro no se digita: sale de la fórmula del producto con el peso bruto y los sacos
    const { contratoID, observaciones, pesoBrutoLb, totalSacos } = await request.json();

    if (!contratoID || observaciones === undefined) {
      return Response.json({ error: "Faltan datos obligatorios" }, { status: 400 });
    }

    // El contrato es el de la entrega, no el que mande el cliente.
    const leida = await prisma.detallecontrato.findUnique({
      where: { detalleID },
      select: { contratoID: true, totalSacos: true, contrato: { select: { contratoTipoCafe: true } } },
    });
    if (!leida) return Response.json({ error: "No se encontró la entrega a modificar" }, { status: 404 });
    const idContrato = leida.contratoID;
    const producto = await prisma.producto.findUnique({ where: { productID: leida.contrato.contratoTipoCafe } });
    const calc = oroDesdeLibras(producto, pesoBrutoLb, totalSacos ?? leida.totalSacos);
    if (!calc) return Response.json({ error: "Peso bruto obligatorio y, si el producto usa sacos, el total de sacos" }, { status: 400 });
    const cantidadNueva = calc.oro;

    const resultado = await prisma.$transaction(async (tx) => {
      // Lo primero es bloquear el contrato: dos ediciones o entregas simultáneas se atienden una tras otra.
      // Cualquier lectura previa dentro de la transacción fijaría una foto vieja de los datos (REPEATABLE READ).
      const totalEntregado = await bloquearContrato(tx, "contrato", idContrato, detalleID);
      const entregaOriginal = await tx.detallecontrato.findUnique({ where: { detalleID } });
      if (esAnulado(entregaOriginal.tipoMovimiento)) {
        throw new ErrorNegocio("No se puede modificar una entrega anulada");
      }
      if (Number(entregaOriginal.cantidadQQ) !== cantidadNueva && (await tieneCaja(tx, detalleID, "ENTREGA"))) {
        throw new ErrorNegocio("Esta entrega ya tiene movimientos en la caja chica; anúlela y regístrela de nuevo para cambiar la cantidad.");
      }

      const contrato = await tx.contrato.findUnique({ where: { contratoID: idContrato } });
      if (!contrato) throw new ErrorNegocio("No se encontró el contrato asociado");
      if (esAnulado(contrato.estado) || esAnulado(contrato.contratoMovimiento)) {
        throw new ErrorNegocio("El contrato está ANULADO y no se pueden modificar entregas.", 403);
      }

      // Saldo disponible del contrato (sin contar esta entrega)
      const contratoCantidadQQ = Number(contrato.contratoCantidadQQ);
      const saldoDisponible = contratoCantidadQQ - totalEntregado;

      if (cantidadNueva > saldoDisponible) {
        throw new ErrorNegocio(
          `La cantidad actualizada (${cantidadNueva}) supera el saldo disponible (${saldoDisponible}).`,
        );
      }

      const movOriginal = await movimientoOriginal(tx, [`EntregaContrato #${detalleID}`]);
      if (redondear(cantidadNueva - Number(entregaOriginal.cantidadQQ)) !== 0) await exigirSinClasificar(tx, movOriginal?.movimientoID);
      const sacos = Number(entregaOriginal.totalSacos ?? movOriginal?.cantidadSacos ?? 0); // los sacos guardados en la entrega; si es una entrega vieja sin dato, los del movimiento

      const entregaActualizada = await tx.detallecontrato.update({
        where: { detalleID },
        data: {
          cantidadQQ: cantidadNueva, observaciones: observaciones || null, fecha: new Date(),
          pesoBrutoLb: Number(pesoBrutoLb),
          pesoEstimado: false,
          totalSacos: calc.usaSacos ? calc.sacos : entregaOriginal.totalSacos,
        },
      });

      const diferenciaQQ = redondear(cantidadNueva - Number(entregaOriginal.cantidadQQ));
      // libras antes y después (reales si están guardadas, si no estimadas desde el oro); los sacos son los del movimiento original
      const antes = await pesoMov(tx, contrato.contratoTipoCafe, entregaOriginal.cantidadQQ, sacos, entregaOriginal.pesoBrutoLb);
      const despues = await pesoMov(tx, contrato.contratoTipoCafe, cantidadNueva, sacos, entregaActualizada.pesoBrutoLb);
      const diferenciaLb = redondear(despues.pesoBrutoLb - antes.pesoBrutoLb);
      const inventarioCliente = await moverInventario(tx, contrato.contratoTipoCafe, diferenciaQQ, 0, diferenciaLb);

      if (diferenciaQQ !== 0 || diferenciaLb !== 0) {
        await tx.movimientoinventario.create({
          data: {
            inventarioClienteID: inventarioCliente.inventarioClienteID,
            tipoMovimiento: "Ajuste",
            referenciaTipo: `EntregaContrato #${detalleID}`,
            referenciaID: detalleID,
            cantidadQQ: diferenciaQQ,
            pesoBrutoLb: diferenciaLb,
            pesoEstimado: entregaActualizada.pesoEstimado,
            nota: "Ajuste por modificación de entrega",
          },
        });
      }

      const nuevoTotalEntregado = totalEntregado + cantidadNueva;
      // Liquidado si se completó el contrato; Pendiente si al bajar la cantidad vuelve a tener saldo
      const estadoContrato = nuevoTotalEntregado >= contratoCantidadQQ ? "Liquidado" : "Pendiente";
      await tx.contrato.update({
        where: { contratoID: idContrato },
        data: { estado: estadoContrato },
      });

      return {
        message: "Entrega actualizada correctamente",
        entregaActualizada,
        estadoContrato,
        saldoRestante: contratoCantidadQQ - nuevoTotalEntregado,
      };
    }, TX_ESPERA);

    return Response.json(resultado);
  } catch (error) {
    return respuestaError(error, "Error al actualizar entrega");
  }
}
