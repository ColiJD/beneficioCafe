// Catálogos editables de la trazabilidad: modelo Prisma, llave y campos permitidos por tipo.
export const CATALOGOS = {
  variedad: { modelo: "variedad", id: "variedadID", campos: ["nombre"] },
  calidad: { modelo: "calidad", id: "calidadID", campos: ["nombre"] },
  finca: { modelo: "finca", id: "fincaID", campos: ["nombre", "clienteID", "compradorID", "municipio", "departamento"] },
};

/** Toma del cuerpo solo los campos del catálogo; texto recortado y vacío -> null. */
export function datosCatalogo(cat, body) {
  const d = {};
  for (const c of cat.campos) {
    if (!(c in body)) continue;
    const v = body[c];
    d[c] = c.endsWith("ID") ? (v ? Number(v) : null) : String(v ?? "").trim() || null;
  }
  if ("activo" in body) d.activo = !!body.activo;
  return d;
}
