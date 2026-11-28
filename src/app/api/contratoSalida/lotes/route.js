import { checkRole } from "@/lib/checkRole";
import { respuestaError } from "@/lib/inventarioMov";
import { lotesDisponibles } from "@/lib/lotes";

// Lotes de los que puede salir el café de este producto. `obligatorio` = la empresa usa trazabilidad.
export async function GET(req) {
  const s = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES", "AUDITORES"]);
  if (s instanceof Response) return s;
  try {
    return Response.json(await lotesDisponibles(new URL(req.url).searchParams.get("productoId")));
  } catch (e) {
    return respuestaError(e, "Error al obtener los lotes");
  }
}
