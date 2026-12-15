import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, respuestaError } from "@/lib/inventarioMov";

// Anula un análisis (queda en el historial como Anulado y deja de ser el vigente del lote).
export async function DELETE(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const { id, analisisID } = await params;
    const n = await prisma.$executeRaw`UPDATE analisis_defecto SET estado = 'Anulado' WHERE analisisID = ${Number(analisisID)} AND loteID = ${Number(id)} AND estado <> 'Anulado'`;
    if (!n) throw new ErrorNegocio("El análisis no existe o ya está anulado", 404);
    return Response.json({ message: "Análisis anulado" });
  } catch (e) {
    return respuestaError(e, "Error al anular el análisis");
  }
}
