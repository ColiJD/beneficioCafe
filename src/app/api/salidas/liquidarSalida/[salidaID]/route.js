import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { calcularPendientes, crearDetallesFIFO, redondear } from "@/lib/pendientesSalida";
import { noAnulado } from "@/lib/inventarioMov";
import { oroDesdeLibras } from "@/lib/calculoCafe";
import { devolverLotes, tieneLotes } from "@/lib/lotes";
import { ErrorNegocio, moverInventario, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";
import { anularAbonos } from "@/lib/abonoDeuda";
import { revertirCaja, tieneCaja } from "@/lib/cajaCompra";

const json = (body, status) => new Response(JSON.stringify(body), { status });
const REF_LIQ = ["Liquidación Salida", "Modificación Liquidación Salida"];

export async function DELETE(req, context) {
  const sessionOrResponse = await checkRole(req, ["ADMIN", "GERENCIA"]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const liqSalidaID = Number((await context.params).salidaID);
    if (!liqSalidaID) return json({ error: "ID inválido" }, 400);

    await prisma.$transaction(async (tx) => {
      // Anular de forma atómica: si ya estaba anulada (o no existe) no se devuelve nada
      const anulada = await tx.liqsalida.updateMany({
        where: { liqSalidaID, ...noAnulado("liqMovimiento") },
        data: { liqMovimiento: "Anulado" },
      });
      if (anulada.count === 0) {
        const existe = await tx.liqsalida.findUnique({ where: { liqSalidaID } });
        throw new Error(existe ? "YA_ANULADA" : "NO_EXISTE");
      }

      // Con trazabilidad, la liquidación sacó el café de lotes: se les devuelve
      await devolverLotes(tx, "LIQSALIDA", liqSalidaID);

      // Neto pendiente de devolver = salidas originales/modificaciones - entradas de ajuste ya hechas
      const movimientos = await tx.movimientoinventario.findMany({
        where: { referenciaTipo: { in: REF_LIQ }, referenciaID: liqSalidaID },
      });
      const neto = {};
      const netoLb = {};
      for (const m of movimientos) {
        const signo = m.tipoMovimiento === "Salida" ? 1 : m.tipoMovimiento === "Entrada" ? -1 : 0;
        neto[m.inventarioClienteID] = (neto[m.inventarioClienteID] || 0) + signo * Number(m.cantidadQQ);
        netoLb[m.inventarioClienteID] = (netoLb[m.inventarioClienteID] || 0) + signo * Number(m.pesoBrutoLb ?? 0);
      }

      for (const [id, qq] of Object.entries(neto)) {
        const cantidad = redondear(qq);
        if (cantidad <= 0) continue;
        const lb = redondear(netoLb[id]);
        await tx.inventariocliente.update({
          where: { inventarioClienteID: Number(id) },
          data: { cantidadQQ: { increment: cantidad }, pesoBrutoLb: { increment: lb } },
        });
        await tx.movimientoinventario.create({
          data: {
            inventarioClienteID: Number(id),
            tipoMovimiento: "Entrada",
            referenciaTipo: "Anulación Liquidación Salida",
            referenciaID: liqSalidaID,
            cantidadQQ: cantidad,
            pesoBrutoLb: lb,
            pesoEstimado: true,
            nota: `Devolución por anulación de liquidación #${liqSalidaID}`,
          },
        });
      }

      await tx.detalleliqsalida.updateMany({
        where: { liqSalidaID },
        data: { movimiento: "Anulado" },
      });

      // los abonos a la deuda del comprador se anulan y lo que entró a caja sale como Salida
      await anularAbonos(tx, { liqSalidaID });
      await revertirCaja(tx, "LIQSALIDA", liqSalidaID, sessionOrResponse.user.id);
    }, TX_ESPERA);

    return json(
      { message: "Registro de liquidación de salida y detalles anulados correctamente" },
      200,
    );
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    if (error.message === "NO_EXISTE") return json({ error: "Registro no encontrado" }, 404);
    if (error.message === "YA_ANULADA") return json({ error: "La liquidación ya está anulada" }, 400);
    console.error("❌ Error al anular registro de liqSalida:", error);
    return json({ error: "Error interno al anular el registro" }, 500);
  }
}

export async function PUT(req, context) {
  const sessionOrResponse = await checkRole(req, ["ADMIN", "GERENCIA"]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;

  try {
    const liqSalidaID = Number((await context.params).salidaID);
    // El oro no se digita: sale de la fórmula del producto con el peso bruto y los sacos
    const { descripcion, pesoBrutoLb, totalSacos } = await req.json();

    if (!liqSalidaID) {
      return json({ error: "Datos inválidos o incompletos" }, 400);
    }

    const registroActual = await prisma.liqsalida.findUnique({ where: { liqSalidaID } });
    if (!registroActual) return json({ error: "Registro no encontrado" }, 404);
    if (registroActual.liqMovimiento === "Anulado") {
      return json({ error: "No se puede modificar una liquidación anulada" }, 400);
    }

    const producto = await prisma.producto.findUnique({ where: { productID: registroActual.productoID } });
    const calc = oroDesdeLibras(producto, pesoBrutoLb, totalSacos ?? registroActual.totalSacos);
    if (!calc) return json({ error: "Peso bruto obligatorio y, si el producto usa sacos, el total de sacos" }, 400);
    const nuevaCantidad = redondear(calc.oro);
    const diferencia = redondear(nuevaCantidad - Number(registroActual.liqCantidadQQ));
    if (diferencia !== 0 && (await tieneCaja(prisma, liqSalidaID, "LIQSALIDA"))) {
      return json({ error: "Esta liquidación ya tiene movimientos en la caja chica; anúlela y regístrela de nuevo para cambiar la cantidad." }, 400);
    }

    await prisma.$transaction(async (tx) => {
      if (diferencia !== 0 && (await tieneLotes(tx, "LIQSALIDA", liqSalidaID))) {
        throw new ErrorNegocio("Esta liquidación salió de lotes: no se puede cambiar la cantidad. Anúlela y regístrela de nuevo.");
      }
      const inventario = await tx.inventariocliente.findUnique({
        where: { productoID: registroActual.productoID },
      });
      if (!inventario) throw new Error("Inventario insuficiente para el producto. Disponible: 0.00 QQ");

      // Los detalles por salida se recalculan (FIFO) con la nueva cantidad,
      // sin contar esta misma liquidación, y no pueden pasar de lo pendiente.
      const pendientes = await calcularPendientes(
        tx,
        registroActual.compradorID,
        registroActual.productoID,
        liqSalidaID,
      );
      const totalPendiente = redondear(pendientes.reduce((a, s) => a + s.pendiente, 0));
      if (nuevaCantidad > totalPendiente) {
        throw new Error(
          `Cantidad excede lo pendiente de liquidar. Pendiente: ${totalPendiente.toFixed(2)} QQ, Solicitado: ${nuevaCantidad.toFixed(2)} QQ`,
        );
      }

      // libras antes (reales si estaban guardadas, si no estimadas) y después (las digitadas)
      const antes = await pesoMov(tx, registroActual.productoID, registroActual.liqCantidadQQ, Number(registroActual.totalSacos || 0), registroActual.pesoBrutoLb);
      const despues = await pesoMov(tx, registroActual.productoID, nuevaCantidad, calc.sacos, Number(pesoBrutoLb));
      const dLb = redondear(despues.pesoBrutoLb - antes.pesoBrutoLb);

      // Más oro o más libras = sale más del inventario (solo si alcanza); menos = vuelve
      if (diferencia !== 0 || dLb !== 0) {
        await moverInventario(tx, registroActual.productoID, -diferencia, 0, -dLb);
        await tx.movimientoinventario.create({
          data: {
            inventarioClienteID: inventario.inventarioClienteID,
            tipoMovimiento: diferencia > 0 || (diferencia === 0 && dLb > 0) ? "Salida" : "Entrada",
            referenciaTipo: "Modificación Liquidación Salida",
            referenciaID: liqSalidaID,
            cantidadQQ: Math.abs(diferencia),
            pesoBrutoLb: Math.abs(dLb),
            pesoEstimado: false,
            nota: `Ajuste por modificación de liquidación #${liqSalidaID} (${diferencia > 0 ? "+" : ""}${diferencia.toFixed(2)} QQ, ${dLb > 0 ? "+" : ""}${dLb.toFixed(2)} lb)`,
          },
        });
      }

      await tx.detalleliqsalida.deleteMany({
        where: { liqSalidaID, NOT: { movimiento: "Anulado" } },
      });
      await crearDetallesFIFO(tx, liqSalidaID, pendientes, nuevaCantidad);

      await tx.liqsalida.update({
        where: { liqSalidaID },
        data: {
          liqCantidadQQ: nuevaCantidad,
          liqDescripcion: descripcion || registroActual.liqDescripcion,
          pesoBrutoLb: Number(pesoBrutoLb),
          totalSacos: calc.usaSacos ? calc.sacos : registroActual.totalSacos,
          pesoEstimado: false,
        },
      });
    });

    return json({ message: "Liquidación actualizada correctamente", diferencia }, 200);
  } catch (error) {
    if (error instanceof ErrorNegocio) return respuestaError(error);
    console.error("❌ Error al actualizar liquidación:", error);
    if (error.message?.includes("Inventario insuficiente") || error.message?.includes("Cantidad excede")) {
      return json({ error: error.message }, 400);
    }
    return json({ error: "Error interno al actualizar el registro" }, 500);
  }
}
