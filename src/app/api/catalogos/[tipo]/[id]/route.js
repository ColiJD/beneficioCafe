import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { CATALOGOS, datosCatalogo } from "@/lib/catalogos";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

// Renombrar, corregir o desactivar (activo=false). No se elimina: los lotes viejos conservan su dato.
export async function PUT(req, { params }) {
  const s = await checkRole(req, ["ADMIN", "GERENCIA"]);
  if (s instanceof Response) return s;
  const { tipo, id } = await params;
  const cat = CATALOGOS[tipo];
  if (!cat) return json({ error: "Catálogo desconocido" }, 404);
  const data = datosCatalogo(cat, await req.json().catch(() => ({})));
  if ("nombre" in data && !data.nombre) return json({ error: "El nombre es obligatorio" }, 400);
  try {
    return json(await prisma[cat.modelo].update({ where: { [cat.id]: Number(id) }, data }));
  } catch (e) {
    if (e.code === "P2002") return json({ error: "Ya existe un registro con ese nombre" }, 409);
    return json({ error: e.code === "P2025" ? "No existe el registro" : "Error al actualizar" }, e.code === "P2025" ? 404 : 500);
  }
}
