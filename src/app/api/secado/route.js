import { unaSolaVez } from "@/lib/unaSolaVez";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { moverInventario, pesoMov, respuestaError, TX_ESPERA } from "@/lib/inventarioMov";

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
    return new Response(JSON.stringify(secados), { status: 200 });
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
      productoIdDestino,
      cantidadEntradaQQ, 
      humedadInicial, 
      observaciones, 
      fechaInicio,
      sacosEntrada,
      pesoBrutoLbEntrada
    } = body;

    if (!(Number(secadoraId) > 0) || !(Number(productoId) > 0) || !(Number(cantidadEntradaQQ) > 0)) {
      return Response.json({ error: "Seleccione la secadora, el producto y una cantidad mayor a cero" }, { status: 400 });
    }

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
          cantidadEntradaQQ: Number(cantidadEntradaQQ),
          humedadInicial: humedadInicial ? Number(humedadInicial) : null,
          fechaInicio: fechaInicio ? new Date(fechaInicio) : new Date(),
          estado: "En Proceso",
          observaciones,
        },
      });

      // Descontar el producto que entra a secar, solo si el saldo alcanza en ese momento
      // Peso real y sacos si se capturaron; si no, se estima desde el oro más la tara de los sacos
      const sacos = Number(sacosEntrada) > 0 ? Number(sacosEntrada) : 0;
      const peso = await pesoMov(tx, productoId, Number(cantidadEntradaQQ), sacos, pesoBrutoLbEntrada);
      const inventario = await moverInventario(tx, productoId, -Number(cantidadEntradaQQ), sacos, -peso.pesoBrutoLb);

      // Registrar movimiento de inventario
      await tx.movimientoinventario.create({
        data: {
          inventarioClienteID: inventario.inventarioClienteID,
          tipoMovimiento: "Salida",
          referenciaTipo: `Inicio de Secado #${nuevoSecado.secadoId}`,
          referenciaID: nuevoSecado.secadoId,
          cantidadQQ: Number(cantidadEntradaQQ),
          cantidadSacos: sacos,
          pesoBrutoLb: peso.pesoBrutoLb,
          pesoEstimado: peso.pesoEstimado,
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
