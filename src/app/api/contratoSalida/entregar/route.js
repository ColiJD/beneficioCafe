import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { truncarDosDecimalesSinRedondear } from "@/lib/calculoCafe";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, bloquearContrato, moverInventario, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { descontarLotes, trazabilidadActiva } from "@/lib/lotes";
import { bloquearDeudasComprador } from "@/lib/abonoDeuda";
import { registrarCobro, revisarCobro } from "@/lib/cobroSalida";

async function crearRegistro(request) {
  // 🔹 Verificar rol usando el request correcto
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const body = await request.json();
    const {
      contratoID,
      clienteID,
      tipoCafe,
      cantidadQQ,
      precioQQ,
      totalSacos,
      pesoBrutoLb,
      descripcion,
      lotes,
    } = body;
    const conLote = await trazabilidadActiva();

    // 1️⃣ Obtener contrato
    const contrato = await prisma.contratoSalida.findUnique({
      where: { contratoID: Number(contratoID) },
    });

    if (!contrato) {
      return Response.json(
        { error: "No se encontró el contrato" },
        { status: 400 },
      );
    }

    // ❌ Bloquear entrega si el contrato está anulado
    if (
      contrato.contratoMovimiento?.toUpperCase() === "ANULADO" ||
      contrato.estado?.toUpperCase() === "ANULADO"
    ) {
      return Response.json(
        {
          error: "Este contrato está ANULADO y no permite registrar entregas.",
        },
        { status: 400 },
      );
    }

    const contratoCantidadQQ = Number(contrato.contratoCantidadQQ);
    const hayAbono = await revisarCobro(sessionOrResponse.user.id, body); // permisos y opción de la empresa

    // 2️⃣ Transacción completa. El saldo del contrato se calcula dentro, con el contrato bloqueado:
    // dos entregas simultáneas del mismo contrato no pueden pasarse de lo pactado.
    const resultado = await prisma.$transaction(async (tx) => {
      if (hayAbono) await bloquearDeudasComprador(tx, [contrato.compradorID]);
      const totalEntregado = await bloquearContrato(tx, "contratoSalida", contratoID);
      const saldoDisponible = contratoCantidadQQ - totalEntregado;

      const cantidadQQNum = truncarDosDecimalesSinRedondear(Number(cantidadQQ));
      const saldoDispNum = truncarDosDecimalesSinRedondear(saldoDisponible);
      if (cantidadQQNum > saldoDispNum) {
        throw new ErrorNegocio(
          `La cantidad a entregar (${cantidadQQNum}) supera el saldo disponible (${saldoDispNum})`,
        );
      }

      // 🔹 Deducción de Inventario (Global por Producto)
      // Buscamos el registro de inventario específico para el tipo de café del contrato
      // Resta solo si el saldo alcanza en ese momento (otra transacción pudo entrar en paralelo)
      const peso = await pesoMov(tx, contrato.contratoTipoCafe || tipoCafe, Number(cantidadQQ), Number(totalSacos) || 0, pesoBrutoLb);
      const inventario = await moverInventario(
        tx,
        contrato.contratoTipoCafe || tipoCafe,
        -Number(cantidadQQ),
        0,
        -peso.pesoBrutoLb,
      );

      // Registrar movimiento de inventario
      await tx.movimientoinventario.create({
        data: {
          inventarioClienteID: inventario.inventarioClienteID,
          tipoMovimiento: "Salida", // Salida física
          referenciaTipo: "Entrega Contrato Salida",
          referenciaID: Number(contratoID), // Enlazamos al Contrato
          cantidadQQ: Number(cantidadQQ),
          ...peso,
          nota: `Entrega de contrato #${contratoID} (Producto: ${
            contrato.contratoTipoCafe || tipoCafe
          })`,
        },
      });

      // a) Crear detalle de entrega
      const detalleEntrega = await tx.detalleContratoSalida.create({
        data: {
          contratoID: Number(contratoID),
          cantidadQQ: Number(cantidadQQ),
          precioQQ: Number(precioQQ),
          tipoMovimiento: "Salida",
          fecha: new Date(),
          observaciones: descripcion || null,
          pesoBrutoLb: Number(pesoBrutoLb) > 0 ? Number(pesoBrutoLb) : null,
          totalSacos: Number(totalSacos) || 0,
        },
      });

      // Con trazabilidad, el café sale de lotes clasificados
      if (conLote) await descontarLotes(tx, lotes, contrato.contratoTipoCafe || tipoCafe, Number(cantidadQQ), "ENTREGA", detalleEntrega.detalleID);

      const nuevoTotalEntregado = totalEntregado + Number(cantidadQQ);
      let estadoContrato = "Pendiente";

      // b) Liquidar contrato si completado
      if (nuevoTotalEntregado >= contratoCantidadQQ) {
        await tx.contratoSalida.update({
          where: { contratoID: Number(contratoID) },
          data: { estado: "Liquidado" },
        });

        estadoContrato = "Liquidado";
      }

      // abono a la deuda del comprador y cobro por caja chica (mismo total que ve el usuario)
      const total = truncarDosDecimalesSinRedondear(Number(cantidadQQ) * Number(precioQQ));
      const cobro = await registrarCobro(tx, { tipo: "ENTREGASALIDA", id: detalleEntrega.detalleID, compradorID: contrato.compradorID, total, body, userId: sessionOrResponse.user.id });

      return {
        ...cobro,
        saldoAntesQQ: truncarDosDecimalesSinRedondear(saldoDisponible),
        cantidadEntregadaQQ: truncarDosDecimalesSinRedondear(
          Number(cantidadQQ),
        ),
        saldoDespuesQQ: truncarDosDecimalesSinRedondear(
          contratoCantidadQQ - nuevoTotalEntregado,
        ),
        estadoContrato,
        detalleEntregaID: detalleEntrega.detalleID,
        saldoDespuesLps: truncarDosDecimalesSinRedondear(
          (contratoCantidadQQ - nuevoTotalEntregado) * Number(precioQQ),
        ),
      };
    }, TX_ESPERA);

    return Response.json(
      {
        message: "Entrega de contrato registrada correctamente",
        ...resultado,
      },
      { status: 201 },
    );
  } catch (error) {
    return respuestaError(error, "Error al registrar la entrega");
  }
}

export const POST = unaSolaVez(crearRegistro);
