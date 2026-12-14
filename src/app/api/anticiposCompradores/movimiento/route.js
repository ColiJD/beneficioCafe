import { unaSolaVez } from "@/lib/unaSolaVez";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, respuestaError } from "@/lib/inventarioMov";

async function crearRegistro(req) {
  const sessionOrResponse = await checkRole(req, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  try {
    const body = await req.json();
    const {
      compradorID,
      tipo_movimiento,
      monto,
      fecha,
      observacion,
      interes,
      dias,
    } = body;

    if (!compradorID || !tipo_movimiento || monto == null || isNaN(monto)) {
      return NextResponse.json(
        { error: "Datos incompletos o monto inválido." },
        { status: 400 },
      );
    }

    const roundToTwo = (num) => Math.round((num + Number.EPSILON) * 100) / 100;
    let montoIngresado = roundToTwo(parseFloat(monto));

    await prisma.$transaction(async (tx) => {
      const anticipos = await tx.anticipo_compradores.findMany({
        where: { compradorId: compradorID, estado: { not: "ANULADO" } },
        include: { movimientos_anticipos: true },
        orderBy: { fecha: "asc" },
      });

      if (!anticipos.length) {
        throw new Error("No existen anticipos válidos para este comprador.");
      }

      // Preparar anticipos con deuda e intereses
      const anticiposPendientes = anticipos.map((a) => {
        const cargos = a.movimientos_anticipos
          .filter((m) => m.tipo_movimiento === "CARGO_ANTICIPO")
          .reduce((sum, m) => sum + Number(m.monto || 0), 0);

        const abonos = a.movimientos_anticipos
          .filter((m) => m.tipo_movimiento === "ABONO_ANTICIPO")
          .reduce((sum, m) => sum + Number(m.monto || 0), 0);

        const pagosInteres = a.movimientos_anticipos
          .filter((m) => m.tipo_movimiento === "INTERES_ANTICIPO")
          .reduce((sum, m) => sum + Number(m.monto || 0), 0);

        const cargosRounded = roundToTwo(cargos);
        const abonosRounded = roundToTwo(abonos);
        const pagosInteresRounded = roundToTwo(pagosInteres);

        return {
          anticipo: a,
          deudaCapital: roundToTwo(Number(a.monto || 0) - abonosRounded),
          interesPendiente: roundToTwo(cargosRounded - pagosInteresRounded),
          totalCargos: cargosRounded,
        };
      });

      // === ABONO AL CAPITAL ===
      if (tipo_movimiento === "ABONO_ANTICIPO") {
        const totalDeudaCapital = anticiposPendientes.reduce(
          (sum, a) => roundToTwo(sum + a.deudaCapital),
          0,
        );
        if (montoIngresado > totalDeudaCapital) {
          throw new Error(
            `El abono (L. ${montoIngresado.toFixed(
              2,
            )}) excede la deuda de capital pendiente (L. ${totalDeudaCapital.toFixed(
              2,
            )}).`,
          );
        }

        let restante = montoIngresado;
        for (const a of anticiposPendientes) {
          if (restante <= 0 || a.deudaCapital <= 0) continue;

          const aplicar = roundToTwo(Math.min(restante, a.deudaCapital));

          await tx.movimientos_anticipos_compradores.create({
            data: {
              anticipoId: a.anticipo.anticipoId,
              fecha: fecha ? new Date(fecha) : new Date(),
              tipo_movimiento,
              monto: aplicar,
              interes: interes ? parseFloat(interes) : null,
              dias: dias ? parseInt(dias) : null,
              descripcion: observacion || tipo_movimiento,
            },
          });

          // Recalcular estado del anticipo
          const movimientosActualizados =
            await tx.movimientos_anticipos_compradores.findMany({
              where: { anticipoId: a.anticipo.anticipoId },
            });

          const totalAbonado = movimientosActualizados
            .filter((m) => ["ABONO_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const totalPagadoInteres = movimientosActualizados
            .filter((m) => ["INTERES_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const totalCargoInteres = movimientosActualizados
            .filter((m) => ["CARGO_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const saldoTotal = roundToTwo(
            Number(a.anticipo.monto) +
              totalCargoInteres -
              (totalAbonado + totalPagadoInteres),
          );

          if (saldoTotal <= 0) {
            await tx.anticipo_compradores.update({
              where: { anticipoId: a.anticipo.anticipoId },
              data: { estado: "COMPLETADO" },
            });
          } else if (a.anticipo.estado === "COMPLETADO") {
            await tx.anticipo_compradores.update({
              where: { anticipoId: a.anticipo.anticipoId },
              data: { estado: "ACTIVO" },
            });
          }

          restante = roundToTwo(restante - aplicar);
        }
      }

      // === PAGO DE INTERESES ===
      if (tipo_movimiento === "INTERES_ANTICIPO") {
        const totalIntereses = anticiposPendientes.reduce(
          (sum, a) => roundToTwo(sum + a.interesPendiente),
          0,
        );

        if (totalIntereses <= 0) {
          throw new Error("No hay intereses pendientes en los anticipos.");
        }

        if (montoIngresado > totalIntereses) {
          throw new Error(
            `El pago de intereses (L. ${montoIngresado.toFixed(
              2,
            )}) excede los intereses pendientes (L. ${totalIntereses.toFixed(
              2,
            )}).`,
          );
        }

        let restante = montoIngresado;
        for (const a of anticiposPendientes) {
          if (restante <= 0 || a.interesPendiente <= 0) continue;

          const aplicar = roundToTwo(Math.min(restante, a.interesPendiente));

          await tx.movimientos_anticipos_compradores.create({
            data: {
              anticipoId: a.anticipo.anticipoId,
              fecha: fecha ? new Date(fecha) : new Date(),
              tipo_movimiento,
              monto: aplicar,
              interes: interes ? parseFloat(interes) : null,
              dias: dias ? parseInt(dias) : null,
              descripcion: observacion || tipo_movimiento,
            },
          });

          // Recalcular estado del anticipo tras pago de interés
          const movimientosActualizados =
            await tx.movimientos_anticipos_compradores.findMany({
              where: { anticipoId: a.anticipo.anticipoId },
            });

          const totalAbonado = movimientosActualizados
            .filter((m) => ["ABONO_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const totalPagadoInteres = movimientosActualizados
            .filter((m) => ["INTERES_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const totalCargoInteres = movimientosActualizados
            .filter((m) => ["CARGO_ANTICIPO"].includes(m.tipo_movimiento))
            .reduce((acc, m) => acc + Number(m.monto || 0), 0);

          const saldoTotal = roundToTwo(
            Number(a.anticipo.monto) +
              totalCargoInteres -
              (totalAbonado + totalPagadoInteres),
          );

          if (saldoTotal <= 0) {
            await tx.anticipo_compradores.update({
              where: { anticipoId: a.anticipo.anticipoId },
              data: { estado: "COMPLETADO" },
            });
          } else if (a.anticipo.estado === "COMPLETADO") {
            await tx.anticipo_compradores.update({
              where: { anticipoId: a.anticipo.anticipoId },
              data: { estado: "ACTIVO" },
            });
          }

          restante = roundToTwo(restante - aplicar);
        }
      }

      // === CARGO DE INTERESES ===
      if (tipo_movimiento === "CARGO_ANTICIPO") {
        // Filtrar anticipos activos
        const anticiposActivos = anticipos
          .filter((a) => !["ANULADO"].includes(a.estado))
          .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        if (!anticiposActivos.length) {
          throw new Error("No hay anticipos activos para aplicar el cargo.");
        }

        // Filtrar anticipos con deuda real
        const anticiposConDeuda = anticiposActivos
          .map((a) => {
            const totalAbonos = a.movimientos_anticipos
              .filter((m) => m.tipo_movimiento === "ABONO_ANTICIPO")
              .reduce((sum, m) => sum + Number(m.monto || 0), 0);

            const totalCargos = a.movimientos_anticipos
              .filter((m) => m.tipo_movimiento === "CARGO_ANTICIPO")
              .reduce((sum, m) => sum + Number(m.monto || 0), 0);

            const totalPagosInteres = a.movimientos_anticipos
              .filter((m) => m.tipo_movimiento === "INTERES_ANTICIPO")
              .reduce((sum, m) => sum + Number(m.monto || 0), 0);

            const totalAbonosRounded = roundToTwo(totalAbonos);
            const totalCargosRounded = roundToTwo(totalCargos);
            const totalPagosInteresRounded = roundToTwo(totalPagosInteres);

            const deudaCapital = roundToTwo(
              Number(a.monto || 0) - totalAbonosRounded,
            );
            const interesPendiente = roundToTwo(
              totalCargosRounded - totalPagosInteresRounded,
            );

            return {
              ...a,
              deudaCapital,
              interesPendiente,
              totalCargos: totalCargosRounded,
            };
          })
          .filter((a) => a.deudaCapital > 0 || a.interesPendiente > 0); // Solo los que tengan deuda

        if (!anticiposConDeuda.length) {
          throw new Error(
            "Todos los anticipos de este comprador están completamente pagados. No se pueden agregar más cargos.",
          );
        }

        // Tomar el primer anticipo con deuda real (FIFO)
        const a = anticiposConDeuda[0];

        await tx.movimientos_anticipos_compradores.create({
          data: {
            anticipoId: a.anticipoId,
            fecha: fecha ? new Date(fecha) : new Date(),
            tipo_movimiento: "CARGO_ANTICIPO",
            monto: montoIngresado,
            interes: interes ? parseFloat(interes) : null,
            dias: dias ? parseInt(dias) : null,
            descripcion: observacion || "Cargo de anticipo",
          },
        });

        // Al agregar un cargo, si el anticipo estaba completado, vuelve a estar activo
        if (a.estado === "COMPLETADO") {
          await tx.anticipo_compradores.update({
            where: { anticipoId: a.anticipoId },
            data: { estado: "ACTIVO" },
          });
        }
      }
    });

    return NextResponse.json({
      ok: true,
      message: "Movimiento registrado correctamente siguiendo FIFO.",
    });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error al registrar movimiento:", error);
    return NextResponse.json(
      { error: error.message || "Error interno al registrar movimiento." },
      { status: 500 },
    );
  }
}

export const POST = unaSolaVez(crearRegistro);
