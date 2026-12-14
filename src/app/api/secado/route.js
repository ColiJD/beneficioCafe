import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { consumirParaSecado, trazabilidadActiva } from "@/lib/lotes";
import { ErrorNegocio, moverInventario, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";

export async function GET(req) {
  const sessionOrResponse = await checkRole(req, [
    "ADMIN",
    "GERENCIA",
    "COLABORADORES",
    "AUDITORES",
  ]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  try {
    const secados = await prisma.secado.findMany({
      include: {
        secadora: true,
        producto: true
      },
      orderBy: { fechaInicio: 'desc' }
    });
    // Código del lote de cada secado (sin relación en Prisma: una sola consulta extra)
    const ids = [...new Set(secados.map((x) => x.loteID).filter(Boolean))];
    const codigos = new Map((ids.length ? await prisma.lote.findMany({ where: { loteID: { in: ids } }, select: { loteID: true, codigo: true } }) : []).map((l) => [l.loteID, l.codigo]));
    return new Response(JSON.stringify(secados.map((x) => ({ ...x, loteCodigo: codigos.get(x.loteID) ?? null }))), { status: 200 });
  } catch (error) {
    return new Response(
      JSON.stringify({ error: "Error al obtener registros de secado" }),
      { status: 500 },
    );
  }
}

async function crearRegistro(req) {
  const sessionOrResponse = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (sessionOrResponse instanceof Response) return sessionOrResponse;
  try {
    const body = await req.json();
    const { 
      secadoraId, 
      productoId, 
      loteId,
      productoIdDestino,
      cantidadEntradaQQ, 
      humedadInicial, 
      observaciones, 
      fechaInicio 
    } = body;

    if (!(Number(secadoraId) > 0) || !(Number(productoId) > 0) || !(Number(cantidadEntradaQQ) > 0)) {
      return Response.json({ error: "Seleccione la secadora, el producto y una cantidad mayor a cero" }, { status: 400 });
    }

    // Con trazabilidad, el café a secar sale de un lote clasificado.
    const conLote = await trazabilidadActiva();
    if (conLote && !Number(loteId)) throw new ErrorNegocio("Seleccione el lote a secar");

    // Iniciar transacción: crear registro de secado, actualizar estado de secadora y afectar inventario
    const result = await prisma.$transaction(async (tx) => {
      // Primero se bloquea la secadora: si dos secados entran a la vez, el segundo espera su turno
      // (crear el secado antes bloqueaba la secadora en modo compartido y producía un deadlock).
      await tx.secadora.update({
        where: { secadoraId: Number(secadoraId) },
        data: { estado: "En Uso" }
      });

      const nuevoSecado = await tx.secado.create({
        data: {
          secadoraId: Number(secadoraId),
          productoId: Number(productoId),
          productoIdDestino: productoIdDestino ? Number(productoIdDestino) : null,
          loteID: conLote ? Number(loteId) : null,
          cantidadEntradaQQ: Number(cantidadEntradaQQ),
          humedadInicial: humedadInicial ? Number(humedadInicial) : null,
          fechaInicio: fechaInicio ? new Date(fechaInicio) : new Date(),
          estado: "En Proceso",
          observaciones,
        },
      });

      if (conLote) await consumirParaSecado(tx, loteId, productoId, Number(cantidadEntradaQQ));

      // Descontar el producto que entra a secar, solo si el saldo alcanza en ese momento
      const inventario = await moverInventario(tx, productoId, -Number(cantidadEntradaQQ));

      // Registrar movimiento de inventario
      await tx.movimientoinventario.create({
        data: {
          inventarioClienteID: inventario.inventarioClienteID,
          tipoMovimiento: "Salida",
          referenciaTipo: `Inicio de Secado #${nuevoSecado.secadoId}`,
          referenciaID: nuevoSecado.secadoId,
          cantidadQQ: Number(cantidadEntradaQQ),
          pesoBrutoLb: inventario.pesoMovido,
          pesoEstimado: true,
          nota: "Salida de inventario por inicio de proceso de secado",
        }
      });

      return nuevoSecado;
    }, TX_ESPERA);

    return new Response(JSON.stringify(result), { status: 201 });
  } catch (error) {
    return respuestaError(error, "Error al registrar secado");
  }
}

export const POST = unaSolaVez(crearRegistro);
