import { createHash } from "crypto";
import prisma from "@/lib/prisma";

/**
 * Envuelve un POST: si el mismo usuario (misma sesión) manda la misma solicitud (ruta y cuerpo) otra vez
 * antes de 10 s, responde 409 y no ejecuta nada. Si la solicitud falla, se libera para poder corregirla y reenviarla.
 * Usa la tabla solicitud_reciente (prisma/solicitud_reciente.sql); si no existe, deja pasar la solicitud sin protección.
 * shortcut: la ventana es fija de 10 s y la huella es por sesión; no distingue una repetición real de un doble clic.
 */
let avisado = false;

export function unaSolaVez(handler) {
  return async (request, ...resto) => {
    const sesion = request.headers.get("cookie") || request.headers.get("authorization") || "";
    const huella = createHash("sha256")
      .update(`${sesion}|${new URL(request.url).pathname}|${await request.clone().text()}`)
      .digest("hex");

    let guardada = false;
    try {
      await prisma.$executeRaw`DELETE FROM solicitud_reciente WHERE creada < NOW(3) - INTERVAL 10 SECOND`;
      await prisma.$executeRaw`INSERT INTO solicitud_reciente (huella) VALUES (${huella})`;
      guardada = true;
    } catch (e) {
      if (/Duplicate entry|`1062`/.test(`${e?.message}`)) {
        return Response.json({ error: "Esta operación ya se envió hace unos segundos. No se guardó otra vez." }, { status: 409 });
      }
      if (!avisado) {
        avisado = true;
        console.warn("solicitud_reciente no disponible; sin protección de doble envío:", String(e?.message).slice(-200));
      }
    }

    const liberar = () => prisma.$executeRaw`DELETE FROM solicitud_reciente WHERE huella = ${huella}`.catch(() => {});
    let respuesta;
    try {
      respuesta = await handler(request, ...resto);
    } catch (e) {
      if (guardada) await liberar();
      throw e;
    }
    if (guardada && !respuesta?.ok) await liberar();
    return respuesta;
  };
}
