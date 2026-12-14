import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { registrar } from "@/lib/bitacora";

// El navegador avisa unos segundos antes de cerrar la sesión por inactividad:
// después el token ya venció y no habría a quién atribuirle el cierre.
export async function POST() {
  const session = await getServerSession(authOptions);
  if (session) await registrar({ evento: "LOGOUT", modulo: "sesion", detalle: { motivo: "inactividad" } });
  return new Response(null, { status: 204 });
}
