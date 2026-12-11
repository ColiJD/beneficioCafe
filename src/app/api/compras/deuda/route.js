import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { getPermisos } from "@/lib/permisos";
import { puedeEnModulo } from "@/lib/modulos";
import { capitalPendiente } from "@/lib/abonoDeuda";
import { respuestaError } from "@/lib/inventarioMov";

// Capital pendiente en préstamos y anticipos, solo de lo que el usuario puede abonar: { prestamo, anticipo }.
// Con clienteID es la deuda del cliente (compras, depósitos, contratos); con compradorID, la del comprador (ventas, salidas).
export async function GET(req) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  try {
    const p = new URL(req.url).searchParams;
    const clienteID = Number(p.get("clienteID"));
    const compradorID = Number(p.get("compradorID"));
    if (!clienteID && !compradorID) return Response.json({ error: "clienteID o compradorID requerido" }, { status: 400 });
    const acc = await getPermisos(s.user.id);
    const c = !!compradorID;
    const id = c ? compradorID : clienteID;
    const [prestamo, anticipo] = await Promise.all([
      puedeEnModulo(acc, c ? "prestamosCompradores" : "prestamos", "crear") ? capitalPendiente(prisma, c ? "PRESTAMO_C" : "PRESTAMO", id) : 0,
      puedeEnModulo(acc, c ? "anticiposCompradores" : "anticipos", "crear") ? capitalPendiente(prisma, c ? "ANTICIPO_C" : "ANTICIPO", id) : 0,
    ]);
    return Response.json({ prestamo, anticipo });
  } catch (error) {
    return respuestaError(error, "Error al consultar la deuda");
  }
}
