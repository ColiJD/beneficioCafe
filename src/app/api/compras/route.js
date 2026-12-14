import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { validarFlete } from "@/lib/flete";
import { aplicarAbono, bloquearDeudas, moduloDeDeuda, validarAbono } from "@/lib/abonoDeuda";
import { hoyHonduras } from "@/lib/fechaDia";
import { getEmpresa } from "@/lib/empresa";
import { opcionActiva, OPCION_CAJA_COMPRAS } from "@/lib/empresa-cliente";
import { avisarSaldo, salidaPorCompra, validarPagoCaja } from "@/lib/cajaCompra";
import { getPermisos } from "@/lib/permisos";
import { puedeEnModulo } from "@/lib/modulos";
import { Prisma } from "@prisma/client";
import { unaSolaVez } from "@/lib/unaSolaVez";

// Abono de cada compra: suma de los movimientos de préstamo/anticipo enlazados por compraId (los anulados no cuentan).
const ABONO_SQL = Prisma.sql`
  COALESCE((SELECT SUM(m.monto) FROM movimientos_prestamo m WHERE m.compraId = c.compraId AND m.tipo_movimiento = 'ABONO'), 0) +
  COALESCE((SELECT SUM(m.monto) FROM movimientos_anticipos m WHERE m.compraId = c.compraId AND m.tipo_movimiento = 'ABONO_ANTICIPO'), 0) AS compraAbono,
  CASE WHEN EXISTS (SELECT 1 FROM movimientos_prestamo m WHERE m.compraId = c.compraId AND m.tipo_movimiento = 'ABONO') THEN 'PRESTAMO'
       WHEN EXISTS (SELECT 1 FROM movimientos_anticipos m WHERE m.compraId = c.compraId AND m.tipo_movimiento = 'ABONO_ANTICIPO') THEN 'ANTICIPO'
  END AS compraAbonoTipo`;

async function crearRegistro(request, req) {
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
      compraTipoDocumento,
      compraTipoCafe,
      compraPrecioQQ,
      compraCantidadQQ,
      compraTotal,
      compraTotalSacos,
      compraRetencio,
      compraPesoBrutoLb,
      compraPorcDano,
      compraDescuentoPrimero,
      compraRebajaUva,
      compraFlete,
      compraAbono,
      compraAbonoTipo,
      pagoCaja,
      pagoMonto,
      confirmarSinSaldo,
      compraDescripcion,
      compraEn,
    } = body;

    // ✅ Validaciones
    if (
      !clienteID ||
      !compraTipoCafe ||
      !compraPrecioQQ ||
      !compraCantidadQQ ||
      !compraTotalSacos
    ) {
      return new Response(
        JSON.stringify({ error: "Faltan datos obligatorios" }),
        { status: 400 },
      );
    }
    const flete = validarFlete(compraFlete, compraTotal);
    const { abono, tipo: tipoAbono } = validarAbono(compraAbono, compraAbonoTipo, compraTotal);
    if (abono > 0) {
      // el abono crea movimientos en préstamos/anticipos: exige también ese permiso
      const acc = await getPermisos(sessionOrResponse.user.id);
      if (!puedeEnModulo(acc, moduloDeDeuda(tipoAbono), "crear")) {
        throw new ErrorNegocio("No tiene permiso para abonar a esta deuda.", 403);
      }
    }
    // el pago por caja chica solo existe si la empresa lo activó en sus opciones
    if (pagoCaja && pagoCaja !== "NINGUNO" && !opcionActiva((await getEmpresa()).funciones, OPCION_CAJA_COMPRAS)) {
      throw new ErrorNegocio("La empresa no tiene activado el pago por caja chica en las compras.", 403);
    }
    const pago = validarPagoCaja(pagoCaja, pagoMonto, compraTotal, abono);
    if (pago.modo !== "NINGUNO") {
      // pagar o dejar pendiente mueve la caja chica: exige también ese permiso
      const acc = await getPermisos(sessionOrResponse.user.id);
      if (!puedeEnModulo(acc, "caja-chica", "crear")) throw new ErrorNegocio("No tiene permiso para registrar en la caja chica.", 403);
    }
    const fechaSolo = hoyHonduras(); // el día de hoy en Honduras, sin depender de la zona del servidor

    // Compra, inventario y abono van juntos: si algo falla no se guarda nada.
    const nuevaCompra = await prisma.$transaction(async (tx) => {
    // con abono, lo primero es bloquear las deudas del cliente: dos abonos simultáneos no pueden pasarse del capital
    if (abono > 0) await bloquearDeudas(tx, [clienteID]);
    const nuevaCompra = await tx.compra.create({
      data: {
        clienteID: Number(clienteID),
        compraFecha: fechaSolo, // Fecha automática
        compraTipoDocumento,
        compraMovimiento: "Entrada",
        compraTipoCafe: Number(compraTipoCafe),
        compraPrecioQQ: parseFloat(compraPrecioQQ),
        compraCantidadQQ: parseFloat(compraCantidadQQ),
        compraTotal: parseFloat(compraTotal),
        compraTotalSacos: compraTotalSacos ? parseFloat(compraTotalSacos) : 0,
        compraRetencio: compraRetencio ? parseFloat(compraRetencio) : 0,
        compraFlete: flete,
        compraPesoBrutoLb: Number(compraPesoBrutoLb) > 0 ? Number(compraPesoBrutoLb) : null,
        compraPorcDano: Number(compraPorcDano) || 0,
        compraDescuentoPrimero: compraDescuentoPrimero === true,
        compraRebajaUva: Number(compraRebajaUva) || 0,
        compraPendiente: pago.pendiente,
        compraEn,
        compraDescripcion: compraDescripcion || "",
      },
    });

    // ✅ 2️⃣ Actualizar o crear inventario global
    const productoID = Number(compraTipoCafe);
    const cantidadQQ = parseFloat(compraCantidadQQ);
    const cantidadSacos = compraTotalSacos ? parseFloat(compraTotalSacos) : 0;

    const peso = await pesoMov(tx, productoID, cantidadQQ, cantidadSacos, nuevaCompra.compraPesoBrutoLb);
    const inventarioGlobal = await tx.inventariocliente.upsert({
      where: {
        productoID,
      },
      update: {
        cantidadQQ: { increment: cantidadQQ },
        pesoBrutoLb: { increment: peso.pesoBrutoLb },
      },
      create: {
        productoID,
        cantidadQQ,
        pesoBrutoLb: peso.pesoBrutoLb,
      },
    });

    // ✅ Registrar movimiento usando inventarioClienteID
    await tx.movimientoinventario.create({
      data: {
        inventarioClienteID: inventarioGlobal.inventarioClienteID,
        tipoMovimiento: "Entrada",
        referenciaTipo: `Compra directa #${nuevaCompra.compraId}`,
        referenciaID: nuevaCompra.compraId,
        cantidadQQ,
        cantidadSacos,
        ...peso,
        nota: "Entrada de café por compra directa",
      },
    });

    // el abono no se guarda en la compra ni se descuenta de compraTotal: vive en los movimientos de la deuda, enlazados por compraId
    if (abono > 0) await aplicarAbono(tx, tipoAbono, clienteID, abono, nuevaCompra.compraId);
    // lo que se paga hoy sale de la caja chica; lo pendiente queda en la compra hasta pagarlo desde Caja chica
    await avisarSaldo(tx, pago.pagado, confirmarSinSaldo === true);
    await salidaPorCompra(tx, nuevaCompra, pago.pagado, sessionOrResponse.user.id);
    return { ...nuevaCompra, compraAbono: abono, compraAbonoTipo: tipoAbono };
    }, TX_ESPERA);

    return new Response(JSON.stringify(nuevaCompra), { status: 201 });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error(error);
    return new Response(
      JSON.stringify({ error: "Error al registrar compra" }),
      {
        status: 500,
      },
    );
  }
}

export const POST = unaSolaVez(crearRegistro);

/**
 * Handles GET requests to fetch all compras from the database
 * @returns {Response} - A Response object containing either the list of compras or an error message
 */
// app/api/compras/route.js

export async function GET(req) {
  const sessionOrResponse = await checkRole(req, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  try {
    const url = new URL(req.url);
    const clienteID = url.searchParams.get("clienteID");

    let compras;

    if (clienteID) {
      // 🔹 Consulta segura con parámetro
      // flete y abono viven en la tabla compra (la vista no los trae)
      compras = await prisma.$queryRaw`
        SELECT v.*, c.compraFlete, ${ABONO_SQL}
        FROM vw_comprascondetalle v
        LEFT JOIN compra c ON c.compraId = v.compraId
        WHERE v.clienteID = ${Number(clienteID)}
      `;
    } else {
      // 🔹 Si no mandan clienteID, trae todo
      compras = await prisma.$queryRaw`
        SELECT v.*, c.compraFlete, ${ABONO_SQL}
        FROM vw_comprascondetalle v
        LEFT JOIN compra c ON c.compraId = v.compraId
      `;
    }

    return new Response(JSON.stringify(compras), { status: 200 });
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("❌ Error al obtener vista vw_comprascondetalle:", error);
    return new Response(JSON.stringify({ error: "Error interno" }), {
      status: 500,
    });
  }
}
