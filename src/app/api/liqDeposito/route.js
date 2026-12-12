import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { NextResponse } from "next/server";
import { ErrorNegocio, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { aplicarAbono, bloquearDeudas, moduloDeDeuda, validarAbono } from "@/lib/abonoDeuda";
import { avisarSaldo, guardarPendiente, salidaPorReferencia, validarPagoCaja } from "@/lib/cajaCompra";
import { getPermisos } from "@/lib/permisos";
import { puedeEnModulo } from "@/lib/modulos";
import { rebajaUva } from "@/lib/rebajaUva";
import { getEmpresa } from "@/lib/empresa";
import { opcionActiva, OPCION_CAJA_COMPRAS, OPCION_REBAJA_UVA } from "@/lib/empresa-cliente";

async function crearRegistro(request) {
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
      clienteID,
      tipoCafe,
      cantidadQQ,
      precioQQ,
      tipoDocumento,
      descripcion,
      liqEn,
      abono,
      abonoTipo,
      pagoCaja,
      pagoMonto,
      confirmarSinSaldo,
    } = body;

    // 1️⃣ Obtener saldo pendiente del cliente para el tipo de café para validación inicial
    const saldoResult = await prisma.$queryRaw`
      SELECT SUM(saldoPendienteQQ) AS saldoPendiente
      FROM vw_SaldoDepositos
      WHERE clienteID = ${Number(clienteID)} AND depositoTipoCafe = ${Number(
        tipoCafe,
      )};
    `;

    const saldoDisponible = Number(saldoResult[0]?.saldoPendiente || 0);

    // Si no se envía cantidad, solo devolvemos el saldo
    if (!cantidadQQ) {
      return new Response(JSON.stringify({ saldoDisponible }), { status: 200 });
    }

    // 2️⃣ Validar cantidad
    if (Number(cantidadQQ) > saldoDisponible) {
      return NextResponse.json(
        {
          error: "Cantidad supera saldo pendiente del cliente",
        },
        { status: 400 },
      );
    }

    // Abono a deuda y pago por caja chica (opcionales). Aquí solo se revisa lo que no depende del total; el resto, dentro de la transacción.
    const quiereAbono = validarAbono(abono, abonoTipo, Number.MAX_SAFE_INTEGER);
    const acc = quiereAbono.abono > 0 || (pagoCaja && pagoCaja !== "NINGUNO") ? await getPermisos(sessionOrResponse.user.id) : null;
    if (quiereAbono.abono > 0 && !puedeEnModulo(acc, moduloDeDeuda(quiereAbono.tipo), "crear")) {
      throw new ErrorNegocio("No tiene permiso para abonar a esta deuda.", 403);
    }
    if (pagoCaja && pagoCaja !== "NINGUNO") {
      if (!opcionActiva((await getEmpresa()).funciones, OPCION_CAJA_COMPRAS)) throw new ErrorNegocio("La empresa no tiene activado el pago por caja chica.", 403);
      if (!puedeEnModulo(acc, "caja-chica", "crear")) throw new ErrorNegocio("No tiene permiso para registrar en la caja chica.", 403);
    }

    // 3️⃣ Realizar la liquidación en una transacción
    const result = await prisma.$transaction(async (tx) => {
      // con abono, lo primero es bloquear las deudas del cliente: dos abonos simultáneos no pueden pasarse del capital
      if (quiereAbono.abono > 0) await bloquearDeudas(tx, [clienteID]);
      // a. Crear cabecera de liquidación
      const newLiq = await tx.liqdeposito.create({
        data: {
          liqclienteID: Number(clienteID),
          liqFecha: new Date(),
          liqTipoDocumento: tipoDocumento,
          liqMovimiento: "Entrada",
          liqTipoCafe: Number(tipoCafe),
          liqPrecio: Number(precioQQ),
          liqCatidadQQ: 0,
          liqTotalLps: 0,
          liqEn: liqEn,
          liqDescripcion: descripcion,
        },
      });

      const v_liqID = newLiq.liqID;
      // Café Uva: si la empresa activó la opción, se descuenta el despulpado por cada QQ oro liquidado (el total queda ya con la rebaja)
      const aplicaRebaja = opcionActiva((await getEmpresa()).funciones, OPCION_REBAJA_UVA);
      const producto = await tx.producto.findUnique({ where: { productID: Number(tipoCafe) } });
      const rebajaDe = (qq) => (aplicaRebaja ? rebajaUva(producto?.productName, qq) : 0);
      const redondear2 = (n) => Math.round(n * 100) / 100;
      let v_totalLps = 0;
      let v_rebaja = 0;

      // b. Obtener depósitos pendientes con sus detalles para calcular disponible
      // Usamos una consulta cruda para replicar la lógica del procedimiento almacenado con precisión
      const depositos = await tx.$queryRaw`
        SELECT d.depositoID,
               d.depositoCantidadQQ - IFNULL(SUM(
                    CASE 
                        WHEN dl.movimiento IS NULL OR dl.movimiento <> 'Anulado'
                        THEN dl.cantidadQQ
                        ELSE 0
                    END
               ),0) AS disponible
        FROM deposito d
        LEFT JOIN detalleliqdeposito dl 
               ON d.depositoID = dl.depositoID
        WHERE d.clienteID = ${Number(clienteID)}
          AND d.depositoTipoCafe = ${Number(tipoCafe)}
          AND d.depositoMovimiento <> 'Anulado'
        GROUP BY d.depositoID, d.depositoCantidadQQ
        HAVING disponible > 0
        ORDER BY d.depositoFecha ASC;
      `;

      if (depositos.length === 0) {
        throw new Error(
          "No hay depósitos pendientes para este cliente y tipo de café",
        );
      }

      let v_restante = Number(cantidadQQ);
      let v_totalUsado = 0;

      for (const dep of depositos) {
        if (v_restante <= 0) break;

        const v_disponible = Number(dep.disponible);
        const v_aUsar = Math.min(v_restante, v_disponible);

        // Insertar detalle de liquidación
        const v_totalDetalle = redondear2(v_aUsar * Number(precioQQ) - rebajaDe(v_aUsar));
        v_totalLps += v_totalDetalle;
        v_rebaja += rebajaDe(v_aUsar);
        await tx.detalleliqdeposito.create({
          data: {
            liqID: v_liqID,
            depositoID: dep.depositoID,
            cantidadQQ: v_aUsar,
            precio: Number(precioQQ),
            totalLps: v_totalDetalle,
            movimiento: "Entrada",
          },
        });

        // Actualizar estado del depósito
        const nuevoEstado =
          v_aUsar === v_disponible ? "Liquidado" : "Pendiente";
        await tx.deposito.update({
          where: { depositoID: dep.depositoID },
          data: { estado: nuevoEstado },
        });

        v_totalUsado += v_aUsar;
        v_restante -= v_aUsar;
      }

      if (v_totalUsado === 0) {
        throw new Error("No se pudo liquidar: saldo insuficiente");
      }

      if (v_totalLps < 0) {
        throw new ErrorNegocio("El precio es menor que la rebaja del Café Uva: el total a pagar sería negativo");
      }

      // c. Ajustar cabecera de liquidación con los totales finales
      await tx.liqdeposito.update({
        where: { liqID: v_liqID },
        data: {
          liqCatidadQQ: v_totalUsado,
          liqTotalLps: redondear2(v_totalLps),
          liqRebajaUva: redondear2(v_rebaja),
        },
      });

      // abono a la deuda (no mueve efectivo) y pago por caja chica de lo que se le entrega al cliente
      const totalFinal = redondear2(v_totalLps);
      const ab = validarAbono(abono, abonoTipo, totalFinal);
      if (ab.abono > 0) await aplicarAbono(tx, ab.tipo, clienteID, ab.abono, { liqID: v_liqID });
      const pago = validarPagoCaja(pagoCaja, pagoMonto, totalFinal, ab.abono);
      await avisarSaldo(tx, pago.pagado, confirmarSinSaldo === true);
      await salidaPorReferencia(tx, { tipo: "LIQDEPOSITO", id: v_liqID, clienteID }, pago.pagado, sessionOrResponse.user.id);
      await guardarPendiente(tx, "LIQDEPOSITO", v_liqID, pago.pendiente);

      return { liqID: v_liqID, v_totalUsado, abono: ab.abono, pendiente: pago.pendiente };
    }, TX_ESPERA);

    // 4️⃣ Retornar información
    return NextResponse.json(
      {
        message: "Liquidación realizada correctamente",
        saldoAntes: saldoDisponible,
        cantidadLiquidada: result.v_totalUsado,
        saldoDespues: saldoDisponible - result.v_totalUsado,
        liqID: result.liqID,
        abono: result.abono,
        pendiente: result.pendiente,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error al liquidar depósito:", error);

    let msg = "Error interno";
    let status = 500;

    if (
      error.message ===
        "No hay depósitos pendientes para este cliente y tipo de café" ||
      error.message === "No se pudo liquidar: saldo insuficiente"
    ) {
      msg = error.message;
      status = 400;
    } else if (error?.message) {
      msg = error.message;
    }

    return NextResponse.json({ error: msg }, { status });
  }
}

// export async function GET(request) {
//   try {
//     const { searchParams } = new URL(request.url);
//     const clienteID = searchParams.get("clienteID");
//     const tipoCafe = searchParams.get("tipoCafe");

//     if (!clienteID || !tipoCafe) {
//       return new Response(
//         JSON.stringify({ error: "Debe enviar clienteID y tipoCafe" }),
//         { status: 400 }
//       );
//     }

//     // Consultar saldo pendiente
//     const saldoResult = await prisma.$queryRaw`
//       SELECT SUM(saldoPendienteQQ) AS saldoPendiente
//       FROM vw_SaldoDepositos
//       WHERE clienteID = ${clienteID} AND depositoTipoCafe = ${tipoCafe};
//     `;

//     const saldoDisponible = saldoResult[0]?.saldoPendiente || 0;

//     return new Response(
//       JSON.stringify({ saldoDisponible }),
//       { status: 200 }
//     );

//   } catch (error) {
//     console.error("Error al obtener saldo pendiente:", error);
//     return new Response(JSON.stringify({ error: "Error interno" }), { status: 500 });
//   }
// }

export async function GET(request) {
  const sessionOrResponse = await checkRole(request, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  try {
    const { searchParams } = new URL(request.url);
    const clienteID = searchParams.get("clienteID");
    const tipoCafe = searchParams.get("tipoCafe");

    if (!clienteID) {
      return NextResponse.json(
        { error: "Debe enviar clienteID" },
        {
          status: 400,
        },
      );
    }

    // Caso 1: cliente + café específico -> saldo puntual
    if (tipoCafe) {
      const saldoResult = await prisma.$queryRaw`
        SELECT SUM(saldoPendienteQQ) AS saldoPendiente
        FROM vw_SaldoDepositos
        WHERE clienteID = ${clienteID} AND depositoTipoCafe = ${tipoCafe};
      `;

      const saldoDisponible = saldoResult[0]?.saldoPendiente || 0;

      return NextResponse.json(
        { saldoDisponible },
        {
          status: 200,
        },
      );
    }

    // Caso 2: solo cliente -> devolver lista de cafés con saldo > 0
    const productosResult = await prisma.$queryRaw`
      SELECT depositoTipoCafe AS tipoCafe, SUM(saldoPendienteQQ) AS saldoPendiente
      FROM vw_SaldoDepositos
      WHERE clienteID = ${clienteID}
      GROUP BY depositoTipoCafe
      HAVING SUM(saldoPendienteQQ) > 0;
    `;

    return NextResponse.json(productosResult, { status: 200 });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("Error al obtener saldo pendiente:", error);
    return NextResponse.json(
      { error: "Error interno" },
      {
        status: 500,
      },
    );
  }
}

export const POST = unaSolaVez(crearRegistro);
