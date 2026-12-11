import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { calcularPendientes, valorFIFO } from "@/lib/pendientesSalida";
import { respuestaError } from "@/lib/inventarioMov";

// Valor en Lps de liquidar `cantidad` QQ de un producto a un comprador: cada salida pendiente se valora a su precio (FIFO).
export async function GET(req) {
  const s = await checkRole(req, ["ADMIN", "GERENCIA", "COLABORADORES"]);
  if (s instanceof Response) return s;
  try {
    const p = new URL(req.url).searchParams;
    const compradorID = Number(p.get("compradorID"));
    const productoID = Number(p.get("productoID"));
    const cantidad = Number(p.get("cantidad"));
    if (!compradorID || !productoID || !(cantidad > 0)) return NextResponse.json({ total: 0 });
    const pendientes = await calcularPendientes(prisma, compradorID, productoID);
    return NextResponse.json({ total: valorFIFO(pendientes, cantidad) });
  } catch (error) {
    return respuestaError(error, "Error al calcular el valor de la liquidación");
  }
}
