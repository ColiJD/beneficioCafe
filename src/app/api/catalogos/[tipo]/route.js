import prisma from "@/lib/prisma";
import { checkRole } from "@/lib/checkRole";
import { CATALOGOS, datosCatalogo } from "@/lib/catalogos";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

export async function GET(req, { params }) {
  const s = await checkRole(req);
  if (s instanceof Response) return s;
  const cat = CATALOGOS[(await params).tipo];
  if (!cat) return json({ error: "Catálogo desconocido" }, 404);
  try {
    return json(await prisma[cat.modelo].findMany({ orderBy: { nombre: "asc" } }));
  } catch {
    return json({ error: "Error al obtener el catálogo" }, 500);
  }
}

export async function POST(req, { params }) {
  const s = await checkRole(req, ["ADMIN", "GERENCIA"]);
  if (s instanceof Response) return s;
  const cat = CATALOGOS[(await params).tipo];
  if (!cat) return json({ error: "Catálogo desconocido" }, 404);
  const data = datosCatalogo(cat, await req.json().catch(() => ({})));
  if (!data.nombre) return json({ error: "El nombre es obligatorio" }, 400);
  try {
    return json(await prisma[cat.modelo].create({ data }), 201);
  } catch (e) {
    return json({ error: e.code === "P2002" ? "Ya existe un registro con ese nombre" : "Error al crear" }, e.code === "P2002" ? 409 : 500);
  }
}
