import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, TX_ESPERA, respuestaError } from "@/lib/inventarioMov";
import { moverLote, validarEdicion } from "@/lib/lotes";

// Bloquea el lote y comprueba que sea una clasificación vigente (no saldo anterior, no anulada).
async function lotePropio(tx, id) {
  await tx.$queryRaw`SELECT loteID FROM lote WHERE loteID = ${Number(id)} FOR UPDATE`;
  const l = await tx.lote.findUnique({ where: { loteID: Number(id) } });
  if (!l) throw new ErrorNegocio("El lote no existe", 404);
  if (l.origen !== "CLASIFICACION") throw new ErrorNegocio("Solo se pueden modificar o anular lotes clasificados");
  if (l.estado === "Anulado") throw new ErrorNegocio("El lote ya está anulado");
  return l;
}

// Corrige variedad, calidad, finca, humedad, proveedor y observaciones. La cantidad no se edita: se anula y se vuelve a clasificar.
export async function PUT(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const { id } = await params;
    const f = validarEdicion(await req.json().catch(() => ({})));
    const r = await prisma.$transaction(async (tx) => {
      const l = await lotePropio(tx, id);
      const lote = await tx.lote.update({
        where: { loteID: l.loteID },
        data: { variedadID: f.variedadID, calidadID: f.calidadID, fincaID: f.fincaID, humedad: f.humedad, clienteID: f.clienteID, observaciones: f.observaciones },
      });
      // Los lotes secos derivados heredan el origen; su humedad es la del secado y no se toca.
      const { count } = await tx.lote.updateMany({
        where: { loteOrigenID: l.loteID, origen: "SECADO", estado: { not: "Anulado" } },
        data: { variedadID: f.variedadID, calidadID: f.calidadID, fincaID: f.fincaID, clienteID: f.clienteID },
      });
      return { ...lote, derivados: count };
    }, TX_ESPERA);
    return Response.json(r);
  } catch (e) {
    return respuestaError(e, "Error al modificar el lote");
  }
}

// Anula un lote sin uso: el café vuelve a "Por clasificar" (o al saldo anterior de donde salió).
export async function DELETE(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const { id } = await params;
    await prisma.$transaction(async (tx) => {
      const l = await lotePropio(tx, id);
      if (Number(l.saldoQQ) !== Number(l.cantidadQQ)) throw new ErrorNegocio(`El lote ${l.codigo} ya se usó: anule primero los secados o salidas que lo consumieron`);
      const derivados = await tx.lote.count({ where: { loteOrigenID: l.loteID, origen: "SECADO", estado: { not: "Anulado" } } });
      if (derivados) throw new ErrorNegocio(`El lote ${l.codigo} ya tiene lotes de café seco: anule primero ese secado`);
      if (l.referenciaTipo === "LOTE") await moverLote(tx, l.referenciaID, Number(l.cantidadQQ));
      await tx.lote.update({ where: { loteID: l.loteID }, data: { saldoQQ: 0, estado: "Anulado" } });
    }, TX_ESPERA);
    return Response.json({ message: "Lote anulado" });
  } catch (e) {
    return respuestaError(e, "Error al anular el lote");
  }
}
