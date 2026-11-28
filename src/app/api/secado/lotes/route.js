import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { respuestaError } from "@/lib/inventarioMov";
import { trazabilidadActiva } from "@/lib/lotes";

// Lotes clasificados con saldo, para escoger qué café entra a secar. `obligatorio` = la empresa usa trazabilidad.
export async function GET(req) {
  const s = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (s instanceof Response) return s;
  try {
    const obligatorio = await trazabilidadActiva();
    if (!obligatorio) return Response.json({ obligatorio, lotes: [] });
    const lotes = await prisma.$queryRaw`
      SELECT l.loteID, l.codigo, l.productoID, l.saldoQQ, l.humedad, v.nombre AS variedad, q.nombre AS calidad, f.nombre AS finca
      FROM lote l
      LEFT JOIN variedad v ON v.variedadID = l.variedadID LEFT JOIN calidad q ON q.calidadID = l.calidadID LEFT JOIN finca f ON f.fincaID = l.fincaID
      WHERE l.saldoQQ > 0 AND l.estado = 'Disponible' AND l.calidadID IS NOT NULL AND l.origen <> 'SALDO_ANTERIOR'
      ORDER BY l.loteID`;
    return Response.json({ obligatorio, lotes: lotes.map((l) => ({ ...l, saldoQQ: Number(l.saldoQQ), humedad: l.humedad == null ? null : Number(l.humedad) })) });
  } catch (e) {
    return respuestaError(e, "Error al obtener los lotes");
  }
}
