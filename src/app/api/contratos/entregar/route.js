import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { truncarDosDecimalesSinRedondear } from "@/lib/calculoCafe";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, bloquearContrato, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { aplicarAbono, bloquearDeudas, moduloDeDeuda, validarAbono } from "@/lib/abonoDeuda";
import { avisarSaldo, guardarPendiente, salidaPorReferencia, validarPagoCaja } from "@/lib/cajaCompra";
import { getPermisos } from "@/lib/permisos";
import { puedeEnModulo } from "@/lib/modulos";
import { getEmpresa } from "@/lib/empresa";
import { opcionActiva, OPCION_CAJA_COMPRAS } from "@/lib/empresa-cliente";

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
    const {
      contratoID,
      clienteID,
      tipoCafe,
      cantidadQQ,
      precioQQ,
      totalSacos,
      pesoBrutoLb,
      descripcion,
      abono,
      abonoTipo,
      pagoCaja,
      pagoMonto,
      confirmarSinSaldo,
    } = await request.json();

    // 1️⃣ Obtener contrato
    const contrato = await prisma.contrato.findUnique({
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

    // Abono a deuda y pago por caja chica (opcionales): permisos y opción de la empresa
    const quiereAbono = validarAbono(abono, abonoTipo, Number.MAX_SAFE_INTEGER);
    const quiereCaja = pagoCaja && pagoCaja !== "NINGUNO";
    const acc = quiereAbono.abono > 0 || quiereCaja ? await getPermisos(sessionOrResponse.user.id) : null;
    if (quiereAbono.abono > 0 && !puedeEnModulo(acc, moduloDeDeuda(quiereAbono.tipo), "crear")) {
      throw new ErrorNegocio("No tiene permiso para abonar a esta deuda.", 403);
    }
    if (quiereCaja) {
      if (!opcionActiva((await getEmpresa()).funciones, OPCION_CAJA_COMPRAS)) throw new ErrorNegocio("La empresa no tiene activado el pago por caja chica.", 403);
      if (!puedeEnModulo(acc, "caja-chica", "crear")) throw new ErrorNegocio("No tiene permiso para registrar en la caja chica.", 403);
    }

    // 2️⃣ Transacción completa. El saldo se calcula dentro, con el contrato bloqueado:
    // dos entregas simultáneas del mismo contrato no pueden pasarse de lo pactado.
    const resultado = await prisma.$transaction(async (tx) => {
      if (quiereAbono.abono > 0) await bloquearDeudas(tx, [contrato.contratoclienteID]);
      const totalEntregado = await bloquearContrato(tx, "contrato", contratoID);
      const saldoDisponible = contratoCantidadQQ - totalEntregado;
      const cantidadQQNum = truncarDosDecimalesSinRedondear(Number(cantidadQQ));
      const saldoDispNum = truncarDosDecimalesSinRedondear(saldoDisponible);
      if (cantidadQQNum > saldoDispNum) {
        throw new ErrorNegocio(
          `La cantidad a entregar (${cantidadQQNum}) supera el saldo disponible (${saldoDispNum})`,
        );
      }

      // a) Crear detalle de entrega
      const detalleEntrega = await tx.detallecontrato.create({
        data: {
          contratoID: Number(contratoID),
          cantidadQQ: Number(cantidadQQ),
          precioQQ: Number(precioQQ),
          tipoMovimiento: "Entrada",
          fecha: new Date(),
          observaciones: descripcion || null,
          pesoBrutoLb: Number(pesoBrutoLb) > 0 ? Number(pesoBrutoLb) : null,
          totalSacos: Number(totalSacos) || 0,
        },
      });

      const nuevoTotalEntregado = totalEntregado + Number(cantidadQQ);
      let estadoContrato = "Pendiente";

      // b) Liquidar contrato si completado
      if (nuevoTotalEntregado >= contratoCantidadQQ) {
        await tx.contrato.update({
          where: { contratoID: Number(contratoID) },
          data: { estado: "Liquidado" },
        });

        estadoContrato = "Liquidado";

        // c) Registrar cierre contrato
        await tx.cierrecontrato.create({
          data: {
            contratoID: Number(contratoID),
            totalEntregadoQQ: nuevoTotalEntregado,
            totalLps: nuevoTotalEntregado * Number(precioQQ),
            tipoMovimiento: "Entrada",
            observaciones: "Contrato completado",
          },
        });
      }

      // d) Actualizar inventario del cliente (Global)
      const peso = await pesoMov(tx, tipoCafe, Number(cantidadQQ), Number(totalSacos), pesoBrutoLb);
      const inventarioCliente = await tx.inventariocliente.upsert({
        where: {
          productoID: Number(tipoCafe),
        },
        update: {
          cantidadQQ: { increment: Number(cantidadQQ) },
          pesoBrutoLb: { increment: peso.pesoBrutoLb },
        },
        create: {
          productoID: Number(tipoCafe),
          cantidadQQ: Number(cantidadQQ),
          pesoBrutoLb: peso.pesoBrutoLb,
        },
      });

      // e) Registrar movimiento de inventario
      await tx.movimientoinventario.create({
        data: {
          inventarioClienteID: inventarioCliente.inventarioClienteID,
          tipoMovimiento: "Entrada",
          referenciaTipo: `EntregaContrato #${detalleEntrega.detalleID}`,
          referenciaID: detalleEntrega.detalleID,
          cantidadQQ: Number(cantidadQQ),
          cantidadSacos: Number(totalSacos),
          ...peso,
          nota: "Entrada de café por entrega de contrato",
        },
      });

      // abono a la deuda (no mueve efectivo) y pago por caja chica de lo que se le entrega al cliente
      const totalLps = truncarDosDecimalesSinRedondear(Number(cantidadQQ) * Number(precioQQ)); // igual que el total que ve el usuario
      const ab = validarAbono(abono, abonoTipo, totalLps);
      if (ab.abono > 0) await aplicarAbono(tx, ab.tipo, contrato.contratoclienteID, ab.abono, { detalleID: detalleEntrega.detalleID });
      const pago = validarPagoCaja(pagoCaja, pagoMonto, totalLps, ab.abono);
      await avisarSaldo(tx, pago.pagado, confirmarSinSaldo === true);
      const ref = { tipo: "ENTREGA", id: detalleEntrega.detalleID, clienteID: contrato.contratoclienteID };
      await salidaPorReferencia(tx, ref, pago.pagado, sessionOrResponse.user.id);
      await guardarPendiente(tx, "ENTREGA", detalleEntrega.detalleID, pago.pendiente);

      return {
        abono: ab.abono,
        pendiente: pago.pendiente,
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
