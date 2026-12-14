import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { ErrorNegocio, TX_ESPERA, respuestaError } from "@/lib/inventarioMov";
import { validarAnalisis, grupoDe } from "@/lib/defectos";

// Análisis de defectos del lote (sección 2.4): historial (el más nuevo primero) y alta de uno nuevo.
export async function GET(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const id = Number((await params).id);
    const analisis = await prisma.$queryRaw`
      SELECT analisisID, fecha, muestraG, responsable, totalPrimarios, totalSecundarios, totalDefectos, observaciones, estado, creadoEn
      FROM analisis_defecto WHERE loteID = ${id} ORDER BY analisisID DESC`;
    const detalle = analisis.length
      ? await prisma.$queryRawUnsafe(`SELECT analisisID, defecto, cantidad FROM analisis_defecto_detalle WHERE analisisID IN (${analisis.map((a) => Number(a.analisisID)).join(",")})`)
      : [];
    return Response.json(analisis.map((a) => ({
      ...a,
      defectos: Object.fromEntries(detalle.filter((d) => d.analisisID === a.analisisID).map((d) => [d.defecto, d.cantidad])),
    })));
  } catch (e) {
    return respuestaError(e, "Error al consultar los análisis de defectos");
  }
}

export async function POST(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const id = Number((await params).id);
    const body = await req.json().catch(() => ({}));
    // Sin responsable escrito, lo es quien registra (el usuario de la sesión).
    const a = validarAnalisis({ ...body, responsable: String(body.responsable ?? "").trim() || s.user.name || s.user.email });
    const hoy = new Date(Date.now() - 6 * 3600 * 1000).toISOString().slice(0, 10); // día de Honduras (UTC-6)
    const analisisID = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT loteID FROM lote WHERE loteID = ${id} FOR UPDATE`;
      const l = await tx.lote.findUnique({ where: { loteID: id }, select: { origen: true, estado: true } });
      if (!l) throw new ErrorNegocio("El lote no existe", 404);
      if (l.estado === "Anulado") throw new ErrorNegocio("El lote está anulado");
      if (l.origen === "SALDO_ANTERIOR") throw new ErrorNegocio("El saldo anterior no tiene análisis de defectos: clasifíquelo primero");
      await tx.$executeRaw`INSERT INTO analisis_defecto (loteID, fecha, muestraG, responsable, totalPrimarios, totalSecundarios, totalDefectos, observaciones, usuarioId)
        VALUES (${id}, ${hoy}, ${a.muestraG}, ${a.responsable}, ${a.totalPrimarios}, ${a.totalSecundarios}, ${a.totalDefectos}, ${a.observaciones}, ${Number(s.user.id) || null})`;
      const [{ nuevo }] = await tx.$queryRaw`SELECT LAST_INSERT_ID() AS nuevo`;
      for (const [clave, cantidad] of Object.entries(a.valores)) {
        await tx.$executeRaw`INSERT INTO analisis_defecto_detalle (analisisID, defecto, grupo, cantidad) VALUES (${Number(nuevo)}, ${clave}, ${grupoDe(clave)}, ${cantidad})`;
      }
      return Number(nuevo);
    }, TX_ESPERA);
    return Response.json({ analisisID, totalPrimarios: a.totalPrimarios, totalSecundarios: a.totalSecundarios, totalDefectos: a.totalDefectos }, { status: 201 });
  } catch (e) {
    return respuestaError(e, "Error al guardar el análisis de defectos");
  }
}
