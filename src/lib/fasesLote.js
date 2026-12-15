// Avance de un lote en sus tres fases: 1 Recepción, 2 Clasificación, 3 Análisis de defectos.
// Finca, variedad y calidad valen por su ID (lista) o por su nombre (consulta de un lote).
// Cada fase mira sus campos: todos llenos = completa, ninguno = pendiente, algunos = incompleta (parcial).
// shortcut: las observaciones no cuentan (son una nota libre) y el análisis solo es completo o pendiente (los defectos sin dato se guardan como 0).

export const esSeco = (producto) => /^caf[eé] seco$/i.test(String(producto ?? "").trim());
const lleno = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const alguno = (...v) => v.some(lleno);

/** null si el lote no pasa por fases (saldo anterior o anulado). */
export function fasesLote(l) {
  if (!l || l.origen === "SALDO_ANTERIOR" || l.estado === "Anulado") return null;
  const recepcion = [
    ["Peso recibido", lleno(l.pesoRecibido)],
    ["Finca", lleno(l.fincaID) || lleno(l.finca)],
    ["Humedad", lleno(l.humedad)],
    ["Proveedor", lleno(l.cliente) || lleno(l.comprador)],
  ];
  const clasificacion = [
    ["Variedad", lleno(l.variedadID) || lleno(l.variedad)],
    ["Calidad", lleno(l.calidadID) || lleno(l.calidad)],
    ["Responsable", lleno(l.responsable)],
    ["Imperfecto", alguno(l.imperfectoPct, l.imperfectoPeso)],
    ["Exportable", alguno(l.exportablePct, l.exportablePeso)],
    ...(esSeco(l.producto) ? [
      ["Rendimiento", lleno(l.rendimiento)],
      ["Cereza seca", alguno(l.cerezaSecaPct, l.cerezaSecaPeso)],
      ["Cáscara", alguno(l.cascaraPct, l.cascaraPeso)],
      ["Grano pelado", alguno(l.granoPeladoPct, l.granoPeladoPeso)],
      ["Taza", alguno(l.tazaLimpias, l.tazaDanio)],
      ["Descripción del daño", lleno(l.descripcionDanio)],
    ] : []),
  ];
  const analisis = [["Análisis de defectos", lleno(l.defectosTotal)]];
  return [["recepcion", "Recepción", recepcion], ["clasificacion", "Clasificación", clasificacion], ["analisis", "Análisis", analisis]].map(([clave, nombre, campos]) => {
    const llenos = campos.filter(([, ok]) => ok).length;
    return {
      clave, nombre, llenos, total: campos.length,
      estado: llenos === campos.length ? "completa" : llenos === 0 ? "pendiente" : "parcial",
      faltan: campos.filter(([, ok]) => !ok).map(([n]) => n),
    };
  });
}
